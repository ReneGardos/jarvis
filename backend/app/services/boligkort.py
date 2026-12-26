"""Boligkort: vælg et område på kortet → Jarvis gennemgår boligerne og finder de bedste købscases.

Datakilder (alle lovlige):
- Boliger til salg kommer fra brugerens EGEN browser (bogmærke/genvej/indsat tekst fra en søgeside) – serveren henter
  aldrig boligportalerne.
- Koordinater: OpenStreetMap (Nominatim/Photon) – med 1 opslag pr. sekund, som Nominatims regler kræver.
- Lokalplan/byggeret: Plandata.dk for HVER bolig. Markedstal: Finans Danmark via Danmarks Statistik (kommune).
- Naboernes handler: Datafordeleren, hvis adgangen er sat op.

Rene funktioner (geometri, vurdering) testes uden net.
"""
from __future__ import annotations

import asyncio
import math
import re

MAX_LISTINGS = 60


# ---------------- Geometri (rene funktioner) ----------------
def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def point_in_polygon(lat: float, lon: float, poly: list[list[float]]) -> bool:
    """Ray casting på [[lat, lon], …]. Ren funktion."""
    inside, n = False, len(poly)
    for i in range(n):
        (y1, x1), (y2, x2) = poly[i], poly[(i + 1) % n]
        if (y1 > lat) != (y2 > lat):
            xin = x1 + (lat - y1) * (x2 - x1) / ((y2 - y1) or 1e-12)
            if lon < xin:
                inside = not inside
    return inside


def clean_area(a: dict | None) -> dict:
    """Valider et område fra appen: polygon, cirkel eller navn. Ren funktion."""
    a = a or {}
    t = a.get("type")
    if t == "polygon":
        pts = [[float(p[0]), float(p[1])] for p in (a.get("punkter") or []) if isinstance(p, (list, tuple)) and len(p) == 2]
        pts = [p for p in pts if 54 < p[0] < 58 and 7 < p[1] < 16][:200]
        if len(pts) < 3:
            raise ValueError("Et område skal have mindst 3 punkter i Danmark")
        return {"type": "polygon", "punkter": pts, "navn": str(a.get("navn") or "Tegnet område")[:80]}
    if t == "cirkel":
        lat, lon = float(a.get("lat", 0)), float(a.get("lon", 0))
        if not (54 < lat < 58 and 7 < lon < 16):
            raise ValueError("Cirklens midte skal ligge i Danmark")
        return {"type": "cirkel", "lat": lat, "lon": lon, "radius_m": max(200.0, min(float(a.get("radius_m") or 2000), 30000.0)),
                "navn": str(a.get("navn") or "Område")[:80]}
    navn = str(a.get("navn") or a.get("omraade") or "").strip()
    if len(navn) < 2:
        raise ValueError("Vælg et område på kortet eller skriv et postnummer/by")
    return {"type": "navn", "navn": navn[:80], "radius_m": max(500.0, min(float(a.get("radius_m") or 3000), 30000.0))}


def center(area: dict) -> tuple[float, float]:
    if area["type"] == "polygon":
        pts = area["punkter"]
        return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    return area["lat"], area["lon"]


def inside(area: dict, lat: float, lon: float) -> bool:
    if area["type"] == "polygon":
        return point_in_polygon(lat, lon, area["punkter"])
    return haversine_m(area["lat"], area["lon"], lat, lon) <= area["radius_m"]


# ---------------- Vurdering af én bolig (ren funktion) ----------------
RENO_M2 = {"A": 300, "B": 500, "C": 900, "D": 1800, "E": 2800, "F": 3600, "G": 4200}
TILBYG_M2 = 25000          # kr/m² inkl. moms (samme sats som appens købscase)
OMK_PCT = 0.06             # handel + salg (mægler, tinglysning, advokat, markedsføring) ca.


def num(v) -> float:
    if v is None:
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = re.sub(r"[^\d,.-]", "", str(v))
    if re.match(r"^\d{1,3}(\.\d{3})+(,\d+)?$", s):
        s = s.replace(".", "").replace(",", ".")
    else:
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return 0.0


