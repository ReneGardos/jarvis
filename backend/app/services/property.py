"""Boliganalyse med åbne, lovlige datakilder.

- Markedstal pr. kommune (Finans Danmarks Boligmarkedsstatistik via Danmarks Statistiks åbne API, CC BY 4.0):
  BM010 m²-priser (realiseret + første udbudspris), BM020 solgte / til salg, BM030 salgstider.
- Plangrundlag på en adresse (Plandata.dk, åben WFS): lokalplandelområde + kommuneplanramme
  med bebyggelsesprocent, etager, højde og mindste grundstørrelse.
- Adresse → koordinat: OpenStreetMap Nominatim (gratis, højst 1 opslag/sek, med User-Agent), Photon som reserve.

Boliga og Boligsiden blokerer automatisk adgang i robots.txt, så de bruges ikke her. Enkelthandler (naboernes
salgspriser) og BBR kræver adgang via Datafordeleren; brugeren kan indsætte en annonce eller salgsliste i stedet.
"""
from __future__ import annotations

import os

import csv
import io
import math
import time
from statistics import median

STATBANK = "https://api.statbank.dk/v1/s20"
WFS = "https://geoserver.plandata.dk/geoserver/wfs"
UA = "Jarvis/3.9 (personlig assistent; github.com/ReneGardos/jarvis)"
KAT = {"hus": "1", "parcelhus": "1", "rækkehus": "1", "lejlighed": "2", "ejerlejlighed": "2", "fritidshus": "3", "sommerhus": "3"}
KAT_TXT = {"1": "Parcel-/rækkehus", "2": "Ejerlejlighed", "3": "Fritidshus"}

# BR18 kap. 8 (byggeret) – gælder hvor ingen lokalplan siger andet
BR18 = {
    "1": {"bebygpct": 30, "maxetager": 2, "maxhoejde": 8.5, "skel": 2.5, "tekst": "BR18: 30 % for fritliggende en-/tofamiliehuse i parcelhusområder, højst 2 etager og 8,5 m, mindst 2,5 m til skel (højde ≤ 1,4 × afstand til skel)."},
    "rk": {"bebygpct": 40, "maxetager": 2, "maxhoejde": 8.5, "skel": 2.5, "tekst": "BR18: 40 % for sammenbyggede enfamiliehuse (række-, kæde-, dobbelthuse), højst 2 etager og 8,5 m."},
    "3": {"bebygpct": 15, "maxetager": 1, "maxhoejde": 5.0, "skel": 5.0, "tekst": "Sommerhuse: typisk 15 % (lokalplan/sommerhusregler), 1 etage, tag højst 5 m, 5 m til skel."},
}

_cache: dict[str, tuple[float, object]] = {}


def _cached(key: str, ttl: float):
    hit = _cache.get(key)
    return hit[1] if hit and time.time() - hit[0] < ttl else None


def _put(key: str, val):
    _cache[key] = (time.time(), val)
    return val


# ---------------- Danmarks Statistik / Finans Danmark ----------------
def parse_csv(text: str) -> list[dict]:
    """Statistikbankens CSV (semikolon, sidste kolonne INDHOLD). '..' = ingen data → None."""
    rows = []
    for r in csv.DictReader(io.StringIO(text.lstrip("﻿")), delimiter=";"):
        v = (r.get("INDHOLD") or "").strip().replace(",", ".")
        try:
            r["INDHOLD"] = float(v) if v not in ("", "..", ".") else None
        except ValueError:
            r["INDHOLD"] = None
        rows.append(r)
    return rows


def parse_areas(tableinfo: dict) -> list[dict]:
    """OMR20-værdier i rækkefølge → [{id, navn, niveau, region}]. Regioner har id 08x, landsdele 2 cifre, kommuner 3 cifre."""
    var = next(v for v in tableinfo["variables"] if v["id"] == "OMR20")
    out, region = [], None
    for v in var["values"]:
        i, t = v["id"], v["text"]
        if i == "00":
            niveau = "land"
        elif t.startswith("Region"):
            niveau, region = "region", t
        elif t.startswith("Landsdel"):
            niveau = "landsdel"
        else:
            niveau = "kommune"
        out.append({"id": i, "navn": t.replace("Landsdel ", ""), "niveau": niveau, "region": region if niveau == "kommune" else None})
    return out


