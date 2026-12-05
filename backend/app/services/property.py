"""Boligdata til analyser: adresse, planregler (byggeret), handler og annoncer i området.

Kilder (alle hentes på serveren, fordi browseren ikke må kalde dem direkte):
- Adressevælger (Klimadatastyrelsen, nøglefri): adresse → husnummer-id, postnr, kommune og koordinater (UTM32/EPSG:25832).
  DAWA lukkede i 2026, derfor bruges Adressevælger.
- Plandata.dk WFS (offentlig): kommuneplanramme, lokalplan og delområde for punktet → bebyggelsesprocent, etager, højde.
- Boligsiden (offentlige, men uofficielle JSON-API'er): annoncer til salg og tinglyste handler i postnummeret.
- Boliga (uofficiel, blokerer ofte serverplatforme): bruges kun som reserve til handler.
- Datafordeler (valgfri, kræver DATAFORDELER_API_KEY): BBR-bygninger og matrikel (grundareal).

Parserne er rene funktioner og tåler at felter mangler eller skifter navn. Hentningen er "best effort": hver kilde
rapporterer selv om den lykkedes, så svaret aldrig lader som om data findes, når de ikke gør."""
from __future__ import annotations

import asyncio
import os
import re
import statistics
from datetime import date, datetime
from typing import Any

UA = "Mozilla/5.0 (compatible; JarvisBolig/1.0; +https://renegardos.github.io/jarvis/)"
ADRESSEVAELGER = os.getenv("ADRESSEVAELGER_API_BASE", "https://adressevaelger.dk").rstrip("/")
ADRESSEVAELGER_TOKEN = os.getenv("ADRESSEVAELGER_TOKEN", "adressevaelger123")
PLANDATA_WFS = os.getenv("PLANDATA_WFS", "https://geoserver.plandata.dk/geoserver/wfs")
BOLIGSIDEN = os.getenv("BOLIGSIDEN_API", "https://api.boligsiden.dk")
BOLIGA = os.getenv("BOLIGA_API", "https://api.boliga.dk/api/v2")

# Plandata-lag (navne fra plandata.dk/webservices; lokalplanlaget skiftede navn 1. dec. 2025)
PLAN_LAYERS = {
    "ramme": "pdk:theme_pdk_kommuneplanramme_alle_vedtaget_v",
    "lokalplan": "pdk:theme_pdk_lokalplan_vedtaget",
    "delomraade": "pdk:theme_pdk_lokalplandelomraade_vedtaget",
    "zone": "pdk:theme_pdk_zonekort_v",
}

# Boligsidens og Boligas boligtyper
TYPES = {"villa": ("villa", 1), "raekkehus": ("terraced house", 2), "ejerlejlighed": ("condo", 3), "fritidshus": ("holiday house", 4),
         "landejendom": ("farm", 9), "grund": ("full year plot", 6)}


# ---------------- små hjælpere ----------------
def _num(v: Any) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = re.sub(r"[^\d,.\-]", "", str(v)).replace(".", "").replace(",", ".")
    try:
        return float(s) if s not in ("", "-", ".") else None
    except ValueError:
        return None


def _first(d: dict | None, *keys: str) -> Any:
    """Første ikke-tomme værdi blandt flere mulige feltnavne; understøtter "a.b"-stier."""
    if not isinstance(d, dict):
        return None
    for k in keys:
        cur: Any = d
        for part in k.split("."):
            cur = cur.get(part) if isinstance(cur, dict) else None
        if cur not in (None, "", [], {}):
            return cur
    return None


def _date(v: Any) -> str | None:
    if not v:
        return None
    s = str(v)
    m = re.match(r"(\d{4}-\d{2}-\d{2})", s)
    if m:
        return m.group(1)
    m = re.match(r"(\d{1,2})[-./](\d{1,2})[-./](\d{4})", s)
    return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}" if m else None