def score_listing(x: dict, m2pris: float, rest_m2: float | None = None, maal_margin: float = 15) -> dict:
    """Overslag: værdi nu, renovering, evt. tilbygning, fortjeneste, maks. bud og en score 0–100 med begrundelse."""
    pris, m2 = num(x.get("pris")), num(x.get("boligareal"))
    if not (pris > 0 and m2 > 0 and m2pris > 0):
        return {"score": None, "mangler": [k for k, v in (("pris", pris), ("boligareal", m2), ("områdepris", m2pris)) if not v > 0]}
    em = str(x.get("energimaerke") or "")[:1].upper()
    aar = int(num(x.get("opfoert")))
    # Appens handlingsplan (arbejde for arbejde) vinder over det grove skøn pr. m², så score og plan bruger samme tal
    plan_reno = num(x.get("renovering"))
    reno = plan_reno if plan_reno > 0 else m2 * (RENO_M2.get(em, 1500) + (800 if 0 < aar < 1960 else 0))
    std = min(1.2, max(0.9, num(x.get("standard")) or 1.0))      # nyrenoveret sælges typisk lidt over områdets gennemsnit
    vaerdi_nu = m2 * m2pris
    rabat = 1 - pris / vaerdi_nu
    tilbyg = min(40.0, max(0.0, rest_m2 or 0)) if (rest_m2 or 0) >= 15 else 0.0
    # Tilbygning kun hvis den betaler sig (m²-pris > byggepris)
    if tilbyg and m2pris < TILBYG_M2 * 1.05:
        tilbyg = 0.0
    salg = (m2 + tilbyg) * m2pris * std
    omk = reno + tilbyg * TILBYG_M2 + (pris + salg) * OMK_PCT / 2
    fortjeneste = salg - pris - omk
    margin = fortjeneste / (pris + omk) * 100
    # Højeste pris B hvor margin ≥ mål: B·(1+h) + C ≤ salg/(1+mål), h = halvdelen af handelsomk., C = øvrige udgifter
    h = OMK_PCT / 2
    maks_bud = (salg / (1 + maal_margin / 100) - (reno + tilbyg * TILBYG_M2 + salg * h)) / (1 + h)
    pts = 50 + max(-30, min(30, margin * 1.4)) + max(-10, min(12, rabat * 60))
    why = [f"{'under' if rabat > 0 else 'over'} områdets m²-pris ({abs(rabat) * 100:.0f} %)", f"margin ca. {margin:.0f} %"]
    if tilbyg:
        pts += 4; why.append(f"byggeret til ca. {tilbyg:.0f} m² mere")
    dage = num(x.get("dage_til_salg"))
    if dage >= 90:
        pts += 4; why.append(f"{dage:.0f} dage til salg – plads til forhandling")
    if num(x.get("prisfald")) > 0:
        pts += 3; why.append("prisen er sat ned")
    if plan_reno > 0:
        why.append(f"renovering {plan_reno / 1000:.0f}k fra handlingsplanen ({'du laver selv arbejdet' if str(x.get('reno_mode') or 'selv') == 'selv' else 'håndværkere'})")
    elif em in ("E", "F", "G"):
        why.append(f"energimærke {em}: renovering regnet med")
    if not em and not aar:
        why.append("byggeår og energimærke ukendt – renoveringen er et gæt")
    if std > 1.001:
        why.append(f"sælges ca. {(std - 1) * 100:.0f} % over områdets snit som nyrenoveret (antagelse)")
    maks = round(max(0, maks_bud) / 5000) * 5000
    return {"handelsomk": round((pris + salg) * OMK_PCT / 2), "tilbyg_pris": round(tilbyg * TILBYG_M2),
            "afslag_pct": round(max(0.0, (pris - maks) / pris * 100), 1),          # afslag der skal til for at nå mål-marginen
            "score": round(max(0, min(100, pts))), "vaerdi_nu": round(vaerdi_nu), "rabat_pct": round(rabat * 100, 1), "renovering": round(reno),
            "tilbyg_m2": round(tilbyg), "standard": round(std, 3), "salgspris": round(salg), "fortjeneste": round(fortjeneste), "margin_pct": round(margin, 1),
            "maks_bud": round(max(0, maks_bud) / 5000) * 5000, "hvorfor": why}