async def _get(url: str, params: dict | None = None, ttl: float = 6 * 3600, as_json: bool = False):
    import httpx
    key = url + "?" + "&".join(f"{k}={v}" for k, v in sorted((params or {}).items()))
    hit = _cached(key, ttl)
    if hit is not None:
        return hit
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}) as c:
        for forsoeg in range(3):       # Danmarks Statistik m.fl. afviser indimellem forbindelsen fra skyen – prøv igen et par gange
            try:
                r = await c.get(url, params=params)
                break
            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ReadTimeout):
                if forsoeg == 2:
                    raise
                import asyncio
                await asyncio.sleep(0.8 * (forsoeg + 1))
        r.raise_for_status()
        return _put(key, r.json() if as_json else r.text)


async def areas() -> list[dict]:
    return parse_areas(await _get(f"{STATBANK}/tableinfo/BM010", {"format": "JSON", "lang": "da"}, ttl=7 * 86400, as_json=True))


def find_area(all_areas: list[dict], name: str) -> dict | None:
    n = (name or "").strip().lower().replace(" kommune", "")
    if not n:
        return None
    for a in all_areas:
        if a["id"] == n or a["navn"].lower() == n:
            return a
    return next((a for a in all_areas if a["navn"].lower().startswith(n)), None)


def _quarters(rows: list[dict]) -> list[str]:
    return sorted({r["TID"] for r in rows})


def summarize(price_rows: list[dict], move_rows: list[dict], time_rows: list[dict], omr_navn: str) -> dict:
    """Nøgletal for ét område ud fra BM010/BM020/BM030-rækker (filtreret til området). Ren funktion."""
    def series(rows, key=None, val=None):
        return {r["TID"]: r["INDHOLD"] for r in rows if r.get("OMR20") == omr_navn and (key is None or r.get(key) == val) and r["INDHOLD"] is not None}
    real = series(price_rows, "PRIS20", "Realiseret handelspris")
    udbud = series(price_rows, "PRIS20", "Første udbudspris")
    salg = series(move_rows, "BEV20", "Solgte boliger")
    tilsalg = series(move_rows, "BEV20", "Boliger til salg, ultimo")
    tid = {q: v for q, v in series(time_rows).items() if v}          # 0 dage = ingen handler i kvartalet
    qs = sorted(real)
    if not qs:
        return {"omraade": omr_navn, "ok": False}
    last = qs[-1]
    year_ago = qs[-5] if len(qs) >= 5 else None
    chg = round((real[last] / real[year_ago] - 1) * 100, 1) if year_ago and real.get(year_ago) else None
    # afslag: realiseret i forhold til første udbudspris (gennemsnit af de seneste 4 kvartaler, mindre støj)
    recent = [q for q in qs[-4:] if udbud.get(q)]
    afslag = round(sum((1 - real[q] / udbud[q]) * 100 for q in recent) / len(recent), 1) if recent else None
    s4 = sum(salg.get(q) or 0 for q in qs[-4:])
    absorption = round(s4 / 4 / tilsalg[last], 2) if tilsalg.get(last) else None   # solgte pr. kvartal / til salg
    return {
        "omraade": omr_navn, "ok": True, "kvartal": last,
        "m2_pris": round(real[last]), "m2_udbud": round(udbud[last]) if udbud.get(last) else None,
        "aendring_1aar_pct": chg, "afslag_pct": afslag,
        "salgstid_dage": round(tid[last]) if tid.get(last) else None,
        "solgt_seneste_aar": round(s4) if s4 else None, "til_salg": round(tilsalg[last]) if tilsalg.get(last) else None,
        "omsaetningshastighed": absorption,
        "historik": [{"kvartal": q, "m2": round(real[q])} for q in qs[-12:]],
    }