# ---------------- adresse ----------------
def parse_address_search(body: Any) -> list[dict]:
    """Adressevælger /husnumre/soeg → [{id, titel, vejnavn, husnummer, postnr}]."""
    hits = body.get("fund") if isinstance(body, dict) else body if isinstance(body, list) else []
    out = []
    for h in hits or []:
        if not isinstance(h, dict) or (h.get("type") and h.get("type") != "husnummer") or not h.get("id"):
            continue
        titel = str(h.get("titel") or h.get("tekst") or "")
        pm = re.search(r"\b(\d{4})\b", titel)
        out.append({"id": h["id"], "titel": titel, "vejnavn": h.get("vejnavn"), "husnummer": h.get("husnummer"),
                    "postnr": pm.group(1) if pm else None})
    return out


def parse_husnummer(body: Any) -> dict | None:
    """Adressevælger /husnumre/{id} → {id, adresse, vejnavn, husnr, postnr, by, kommunekode, x, y} (UTM32)."""
    h = body.get("husnummer") if isinstance(body, dict) else None
    if not isinstance(h, dict) or not h.get("id_lokalid"):
        return None
    pt = _first(h, "adgangspunkt.koordinater") or {}
    post = h.get("postnummer") or {}
    return {"id": h["id_lokalid"], "adresse": h.get("adgangsadressebetegnelse"), "vejnavn": h.get("vejnavn"),
            "husnr": h.get("husnummertekst"), "postnr": post.get("postnr"), "by": post.get("navn"),
            "kommunekode": _first(h, "navngivenvejkommunedel.kommune"), "x": _num(pt.get("x")), "y": _num(pt.get("y"))}


def utm32_to_wgs84(e: float, n: float) -> tuple[float, float]:
    """ETRS89/UTM zone 32N → (lat, lon) i grader (Krüger-serie, præcision < 1 m i Danmark)."""
    import math
    a, f, k0 = 6378137.0, 1 / 298.257222101, 0.9996
    e0, lon0 = 500000.0, math.radians(9)
    n_ = f / (2 - f)
    A = a / (1 + n_) * (1 + n_ ** 2 / 4 + n_ ** 4 / 64)
    beta = [n_ / 2 - 2 * n_ ** 2 / 3 + 37 * n_ ** 3 / 96, n_ ** 2 / 48 + n_ ** 3 / 15, 17 * n_ ** 3 / 480]
    delta = [2 * n_ - 2 * n_ ** 2 / 3 - 2 * n_ ** 3, 7 * n_ ** 2 / 3 - 8 * n_ ** 3 / 5, 56 * n_ ** 3 / 15]
    xi, eta = n / (k0 * A), (e - e0) / (k0 * A)
    xi_p = xi - sum(beta[j] * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j in range(3))
    eta_p = eta - sum(beta[j] * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j in range(3))
    chi = math.asin(math.sin(xi_p) / math.cosh(eta_p))
    lat = chi + sum(delta[j] * math.sin(2 * (j + 1) * chi) for j in range(3))
    lon = lon0 + math.atan(math.sinh(eta_p) / math.cos(xi_p))
    return round(math.degrees(lat), 7), round(math.degrees(lon), 7)


# ---------------- planregler ----------------
def parse_plan_features(body: Any, kind: str) -> list[dict]:
    """Plandata GeoJSON → forenklede planer med de bestemmelser der betyder noget for byggeret."""
    feats = body.get("features") if isinstance(body, dict) else []
    out = []
    for f in feats or []:
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        out.append({
            "type": kind,
            "navn": _first(p, "plannavn", "navn", "lokalplannavn", "delnr") or "",
            "nr": _first(p, "plannr", "planid", "lokalplannr", "rammenr") or "",
            "bebyggelsesprocent": _num(_first(p, "bebygpct", "bebyggelsesprocent")),
            "max_etager": _num(_first(p, "maxetager", "max_etager")),
            "max_hoejde_m": _num(_first(p, "maxbygnhjd", "maxhoejde")),
            "min_grund_m2": _num(_first(p, "minpludstk", "mindsteudstykning")),
            "anvendelse": _first(p, "anvspec", "anvgen", "anvendelse") or "",
            "zone": _first(p, "zone", "zonestatus"),
            "dokument": _first(p, "doklink", "dokumentlink", "link") or "",
            "status": _first(p, "status") or "",
        })
    return out