def rank(items: list[dict]) -> list[dict]:
    return sorted(items, key=lambda r: (r.get("vurdering", {}).get("score") is None, -(r.get("vurdering", {}).get("score") or 0)))


# ---------------- Net ----------------
async def reverse(lat: float, lon: float) -> dict:
    from app.services import property as P
    j = await P._get("https://nominatim.openstreetmap.org/reverse", {"lat": f"{lat:.5f}", "lon": f"{lon:.5f}", "format": "jsonv2", "zoom": 14, "addressdetails": 1},
                     ttl=30 * 86400, as_json=True)
    ad = (j or {}).get("address") or {}
    return {"kommune": (ad.get("municipality") or "").replace(" Kommune", ""), "postnr": ad.get("postcode", ""),
            "by": ad.get("city") or ad.get("town") or ad.get("village") or ad.get("suburb") or ""}


def given_point(x: dict) -> dict | None:
    """Koordinat sendt med fra appen (fra en tidligere gennemgang) → intet opslag. Ren funktion."""
    try:
        lat, lon = float(x.get("lat")), float(x.get("lon"))
    except (TypeError, ValueError):
        return None
    if 54 < lat < 58 and 7 < lon < 16:
        return {"lat": lat, "lon": lon, "adresse": str(x.get("adresse") or ""), "kilde": "appen"}
    return None


def photon_exact(data: dict, adr: str) -> dict | None:
    """Photon-træf tæller kun, når husnummer og postnummer er de samme som i adressen. Ren funktion."""
    from app.services import property as P
    sq = P.split_query(adr)
    if not (sq["nr"] and sq["postnr"]):
        return None
    r = P.parse_photon(data, sq["postnr"], sq["nr"])
    if not r or str(r.get("postnr")) != sq["postnr"]:
        return None
    nr = (r.get("adresse") or "").split(",")[0].rsplit(" ", 1)[-1].lower().replace(" ", "")
    return r if nr == sq["nr"].lower().replace(" ", "") else None


async def _geo_many(items: list[dict]) -> list[dict]:
    """Hurtigst først: 1) koordinater fra appen, 2) Photon (4 ad gangen, kun præcise træf), 3) resten via Nominatim, som kun
    tillader 1 opslag pr. sekund – derfor i rækkefølge."""
    from app.services import property as P
    out: list[dict | None] = [given_point(x) for x in items]
    sem = asyncio.Semaphore(4)

    async def fast(i: int) -> None:
        adr = str(items[i].get("adresse") or "").strip()
        if not adr:
            return
        async with sem:
            try:
                data = await P._get("https://photon.komoot.io/api/", {"q": adr, "limit": 6, "bbox": P.DK_BBOX}, ttl=30 * 86400, as_json=True)
                out[i] = photon_exact(data, adr)
            except Exception:  # noqa: BLE001
                out[i] = None

    await asyncio.gather(*(fast(i) for i in range(len(items)) if out[i] is None))
    rest = [i for i in range(len(items)) if out[i] is None and str(items[i].get("adresse") or "").strip()]
    for k, i in enumerate(rest):
        try:
            out[i] = await P.geocode(str(items[i]["adresse"]).strip())
        except Exception:  # noqa: BLE001
            out[i] = None
        if k < len(rest) - 1:
            await asyncio.sleep(1.05)
    return out


MARKET_WAIT = 15          # sekunder
PLAN_WAIT = 8             # sekunder pr. lokalplan-opslag
PLAN_BUDGET = 60          # sekunder i alt til lokalplaner