async def market(omraade: str, kategori: str = "hus") -> dict:
    kat = KAT.get((kategori or "hus").lower(), kategori if kategori in ("1", "2", "3") else "1")
    all_a = await areas()
    a = find_area(all_a, omraade)
    if not a:
        raise ValueError(f"Kender ikke området '{omraade}' – brug et kommunenavn, fx Odense")
    info = await _get(f"{STATBANK}/tableinfo/BM010", {"format": "JSON", "lang": "da"}, ttl=86400, as_json=True)
    tids = ",".join(t["id"] for t in next(v for v in info["variables"] if v["id"] == "Tid")["values"][-12:])
    base = {"OMR20": a["id"], "EJKAT20": kat, "Tid": tids, "lang": "da"}
    pr = parse_csv(await _get(f"{STATBANK}/data/BM010/CSV", {**base, "PRIS20": "REAL,UDBUD"}))
    mv = parse_csv(await _get(f"{STATBANK}/data/BM020/CSV", {**base, "BEV20": "SALG,ULTIMO"}))
    tm = parse_csv(await _get(f"{STATBANK}/data/BM030/CSV", base))
    out = summarize(pr, mv, tm, a["navn"])
    out.update({"kategori": KAT_TXT[kat], "kilde": "Finans Danmark, Boligmarkedsstatistikken (via Danmarks Statistik)"})
    return out


def score_areas(stats: list[dict]) -> list[dict]:
    """Rangér kommuner efter købscase-potentiale. Ren funktion.

    Billig i forhold til regionens median + positiv prisudvikling + kort salgstid + lille afslag + høj omsætning.
    Det er en screening til at finde områder at kigge nærmere på – ikke en garanti.
    """
    ok = [s for s in stats if s.get("ok") and s.get("m2_pris")]
    if not ok:
        return []
    med = median(s["m2_pris"] for s in ok)
    for s in ok:
        pts, why = 0.0, []
        rel = s["m2_pris"] / med - 1
        pts += max(-15, min(15, -rel * 40)); why.append(f"{'under' if rel < 0 else 'over'} regionens median ({abs(rel) * 100:.0f} %)")
        if s.get("aendring_1aar_pct") is not None:
            g = s["aendring_1aar_pct"]; pts += max(-10, min(12, g * 1.2)); why.append(f"priser {g:+.1f} % på et år")
        if s.get("salgstid_dage"):
            d = s["salgstid_dage"]; pts += max(-8, min(8, (150 - d) / 15)); why.append(f"salgstid {d} dage")
        if s.get("afslag_pct") is not None:
            a = s["afslag_pct"]; pts += max(-6, min(6, (4 - a) * 1.5)); why.append(f"afslag {a:.1f} %")
        if s.get("omsaetningshastighed"):
            pts += max(-4, min(6, (s["omsaetningshastighed"] - 0.5) * 8))
        s["score"] = round(pts, 1)
        s["hvorfor"] = ", ".join(why)
    return sorted(ok, key=lambda s: s["score"], reverse=True)


async def screen(region: str = "", kategori: str = "hus") -> dict:
    kat = KAT.get((kategori or "hus").lower(), "1")
    all_a = await areas()
    reg = find_area([a for a in all_a if a["niveau"] == "region"], region) if region else None
    kommuner = [a for a in all_a if a["niveau"] == "kommune" and (not reg or a["region"] == reg["navn"])]
    info = await _get(f"{STATBANK}/tableinfo/BM010", {"format": "JSON", "lang": "da"}, ttl=86400, as_json=True)
    tids = ",".join(t["id"] for t in next(v for v in info["variables"] if v["id"] == "Tid")["values"][-8:])
    base = {"OMR20": ",".join(a["id"] for a in kommuner), "EJKAT20": kat, "Tid": tids, "lang": "da"}
    pr = parse_csv(await _get(f"{STATBANK}/data/BM010/CSV", {**base, "PRIS20": "REAL,UDBUD"}))
    mv = parse_csv(await _get(f"{STATBANK}/data/BM020/CSV", {**base, "BEV20": "SALG,ULTIMO"}))
    tm = parse_csv(await _get(f"{STATBANK}/data/BM030/CSV", base))
    stats = [summarize(pr, mv, tm, a["navn"]) for a in kommuner]
    for s in stats:
        s.pop("historik", None)
    return {"region": reg["navn"] if reg else "Hele landet", "kategori": KAT_TXT[kat], "omraader": score_areas(stats)[:25],
            "kilde": "Finans Danmark, Boligmarkedsstatistikken (via Danmarks Statistik)",
            "note": "Screening på kommuneniveau. Tjek altid den konkrete bolig, vej og lokalplan."}