def parse_zone(body: Any) -> str | None:
    feats = body.get("features") if isinstance(body, dict) else []
    for f in feats or []:
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        z = str(_first(p, "zone", "zonestatus", "zonenavn") or "")
        if z in ("1", "byzone") or "by" in z.lower():
            return "byzone"
        if z in ("2", "landzone") or "land" in z.lower():
            return "landzone"
        if z in ("3", "sommerhusområde") or "sommer" in z.lower():
            return "sommerhusområde"
    return None


# ---------------- handler og annoncer ----------------
def _addr_text(a: dict) -> str:
    road = _first(a, "roadName", "road", "streetName", "vejnavn") or ""
    no = _first(a, "houseNumber", "husnr", "number") or ""
    floor = _first(a, "floor")
    door = _first(a, "door")
    zip_ = _first(a, "zipCode", "zip_code", "postnr") or ""
    city = _first(a, "cityName", "city", "zipCodeName", "postalName") or ""
    extra = f", {floor}. {door}".rstrip(". ") if floor else ""
    t = f"{road} {no}{extra}".strip()
    return f"{t}, {zip_} {city}".strip(", ") if t else str(_first(a, "addressText", "address", "title") or "")


def parse_boligsiden_cases(body: Any) -> list[dict]:
    """Boligsiden /search/cases → annoncer til salg."""
    cases = _first(body, "cases", "results", "items") if isinstance(body, dict) else body
    out = []
    for c in cases or []:
        if not isinstance(c, dict):
            continue
        a = c.get("address") if isinstance(c.get("address"), dict) else c
        price = _num(_first(c, "priceCash", "price", "cashPrice"))
        area = _num(_first(c, "housingArea", "livingArea", "size", "weightedArea"))
        coords = _first(c, "coordinates", "address.coordinates") or {}
        slug = _first(c, "slugAddress", "slug", "caseUrl", "url")
        out.append({
            "id": str(_first(c, "caseID", "caseId", "id") or ""), "adresse": _addr_text(a),
            "postnr": str(_first(a, "zipCode", "zip_code") or ""), "pris": price, "boligareal": area,
            "grundareal": _num(_first(c, "lotArea", "plotArea", "lotSize")), "vaerelser": _num(_first(c, "numberOfRooms", "rooms")),
            "byggeaar": _num(_first(c, "yearBuilt", "buildYear", "constructionYear")),
            "kvm_pris": _num(_first(c, "perAreaPrice", "squareMeterPrice")) or (round(price / area) if price and area else None),
            "dage_til_salg": _num(_first(c, "timeOnMarket.current.days", "daysOnMarket", "timeOnMarket")),
            "prisfald_pct": _num(_first(c, "priceChangePercentage", "priceChangePercent")),
            "type": _first(c, "addressType", "propertyType") or "",
            "energimaerke": _first(c, "energyLabel", "energyClass") or "",
            "lat": _num(_first(coords, "lat", "latitude")), "lon": _num(_first(coords, "lon", "lng", "longitude")),
            "url": slug if isinstance(slug, str) and slug.startswith("http") else (f"https://www.boligsiden.dk/adresse/{slug}" if slug else None),
        })
    return [x for x in out if x["pris"]]