async def scan(area: dict, listings: list[dict] | None = None, kategori: str = "hus", maal_margin: float = 15, max_pris: float = 0,
               lokalplaner: bool = True) -> dict:
    from app.services import property as P
    area = clean_area(area)
    errs: list[str] = []
    if area["type"] == "navn":
        g = await P.geocode(area["navn"])
        area.update(lat=g["lat"], lon=g["lon"])
        area["navn"] = g.get("adresse") or area["navn"]
        kom = g.get("kommune") or ""
        if not kom:
            try:
                kom = (await reverse(g["lat"], g["lon"]))["kommune"]
            except Exception as e:  # noqa: BLE001
                errs.append(f"kommune: {e}")
        area["type"] = "cirkel"
    else:
        c = center(area)
        try:
            kom = (await reverse(*c))["kommune"]
        except Exception as e:  # noqa: BLE001
            kom = ""
            errs.append(f"kommune: {e}")
    kat = P.KAT.get((kategori or "hus").lower(), "1")
    mk = None
    if kom:
        try:      # markedstallene er rart at have, men må aldrig holde gennemgangen hen (Danmarks Statistik svarer ikke altid)
            mk = await asyncio.wait_for(P.market(kom, kat), MARKET_WAIT)
        except asyncio.TimeoutError:
            errs.append("markedstal: Danmarks Statistik svarede ikke i tide")
        except Exception as e:  # noqa: BLE001
            errs.append(f"markedstal: {e}")
    if errs:
        import logging
        logging.getLogger("jarvis.bolig").info("area-scan %s: %s", area.get("navn") or kom, "; ".join(errs)[:400])
    m2pris = (mk or {}).get("m2_pris") or 0
    items = [x for x in (listings or []) if isinstance(x, dict)][:MAX_LISTINGS]
    m2kilde = "solgte" if m2pris else ""
    if not m2pris and items:
        m2pris = asking_m2(items)
        m2kilde = "udbud" if m2pris else ""
    geos = await _geo_many(items) if items else []
    sem = asyncio.Semaphore(8)
    # Lokalplaner (Plandata) er rart at have, men må aldrig holde gennemgangen hen: ét prøveopslag først – svarer Plandata
    # ikke, regnes alle boliger med BR18's standard-byggeret. Derefter højst PLAN_WAIT sek. pr. opslag og PLAN_BUDGET i alt.
    import time
    plan_ok = bool(lokalplaner)            # hurtig søgning: ingen lokalplan-opslag
    first = next((g for g in geos if g), None)
    if first and plan_ok:
        try:
            await asyncio.wait_for(P.plan_at(first["lat"], first["lon"]), PLAN_WAIT)
        except Exception as e:  # noqa: BLE001 – også timeout
            plan_ok = False
            errs.append(f"lokalplaner: Plandata svarede ikke ({type(e).__name__}) – byggeretten er regnet efter BR18's standard")
    deadline = time.monotonic() + PLAN_BUDGET
    missed = 0

    async def enrich(x: dict, g: dict | None) -> dict | None:
        if not g:
            return {**x, "fejl": "adressen blev ikke fundet"}
        if not inside(area, g["lat"], g["lon"]):
            return None
        if max_pris and num(x.get("pris")) > max_pris:
            return None
        rest = None
        plan = None
        nonlocal missed
        if plan_ok and missed < 4:
            async with sem:
                left = deadline - time.monotonic()
                if left > 1 and missed < 4:
                    try:
                        plan = await asyncio.wait_for(P.plan_at(g["lat"], g["lon"]), min(PLAN_WAIT, left))
                    except Exception:  # noqa: BLE001 – også timeout
                        plan = None
                        missed += 1
        plan_kendt = plan is not None
        plan = plan or {}
        right = P.build_right(plan or {}, num(x.get("grund")) or None, num(x.get("boligareal")) or None, kat)
        rest = right.get("rest_m2")
        v = score_listing(x, m2pris, rest, maal_margin)
        return {**x, "lat": g["lat"], "lon": g["lon"], "adresse_fundet": g.get("adresse"), "byggeret": right, "plan_kendt": plan_kendt,
                "lokalplan": ((plan or {}).get("lokalplan") or {}).get("nr"), "vurdering": v}

    res = await asyncio.gather(*(enrich(x, g) for x, g in zip(items, geos)))
    inner = [r for r in res if r is not None]
    uden_plan = sum(1 for r in inner if not r.get("fejl") and not r.get("plan_kendt"))
    if plan_ok and uden_plan:
        errs.append(f"lokalplaner: Plandata nåede ikke at svare for {uden_plan} boliger – de er regnet efter BR18's standard")
    if errs:
        import logging
        logging.getLogger("jarvis.bolig").info("area-scan færdig %s: %s", area.get("navn") or kom, "; ".join(errs)[:500])
    ranked = rank([r for r in inner if not r.get("fejl")])
    return {"omraade": area, "kommune": kom, "marked": mk, "m2pris": m2pris, "m2pris_kilde": m2kilde, "boliger": ranked,
            "detalje": "detaljeret" if lokalplaner else "hurtig", "maal_margin": maal_margin,
            "ikke_fundet": [r.get("adresse") for r in inner if r.get("fejl")], "uden_for": sum(1 for r in res if r is None),
            "fejl": errs, "kilde": "Plandata.dk, Finans Danmark/Danmarks Statistik, OpenStreetMap"}