# ---------------- Koordinater og plandata ----------------
def wgs84_to_utm32(lat: float, lon: float) -> tuple[float, float]:
    """WGS84 → ETRS89/UTM zone 32N (EPSG:25832), som Plandata bruger. Nøjagtig til cm-niveau i Danmark."""
    a, f, k0, lon0 = 6378137.0, 1 / 298.257223563, 0.9996, math.radians(9.0)
    e2 = f * (2 - f); ep2 = e2 / (1 - e2)
    phi, lam = math.radians(lat), math.radians(lon)
    N = a / math.sqrt(1 - e2 * math.sin(phi) ** 2); T = math.tan(phi) ** 2; C = ep2 * math.cos(phi) ** 2; A = math.cos(phi) * (lam - lon0)
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000
    y = k0 * (M + N * math.tan(phi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))
    return round(x, 2), round(y, 2)


def parse_nominatim(items: list) -> dict | None:
    if not items:
        return None
    it = items[0]; ad = it.get("address") or {}
    # Pæn dansk adresse ("Danmarksgade 31, 7430 Ikast") i stedet for OSM's lange visningsnavn ("31, Danmarksgade, Marienlund, Ikast, …")
    vej, nr = ad.get("road") or ad.get("pedestrian") or ad.get("residential") or "", ad.get("house_number") or ""
    by = ad.get("city") or ad.get("town") or ad.get("village") or ""
    pn = f"{ad.get('postcode', '')} {by}".strip()
    pretty = ", ".join(x for x in [f"{vej} {nr}".strip(), pn] if x) if vej else it.get("display_name", "")
    return {"lat": float(it["lat"]), "lon": float(it["lon"]), "adresse": pretty, "vej": vej, "husnr": nr,
            "postnr": ad.get("postcode", ""), "by": ad.get("city") or ad.get("town") or ad.get("village") or "",
            "kommune": (ad.get("municipality") or "").replace(" Kommune", ""), "kilde": "OpenStreetMap", "praecis": bool(ad.get("house_number"))}


KOMMUNER = {'0101': 'København', '0147': 'Frederiksberg', '0151': 'Ballerup', '0153': 'Brøndby', '0155': 'Dragør', '0157': 'Gentofte', '0159': 'Gladsaxe', '0161': 'Glostrup', '0163': 'Herlev', '0165': 'Albertslund', '0167': 'Hvidovre', '0169': 'Høje-Taastrup', '0173': 'Lyngby-Taarbæk', '0175': 'Rødovre', '0183': 'Ishøj', '0185': 'Tårnby', '0187': 'Vallensbæk', '0190': 'Furesø', '0201': 'Allerød', '0210': 'Fredensborg', '0217': 'Helsingør', '0219': 'Hillerød', '0223': 'Hørsholm', '0230': 'Rudersdal', '0240': 'Egedal', '0250': 'Frederikssund', '0253': 'Greve', '0259': 'Køge', '0260': 'Halsnæs', '0265': 'Roskilde', '0269': 'Solrød', '0270': 'Gribskov', '0306': 'Odsherred', '0316': 'Holbæk', '0320': 'Faxe', '0326': 'Kalundborg', '0329': 'Ringsted', '0330': 'Slagelse', '0336': 'Stevns', '0340': 'Sorø', '0350': 'Lejre', '0360': 'Lolland', '0370': 'Næstved', '0376': 'Guldborgsund', '0390': 'Vordingborg', '0400': 'Bornholm', '0410': 'Middelfart', '0411': 'Christiansø', '0420': 'Assens', '0430': 'Faaborg-Midtfyn', '0440': 'Kerteminde', '0450': 'Nyborg', '0461': 'Odense', '0479': 'Svendborg', '0480': 'Nordfyns', '0482': 'Langeland', '0492': 'Ærø', '0510': 'Haderslev', '0530': 'Billund', '0540': 'Sønderborg', '0550': 'Tønder', '0561': 'Esbjerg', '0563': 'Fanø', '0573': 'Varde', '0575': 'Vejen', '0580': 'Aabenraa', '0607': 'Fredericia', '0615': 'Horsens', '0621': 'Kolding', '0630': 'Vejle', '0657': 'Herning', '0661': 'Holstebro', '0665': 'Lemvig', '0671': 'Struer', '0706': 'Syddjurs', '0707': 'Norddjurs', '0710': 'Favrskov', '0727': 'Odder', '0730': 'Randers', '0740': 'Silkeborg', '0741': 'Samsø', '0746': 'Skanderborg', '0751': 'Aarhus', '0756': 'Ikast-Brande', '0760': 'Ringkøbing-Skjern', '0766': 'Hedensted', '0773': 'Morsø', '0779': 'Skive', '0787': 'Thisted', '0791': 'Viborg', '0810': 'Brønderslev', '0813': 'Frederikshavn', '0820': 'Vesthimmerlands', '0825': 'Læsø', '0840': 'Rebild', '0846': 'Mariagerfjord', '0849': 'Jammerbugt', '0851': 'Aalborg', '0860': 'Hjørring'}