def parse_boligsiden_sales(body: Any) -> list[dict]:
    """Boligsiden /search/addresses → tinglyste handler (seneste handel pr. adresse)."""
    rows = _first(body, "addresses", "results", "items") if isinstance(body, dict) else body
    out = []
    for a in rows or []:
        if not isinstance(a, dict):
            continue
        regs = [r for r in (a.get("registrations") or []) if isinstance(r, dict)]
        regs.sort(key=lambda r: str(_first(r, "date", "soldDate") or ""), reverse=True)
        r = regs[0] if regs else a
        price = _num(_first(r, "amount", "price", "soldPrice", "purchasePrice"))
        area = _num(_first(a, "livingArea", "housingArea", "buildings.0.housingArea", "size"))
        typ = str(_first(r, "type", "registrationType") or "").lower()
        coords = _first(a, "coordinates") or {}
        out.append({
            "adresse": _addr_text(a), "postnr": str(_first(a, "zipCode", "zip_code") or ""), "pris": price,
            "dato": _date(_first(r, "date", "soldDate", "registrationDate")), "boligareal": area,
            "grundareal": _num(_first(a, "lotArea", "plotArea")), "byggeaar": _num(_first(a, "yearBuilt", "buildYear")),
            "kvm_pris": _num(_first(r, "perAreaPrice")) or (round(price / area) if price and area else None),
            "handelstype": "fri handel" if typ in ("", "normal", "free", "almindelig", "alm. salg") else typ,
            "type": _first(a, "addressType", "propertyType") or "",
            "lat": _num(_first(coords, "lat", "latitude")), "lon": _num(_first(coords, "lon", "lng", "longitude")),
        })
    return [x for x in out if x["pris"] and x["dato"]]


def parse_boliga_sold(body: Any) -> list[dict]:
    rows = _first(body, "results", "items") if isinstance(body, dict) else body
    out = []
    for r in rows or []:
        if not isinstance(r, dict):
            continue
        price, area = _num(_first(r, "price", "soldPrice")), _num(_first(r, "size", "livingArea"))
        out.append({"adresse": f"{r.get('address', '')}, {r.get('zipCode', '')} {r.get('city', '')}".strip(", "),
                    "postnr": str(r.get("zipCode") or ""), "pris": price, "dato": _date(_first(r, "soldDate", "date")),
                    "boligareal": area, "grundareal": None, "byggeaar": _num(r.get("buildYear")),
                    "kvm_pris": _num(r.get("sqmPrice")) or (round(price / area) if price and area else None),
                    "handelstype": str(r.get("saleType") or "fri handel").lower(), "type": r.get("propertyType") or "",
                    "lat": _num(r.get("latitude")), "lon": _num(r.get("longitude"))})
    return [x for x in out if x["pris"] and x["dato"]]


def market_stats(sales: list[dict], *, since_months: int = 24, today: date | None = None) -> dict:
    """Median-m²-pris, antal handler og udvikling (seneste 12 mdr. mod de 12 før) for frie handler."""
    today = today or date.today()
    def age_m(d: str) -> float:
        y, m, dd = (int(x) for x in d.split("-"))
        return (today - date(y, m, dd)).days / 30.44
    free = [s for s in sales if s.get("kvm_pris") and s.get("dato") and "fri" in s.get("handelstype", "fri") and age_m(s["dato"]) <= since_months]
    kv = [s["kvm_pris"] for s in free if 3000 <= s["kvm_pris"] <= 150000]
    recent = [s["kvm_pris"] for s in free if age_m(s["dato"]) <= 12 and 3000 <= s["kvm_pris"] <= 150000]
    older = [s["kvm_pris"] for s in free if 12 < age_m(s["dato"]) <= 24 and 3000 <= s["kvm_pris"] <= 150000]
    trend = round((statistics.median(recent) / statistics.median(older) - 1) * 100, 1) if len(recent) >= 3 and len(older) >= 3 else None
    return {"antal": len(kv), "median_kvm_pris": round(statistics.median(kv)) if kv else None,
            "p25": round(statistics.quantiles(kv, n=4)[0]) if len(kv) >= 4 else None,
            "p75": round(statistics.quantiles(kv, n=4)[2]) if len(kv) >= 4 else None,
            "udvikling_pct_12m": trend}


# ---------------- hentning ----------------
async def _get(client, url: str, **params) -> Any:
    r = await client.get(url, params=params or None, headers={"User-Agent": UA, "Accept": "application/json"})
    r.raise_for_status()
    return r.json()