# ---------------- Jarvis henter selv boligerne til salg ----------------
# Boligsidens og Boligas hjemmesider er bag Cloudflares robot-spærre (det respekteres – ingen omgåelse). Deres egne
# datatjenester er åbne og svarer også fra en server (prøvet fra GitHub Actions 25/12-2026: Boliga 375 boliger i 8600).
# Rækkefølge: Boliga-data → Boligsiden-data → EDC's søgeside i serverbrowseren (tekst, som appen læser).
BOLIGA_API = "https://api.boliga.dk/api/v2/search/results"
BOLIGA_TYPES = {"1": (1, 2), "2": (3,), "3": (4,)}            # Boliga propertyType: 1 villa, 2 rækkehus, 3 ejerlejlighed, 4 fritidshus
BOLIGSIDEN_TYPES = {"1": "villa,terraced house", "2": "condo", "3": "holiday house"}
MAX_PAGES = 3


def listing_urls(postnr: str) -> list[tuple[str, str]]:
    """Søgesider (til serverbrowseren og til links), i den rækkefølge de prøves. Ren funktion."""
    if not re.fullmatch(r"\d{4}", postnr or ""):
        raise ValueError("Mangler et postnummer (fx 8800)")
    return [("EDC", f"https://www.edc.dk/sog/?postnr={postnr}")]


def postnr_of(text: str) -> str:
    m = re.search(r"\b([1-9]\d{3})\b", text or "")
    return m.group(1) if m else ""


def _energy(v) -> str:
    m = re.match(r"\s*([A-Ga-g])", str(v or ""))
    return m.group(1).upper() if m else ""


def parse_boliga_search(body, kat: str = "1") -> list[dict]:
    """Boligas søgesvar → boliger til gennemgangen (samme felter som parseListings i appen). Ren funktion."""
    want = BOLIGA_TYPES.get(str(kat), (1, 2))
    out = []
    for r in (body or {}).get("results") or []:
        if not isinstance(r, dict) or r.get("propertyType") not in want or r.get("isActive") is False:
            continue
        pris, m2 = num(r.get("price")), num(r.get("size"))
        if pris <= 0 or m2 <= 0:
            continue
        street, zipc, city = str(r.get("street") or "").strip(), r.get("zipCode") or "", str(r.get("city") or "").strip()
        if not street:
            continue
        fald = num(r.get("priceChangePercentTotal"))
        out.append({"adresse": f"{street}, {zipc} {city}".strip(), "pris": pris, "boligareal": m2,
                    "grund": num(r.get("lotSize")) or None, "opfoert": int(num(r.get("buildYear"))) or None,
                    "energimaerke": _energy(r.get("energyClass")), "dage_til_salg": int(num(r.get("daysForSale"))) or None,
                    "prisfald": 1 if fald < 0 else 0, "prisfald_pct": round(fald, 1) if fald else 0,
                    "kvm_pris": num(r.get("squaremeterPrice")) or round(pris / m2), "lat": num(r.get("latitude")) or None,
                    "lon": num(r.get("longitude")) or None, "tvangsauktion": bool(r.get("isForeclosure")),
                    "url": f"https://www.boliga.dk/bolig/{r.get('id')}" if r.get("id") else None, "kilde": "Boliga"})
    return out


def from_boligsiden(cases: list[dict]) -> list[dict]:
    """dossier.parse_boligsiden_cases → samme felter som Boliga. Ren funktion."""
    out = []
    for c in cases or []:
        if not (num(c.get("pris")) > 0 and num(c.get("boligareal")) > 0 and c.get("adresse")):
            continue
        fald = num(c.get("prisfald_pct"))
        out.append({"adresse": c["adresse"], "pris": num(c["pris"]), "boligareal": num(c["boligareal"]), "grund": c.get("grundareal"),
                    "opfoert": int(num(c.get("byggeaar"))) or None, "energimaerke": _energy(c.get("energimaerke")),
                    "dage_til_salg": int(num(c.get("dage_til_salg"))) or None, "prisfald": 1 if fald < 0 else 0, "prisfald_pct": fald or 0,
                    "kvm_pris": c.get("kvm_pris"), "lat": c.get("lat"), "lon": c.get("lon"), "url": c.get("url"), "kilde": "Boligsiden"})
    return out