def parse_dawa(items: list) -> dict | None:
    """DAWA /adresser (struktur=mini) → præcist adgangspunkt for adressen. Ren funktion."""
    if not items:
        return None
    it = items[0]
    if it.get("x") is None or it.get("y") is None:
        return None
    return {"lat": float(it["y"]), "lon": float(it["x"]), "adresse": it.get("betegnelse") or "", "postnr": str(it.get("postnr") or ""),
            "by": it.get("postnrnavn") or "", "kommune": KOMMUNER.get(str(it.get("kommunekode") or "").zfill(4), ""), "kilde": "DAWA (adgangspunkt)", "praecis": True}


def parse_photon(data: dict, postnr: str = "", husnr: str = "") -> dict | None:
    """Photon (OSM) → bedste danske træf: samme postnummer og husnummer vinder. Ren funktion."""
    fs = [f for f in (data or {}).get("features") or [] if (f.get("properties", {}).get("countrycode") or "DK").upper() == "DK"]
    if not fs:
        return None
    def score(f):
        p = f["properties"]
        return (2 if postnr and str(p.get("postcode", "")) == postnr else 0) + (2 if husnr and str(p.get("housenumber", "")).lower() == husnr.lower() else 0) + (1 if p.get("street") else 0)
    f = max(fs, key=score); p = f["properties"]; lon, lat = f["geometry"]["coordinates"]
    adr = " ".join(x for x in [p.get("street") or p.get("name", ""), p.get("housenumber", "")] if x)
    return {"lat": lat, "lon": lon, "adresse": ", ".join(x for x in [adr, f"{p.get('postcode', '')} {p.get('city', '')}".strip()] if x),
            "postnr": p.get("postcode", ""), "by": p.get("city", ""), "kommune": (p.get("county") or "").replace(" Kommune", ""), "kilde": "Photon/OpenStreetMap",
            "praecis": bool(p.get("housenumber")), "vej": p.get("street") or p.get("name", "")}


def split_query(q: str) -> dict:
    """"Danmarksgade 31, 7430 Ikast" → {vej, nr, postnr, by}. Ren funktion."""
    import re
    m = re.match(r"\s*(?P<vej>[^\d,]+?)\s+(?P<nr>\d+\s*[A-Za-z]?)\b[\s,]*(?:(?P<postnr>\d{4})\s*)?(?P<by>[^\d,][^,]*)?$", q or "")
    if not m:
        return {"vej": "", "nr": "", "postnr": "", "by": ""}
    return {k: (m.group(k) or "").strip().strip(",") for k in ("vej", "nr", "postnr", "by")}


DK_BBOX = "7.9,54.5,15.3,57.9"