async def find_address(client, text: str) -> dict:
    body = await _get(client, f"{ADRESSEVAELGER}/husnumre/soeg", tekst=text[:73], maksimum="8", token=ADRESSEVAELGER_TOKEN)
    hits = parse_address_search(body)
    if not hits:
        raise ValueError(f"Fandt ingen adresse der matcher “{text}”")
    want = re.search(r"\b(\d{4})\b", text)
    hit = next((h for h in hits if want and h["postnr"] == want.group(1)), hits[0])
    addr = parse_husnummer(await _get(client, f"{ADRESSEVAELGER}/husnumre/{hit['id']}", token=ADRESSEVAELGER_TOKEN))
    if not addr:
        raise ValueError("Adressen kunne ikke slås op")
    if addr["x"] and addr["y"]:
        addr["lat"], addr["lon"] = utm32_to_wgs84(addr["x"], addr["y"])
    addr["alternativer"] = [h["titel"] for h in hits[:5]]
    return addr


async def plan_rules(client, x: float, y: float) -> dict:
    async def layer(kind: str) -> Any:
        return await _get(client, PLANDATA_WFS, service="WFS", version="1.0.0", request="GetFeature", typeName=PLAN_LAYERS[kind],
                          outputFormat="application/json", srsName="EPSG:25832", maxFeatures="5",
                          CQL_FILTER=f"INTERSECTS(geometri,POINT({x:.2f} {y:.2f}))")
    res = await asyncio.gather(*(layer(k) for k in ("ramme", "lokalplan", "delomraade", "zone")), return_exceptions=True)
    planer: list[dict] = []
    fejl = []
    for kind, r in zip(("kommuneplanramme", "lokalplan", "delområde"), res[:3]):
        if isinstance(r, Exception):
            fejl.append(f"{kind}: {type(r).__name__}")
        else:
            planer += parse_plan_features(r, kind)
    zone = None if isinstance(res[3], Exception) else parse_zone(res[3])
    # Mest specifikke bestemmelse vinder: delområde > lokalplan > kommuneplanramme
    eff = {}
    for key in ("bebyggelsesprocent", "max_etager", "max_hoejde_m", "min_grund_m2"):
        for kind in ("delområde", "lokalplan", "kommuneplanramme"):
            v = next((p[key] for p in planer if p["type"] == kind and p[key]), None)
            if v:
                eff[key] = v
                eff[key + "_kilde"] = kind
                break
    return {"planer": planer, "gaeldende": eff, "zone": zone or next((p["zone"] for p in planer if p.get("zone")), None), "fejl": fejl}


async def boligsiden_listings(client, postnr: str, typ: str = "villa", limit: int = 60) -> list[dict]:
    t = TYPES.get(typ, TYPES["villa"])[0]
    body = await _get(client, f"{BOLIGSIDEN}/search/cases", zipCodes=postnr, addressTypes=t, per_page=str(limit), page="1",
                      sortBy="timeOnMarket", sortAscending="false")
    return parse_boligsiden_cases(body)


async def boligsiden_sales(client, postnr: str, typ: str = "villa", limit: int = 100) -> list[dict]:
    t = TYPES.get(typ, TYPES["villa"])[0]
    body = await _get(client, f"{BOLIGSIDEN}/search/addresses", zipCodes=postnr, addressTypes=t, per_page=str(limit), page="1",
                      sortBy="soldDate", sortAscending="false", registrationTypes="normal")
    return parse_boligsiden_sales(body)


async def boliga_sales(client, postnr: str, typ: str = "villa") -> list[dict]:
    code = TYPES.get(typ, TYPES["villa"])[1]
    body = await _get(client, f"{BOLIGA}/sold/search/results", zipcodeFrom=postnr, zipcodeTo=postnr, propertyType=str(code),
                      pageSize="100", page="1", sort="date-d")
    return parse_boliga_sold(body)