def asking_m2(items: list[dict]) -> float:
    """Områdets m²-pris ud fra udbudspriserne (median − 4 % for det typiske afslag), når salgstallene ikke kan hentes. Ren funktion."""
    vals = sorted(v for v in (num(x.get("kvm_pris")) or (num(x.get("pris")) / num(x.get("boligareal")) if num(x.get("boligareal")) else 0)
                              for x in items) if 3000 < v < 150000)
    if len(vals) < 5:
        return 0.0
    mid = len(vals) // 2
    med = vals[mid] if len(vals) % 2 else (vals[mid - 1] + vals[mid]) / 2
    return round(med * 0.96)


async def _boliga(pn: str, kat: str) -> list[dict]:
    from app.services import property as P
    out: list[dict] = []
    for t in BOLIGA_TYPES.get(str(kat), (1, 2)):
        for page in range(1, MAX_PAGES + 1):
            body = await P._get(BOLIGA_API, {"zipCodes": pn, "propertyType": str(t), "pageSize": "100", "page": str(page)}, ttl=3 * 3600, as_json=True)
            out += parse_boliga_search(body, kat)
            if page >= int(((body or {}).get("meta") or {}).get("totalPages") or 1):
                break
    return out


async def _boligsiden(pn: str, kat: str) -> list[dict]:
    from app.services import dossier as D
    from app.services import property as P
    body = await P._get(f"{D.BOLIGSIDEN}/search/cases", {"zipCodes": pn, "addressTypes": BOLIGSIDEN_TYPES.get(str(kat), "villa"), "per_page": "100"},
                        ttl=3 * 3600, as_json=True)
    return from_boligsiden(D.parse_boligsiden_cases(body))


async def listing_pages(omraade: str, kategori: str = "hus") -> dict:
    """Boligerne til salg i området: {kilde, boliger} fra datatjenesterne, ellers {kilde, tekst} fra en søgeside."""
    from app.services import property as P
    from app.tools import web
    kat = P.KAT.get((kategori or "hus").lower(), "1")
    pn = postnr_of(omraade)
    if not pn:
        g = await P.geocode(omraade)
        pn = str(g.get("postnr") or "")
    if not re.fullmatch(r"\d{4}", pn):
        raise ValueError("Mangler et postnummer (fx 8600 Silkeborg)")
    why: list[str] = []
    for navn, fn, url in (("Boliga", _boliga, f"https://www.boliga.dk/resultat?zipCodes={pn}"),
                          ("Boligsiden", _boligsiden, f"https://www.boligsiden.dk/postnummer/{pn}/tilsalg")):
        try:
            boliger = await fn(pn, kat)
        except Exception as e:  # noqa: BLE001 – prøv næste kilde
            why.append(f"{navn}: {str(e)[:120] or type(e).__name__}")
            continue
        if boliger:
            return {"postnr": pn, "kilde": navn, "url": url, "boliger": boliger}
        why.append(f"{navn}: ingen boliger af den type")
    for navn, url in listing_urls(pn):
        try:
            page = await web.fetch(url, max_chars=40000, render="always")
        except Exception as e:  # noqa: BLE001
            why.append(f"{navn}: {str(e)[:120]}")
            continue
        if len(page.get("text") or "") >= 600 and re.search(r"\d[\d.]{4,}\s*kr", page["text"]):
            return {"postnr": pn, "kilde": navn, "url": url, "tekst": page["text"]}
        why.append(f"{navn}: siden viste ingen annoncer")
    import logging
    logging.getLogger("jarvis.bolig").info("annoncer %s: %s", pn, "; ".join(why)[:400])
    raise RuntimeError("Kunne ikke hente boligerne selv – " + "; ".join(why) + ". Brug bogmærket på søgesiden i stedet.")