async def geocode(q: str) -> dict:
    """Adresse → koordinat. DAWA (kun med token), OpenStreetMap (fri tekst og struktureret) og Photon (tåler stavefejl).
    Ved stavefejl i vejnavnet ("Denmarksgade") findes den rigtige vej via Photon, og der søges igen."""
    q = (q or "").strip()
    try:                                                     # "55.39, 10.38" direkte
        lat, lon = [float(x) for x in q.replace(";", ",").split(",")[:2]]
        if 54 < lat < 58 and 7 < lon < 16:
            return {"lat": lat, "lon": lon, "adresse": q, "postnr": "", "by": "", "kommune": "", "kilde": "koordinat"}
    except ValueError:
        pass
    errs, sq = [], split_query(q)
    token = os.environ.get("DATAFORSYNINGEN_TOKEN", "")
    if token:  # DAWA kræver nu token
        try:
            r = parse_dawa(await _get("https://api.dataforsyningen.dk/adresser", {"q": q, "struktur": "mini", "per_side": 1, "token": token}, ttl=30 * 86400, as_json=True))
            if r:
                return r
        except Exception as e:  # noqa: BLE001
            errs.append(f"DAWA: {str(e)[:60]}")

    async def nominatim(params: dict) -> dict | None:
        try:
            return parse_nominatim(await _get("https://nominatim.openstreetmap.org/search", {"format": "jsonv2", "countrycodes": "dk", "limit": 1, "addressdetails": 1, **params}, ttl=30 * 86400, as_json=True))
        except Exception as e:  # noqa: BLE001
            errs.append(f"Nominatim: {str(e)[:60]}"); return None

    async def photon(text: str) -> dict | None:
        try:
            return parse_photon(await _get("https://photon.komoot.io/api/", {"q": text, "limit": 6, "bbox": DK_BBOX}, ttl=30 * 86400, as_json=True), sq["postnr"], sq["nr"])
        except Exception as e:  # noqa: BLE001
            errs.append(f"Photon: {str(e)[:60]}"); return None

    r = await nominatim({"q": q})
    if r:
        return r
    if sq["vej"] and sq["nr"]:
        r = await nominatim({k: v for k, v in {"street": f"{sq['nr']} {sq['vej']}", "postalcode": sq["postnr"], "city": sq["by"]}.items() if v})
        if r:
            return r
    r = await photon(q)
    if r and (r.get("praecis") or not sq["nr"]):
        return r
    # Stavefejl i vejnavnet: find vejen i byen/postnummeret, og prøv igen med det rigtige navn
    if sq["vej"] and (sq["by"] or sq["postnr"]):
        street = await photon(f"{sq['vej']} {sq['postnr']} {sq['by']}".strip())
        vej2 = (street or {}).get("vej") or ""
        if vej2 and vej2.lower() != sq["vej"].lower():
            fixed = f"{vej2} {sq['nr']}, {sq['postnr']} {sq['by']}".replace(" ,", ",").strip(" ,")
            r2 = await nominatim({"q": fixed}) or await photon(fixed)
            if r2:
                return {**r2, "rettet_fra": q, "note": f"Rettet stavning: {sq['vej']} → {vej2}"}
    if r:
        return r  # vejen fundet, men ikke husnummeret – bedre end ingenting
    raise ValueError("Kunne ikke finde adressen – tjek stavningen" + (f" ({'; '.join(errs)})" if errs else ""))


LP_FIELDS = ("lp_plannavn", "lp_plannr", "delnr", "bebygpct", "maxetager", "maxbygnhjd", "mingrund", "anvendelsegenerel", "kommunenavn", "doklink", "datovedt", "status")
KP_FIELDS = ("plannavn", "plannr", "bebygpct", "maxetager", "maxbygnhjd", "anvendelsegenerel", "doklink", "fremtidigzonestatus", "zonestatus")