async def address_record(client, addr: dict) -> dict | None:
    """Boligsidens oplysninger om selve adressen (boligareal, grund, byggeår, handler), hvis de findes."""
    text = f"{addr.get('vejnavn', '')} {addr.get('husnr', '')}".strip()
    body = await _get(client, f"{BOLIGSIDEN}/search/addresses", text=text, zipCodes=addr.get("postnr") or "", per_page="5")
    rows = _first(body, "addresses", "results") or []
    norm = lambda s: re.sub(r"\s+", " ", str(s or "")).strip().lower()  # noqa: E731
    for a in rows:
        if norm(_first(a, "roadName")) == norm(addr.get("vejnavn")) and norm(_first(a, "houseNumber")) == norm(addr.get("husnr")):
            regs = sorted([r for r in (a.get("registrations") or []) if isinstance(r, dict)], key=lambda r: str(r.get("date") or ""), reverse=True)
            return {"boligareal": _num(_first(a, "livingArea", "housingArea")), "grundareal": _num(_first(a, "lotArea", "plotArea")),
                    "byggeaar": _num(_first(a, "yearBuilt", "buildYear")), "type": _first(a, "addressType") or "",
                    "vaerelser": _num(_first(a, "numberOfRooms", "rooms")), "energimaerke": _first(a, "energyLabel") or "",
                    "kaelder": _num(_first(a, "basementArea")),
                    "handler": [{"dato": _date(r.get("date")), "pris": _num(r.get("amount")), "type": r.get("type")} for r in regs[:6]]}
    return None


async def analyze(address: str, typ: str = "villa") -> dict:
    """Saml alt om en adresse: adresse, planregler, egne oplysninger, handler og annoncer i postnummeret."""
    import httpx
    kilder: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=12, follow_redirects=True) as c:
        addr = await find_address(c, address)
        kilder["adresse"] = "Adressevælger (Klimadatastyrelsen)"
        tasks = {
            "plan": plan_rules(c, addr["x"], addr["y"]) if addr.get("x") else asyncio.sleep(0, result=None),
            "bolig": address_record(c, addr),
            "salg": boligsiden_sales(c, addr["postnr"], typ),
            "annoncer": boligsiden_listings(c, addr["postnr"], typ),
        }
        res = dict(zip(tasks, await asyncio.gather(*tasks.values(), return_exceptions=True)))
        fejl = {k: f"{type(v).__name__}: {str(v)[:120]}" for k, v in res.items() if isinstance(v, Exception)}
        sales = res["salg"] if isinstance(res["salg"], list) else []
        if not sales:
            try:
                sales = await boliga_sales(c, addr["postnr"], typ)
                kilder["handler"] = "Boliga"
            except Exception as e:  # noqa: BLE001
                fejl["boliga"] = type(e).__name__
        else:
            kilder["handler"] = "Boligsiden (tinglyste handler)"
    if not isinstance(res["plan"], Exception) and res["plan"]:
        kilder["planer"] = "Plandata.dk"
    if isinstance(res["annoncer"], list):
        kilder["annoncer"] = "Boligsiden"
    return {"adresse": addr, "plan": None if isinstance(res["plan"], Exception) else res["plan"],
            "bolig": None if isinstance(res["bolig"], Exception) else res["bolig"],
            "handler": sales[:100], "marked": market_stats(sales),
            "annoncer": res["annoncer"] if isinstance(res["annoncer"], list) else [],
            "kilder": kilder, "fejl": fejl, "hentet": datetime.utcnow().isoformat(timespec="seconds") + "Z"}


async def market(postnr: str, typ: str = "villa") -> dict:
    """Markedsscanning af et postnummer: annoncer + handler + statistik."""
    import httpx
    if not re.fullmatch(r"\d{4}", postnr or ""):
        raise ValueError("Postnummer skal være 4 cifre")
    async with httpx.AsyncClient(timeout=12, follow_redirects=True) as c:
        lst, sal = await asyncio.gather(boligsiden_listings(c, postnr, typ, 100), boligsiden_sales(c, postnr, typ), return_exceptions=True)
        fejl = {}
        if isinstance(lst, Exception):
            fejl["annoncer"] = type(lst).__name__
            lst = []
        if isinstance(sal, Exception) or not sal:
            if isinstance(sal, Exception):
                fejl["handler"] = type(sal).__name__
            try:
                sal = await boliga_sales(c, postnr, typ)
            except Exception as e:  # noqa: BLE001
                fejl["boliga"] = type(e).__name__
                sal = []
    return {"postnr": postnr, "type": typ, "annoncer": lst, "handler": sal[:150], "marked": market_stats(sal), "fejl": fejl,
            "hentet": datetime.utcnow().isoformat(timespec="seconds") + "Z"}