def parse_plan(lp: dict, kp: dict) -> dict:
    """GeoJSON fra Plandata → det vigtigste om byggeretten. Lokalplan vinder over kommuneplanramme. Ren funktion."""
    pick = lambda f, keys: {k: (f.get("properties") or {}).get(k) for k in keys}  # noqa: E731
    lps = [pick(f, LP_FIELDS) for f in (lp or {}).get("features", [])]
    kps = [pick(f, KP_FIELDS) for f in (kp or {}).get("features", [])]
    lok = lps[0] if lps else None
    ramme = kps[0] if kps else None
    def first(key):
        for src in (lok, ramme):
            if src and src.get(key) not in (None, 0, ""):
                return src[key]
        return None
    return {
        "lokalplan": ({"navn": lok["lp_plannavn"], "nr": lok["lp_plannr"], "delomraade": lok["delnr"], "link": lok["doklink"],
                       "anvendelse": lok["anvendelsegenerel"]} if lok else None),
        "kommuneplanramme": ({"navn": ramme["plannavn"], "nr": ramme["plannr"], "anvendelse": ramme["anvendelsegenerel"], "link": ramme["doklink"]} if ramme else None),
        "bebygpct": first("bebygpct"), "maxetager": first("maxetager"), "maxhoejde": first("maxbygnhjd"),
        "mingrund": lok.get("mingrund") if lok else None,
        "anvendelse": (lok or {}).get("anvendelsegenerel") or (ramme or {}).get("anvendelsegenerel"),
        "kilde": "Plandata.dk",
    }


async def plan_at(lat: float, lon: float) -> dict:
    x, y = wgs84_to_utm32(lat, lon)
    flt = f"INTERSECTS(geometri,POINT({x} {y}))"
    common = {"service": "WFS", "version": "1.1.0", "request": "GetFeature", "outputFormat": "application/json", "CQL_FILTER": flt}
    lp = await _get(WFS, {**common, "typeName": "pdk:theme_pdk_lokalplandelomraade_vedtaget", "propertyName": ",".join(LP_FIELDS)}, ttl=86400, as_json=True)
    kp = await _get(WFS, {**common, "typeName": "pdk:theme_pdk_kommuneplanramme_vedtaget_v", "propertyName": ",".join(KP_FIELDS)}, ttl=86400, as_json=True)
    return {**parse_plan(lp, kp), "utm32": [x, y]}


def build_right(plan: dict, grund_m2: float | None, eksisterende_m2: float | None, kategori: str = "1") -> dict:
    """Hvor meget må der bygges? Lokalplan/kommuneplan hvis den har tal, ellers BR18's standard. Ren funktion."""
    std = BR18.get(kategori, BR18["1"])
    pct = plan.get("bebygpct") or std["bebygpct"]
    kilde = "lokalplan" if plan.get("lokalplan") and plan.get("bebygpct") else "kommuneplanramme" if plan.get("bebygpct") else "BR18-standard"
    out = {"bebygpct": pct, "maxetager": plan.get("maxetager") or std["maxetager"], "maxhoejde": plan.get("maxhoejde") or std["maxhoejde"],
           "kilde": kilde, "br18": std["tekst"]}
    if grund_m2:
        maks = round(grund_m2 * pct / 100)
        out["maks_etageareal"] = maks
        if eksisterende_m2 is not None:
            out["rest_m2"] = max(0, round(maks - eksisterende_m2))
    return out


async def lookup(adresse: str, grund_m2: float | None = None, boligareal: float | None = None, kategori: str = "hus") -> dict:
    g = await geocode(adresse)
    kat = KAT.get((kategori or "hus").lower(), "1")
    plan, mk = None, None
    errs = []
    try:
        plan = await plan_at(g["lat"], g["lon"])
    except Exception as e:  # noqa: BLE001
        errs.append(f"Plandata: {e}")
    if g.get("kommune"):
        try:
            mk = await market(g["kommune"], kat)
        except Exception as e:  # noqa: BLE001
            errs.append(f"Markedstal: {e}")
    right = build_right(plan or {}, grund_m2, boligareal, kat)
    pn = (g.get("postnr") or "").strip()
    links = {
        "solgte_boliga": f"https://www.boliga.dk/salg/resultater?zipcodeFrom={pn}&zipcodeTo={pn}" if pn else "https://www.boliga.dk/salg",
        "til_salg_boligsiden": f"https://www.boligsiden.dk/postnummer/{pn}/tilsalg" if pn else "https://www.boligsiden.dk",
        "bbr": "https://bbr.dk/se-bbr-oplysninger",
        "plandata": "https://kort.plandata.dk/",
    }
    return {"adresse": g, "plan": plan, "byggeret": right, "marked": mk, "links": links, "fejl": errs}
