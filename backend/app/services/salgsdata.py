"""Naboernes faktiske salgspriser fra Datafordeleren (offentlige grunddata, lovlig adgang).

Kæde: adresse → koordinat (property.geocode) → nærliggende jordstykker (MAT_Lodflade, geometrisk filter i EPSG:25832)
→ BFE-numre (MAT_Jordstykke → MAT_SamletFastEjendom) → ejerskifter (EJF_Ejerskifte) → handelsoplysninger
(EJF_Handelsoplysninger: samletKoebesum, koebsaftaleDato) → boligareal (BBR_Bygning) → kr/m².

Adgang (René opretter én gang):
- MAT og BBR er frie data: en API-nøgle fra Datafordeler Administration (`datafordeler_api_key`).
- EJF (handelspriser) er "niveau 1": private må få adgang, men kræver MitID Erhverv, et IT-system med
  OAuth shared secret (`datafordeler_client_id` + `datafordeler_client_secret`) og en godkendt anmodning
  om EJF-entiteterne Ejerskifte og Handelsoplysninger hos Geodatastyrelsen.

Feltnavnene følger Datafordelerens publicerede GraphQL-skemaer (datafordeler.dk/GraphQLSchema/<REG>.graphql).
Hvis et skema ændrer sig, svarer tjenesten med en GraphQL-fejl, som sendes ærligt videre til brugeren.
"""
from __future__ import annotations

import math
import time
from datetime import date, datetime, timezone
from statistics import median

GQL = "https://graphql.datafordeler.dk"
TOKEN_URL = "https://auth.datafordeler.dk/realms/distribution/protocol/openid-connect/token"
UA = "Jarvis/5 (personlig assistent; github.com/ReneGardos/jarvis)"
KEYS = ("datafordeler_api_key", "datafordeler_client_id", "datafordeler_client_secret")

_token: dict = {"value": "", "exp": 0.0}


class SetupNeeded(RuntimeError):
    """Mangler nøgler/adgang – beskeden forklarer præcis hvad René skal gøre."""


SETUP_TEXT = (
    "Naboernes salgspriser kræver adgang til Datafordeleren: 1) Opret bruger på datafordeler.dk (Administration) "
    "med MitID Erhverv for Success Cleaning ApS. 2) Opret et IT-system med API-nøgle og et med OAuth shared secret. "
    "3) Anmod om adgang til Ejerfortegnelsen (EJF): entiteterne Ejerskifte og Handelsoplysninger. "
    "4) Indsæt nøglerne i Jarvis under Konto → Nøgler (Datafordeler API-nøgle, client id og client secret)."
)


# ---------------- Rene hjælpefunktioner (testes uden net) ----------------
def circle_wkt(x: float, y: float, r: float = 250, n: int = 16) -> str:
    """Polygon (WKT) der tilnærmer en cirkel med radius r meter om et UTM32-punkt."""
    pts = [(x + r * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n)) for k in range(n)]
    pts.append(pts[0])
    return "POLYGON((" + ", ".join(f"{px:.1f} {py:.1f}" for px, py in pts) + "))"


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def nodes(data: dict, entity: str) -> list[dict]:
    return ((data or {}).get(entity) or {}).get("nodes") or []


def parse_sales(skifter: list[dict], handler: list[dict], since_years: int = 3, today: date | None = None) -> list[dict]:
    """Saml ejerskifter og handelsoplysninger til almindelige frie handler. Ren funktion.

    Frasorterer handler uden købesum, familie-/tvangshandler (meget lave beløb) og handler ældre end since_years.
    """
    today = today or date.today()
    by_id = {h.get("id_lokalId"): h for h in handler}
    out = []
    for s in skifter:
        h = by_id.get(s.get("handelsoplysningerLokalId"))
        if not h:
            continue
        pris = h.get("kontantKoebesum") or h.get("samletKoebesum")
        try:
            pris = float(pris)
        except (TypeError, ValueError):
            continue
        dato = (h.get("koebsaftaleDato") or s.get("overtagelsesdato") or "")[:10]
        try:
            d = date.fromisoformat(dato)
        except ValueError:
            continue
        if (today - d).days > since_years * 365 or pris < 300_000:
            continue
        if h.get("bygningerOmfattet") is False:
            continue
        out.append({"bfe": s.get("bestemtFastEjendomBFENr"), "pris": round(pris), "dato": dato})
    # samme ejendom solgt flere gange → behold den nyeste
    newest: dict = {}
    for x in sorted(out, key=lambda x: x["dato"]):
        newest[x["bfe"]] = x
    return sorted(newest.values(), key=lambda x: x["dato"], reverse=True)


def with_area(sales: list[dict], areas: dict) -> dict:
    """Tilføj boligareal og kr/m², fjern afvigere (under 50 % / over 180 % af medianen). Ren funktion."""
    rows = []
    for s in sales:
        a = areas.get(s["bfe"]) or {}
        m2 = a.get("m2")
        row = {**s, "m2": m2, "opfoert": a.get("opfoert"), "adresse": a.get("adresse", "")}
        if m2 and m2 >= 30:
            row["kr_m2"] = round(s["pris"] / m2)
        rows.append(row)
    vals = sorted(r["kr_m2"] for r in rows if r.get("kr_m2"))
    if not vals:
        return {"antal": 0, "handler": rows}
    med = vals[len(vals) // 2]
    ok = [r for r in rows if r.get("kr_m2") and med * 0.5 < r["kr_m2"] < med * 1.8]
    v2 = sorted(r["kr_m2"] for r in ok)
    return {"antal": len(ok), "median_kr_m2": round(median(v2)), "min": v2[0], "max": v2[-1], "handler": ok}


# ---------------- Net ----------------
async def _secret(db, name: str) -> str:
    from app.services.appbuilder import secret
    try:
        return await secret(db, name)
    except Exception:  # noqa: BLE001
        return ""


async def _oauth(db) -> str:
    if _token["value"] and time.time() < _token["exp"] - 60:
        return _token["value"]
    cid, sec = await _secret(db, "datafordeler_client_id"), await _secret(db, "datafordeler_client_secret")
    if not (cid and sec):
        raise SetupNeeded(SETUP_TEXT)
    import httpx
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}) as c:
        r = await c.post(TOKEN_URL, data={"grant_type": "client_credentials", "client_id": cid, "client_secret": sec})
        if r.status_code >= 400:
            raise SetupNeeded(f"Datafordeleren afviste client id/secret (HTTP {r.status_code}). {SETUP_TEXT}")
        j = r.json()
    _token.update(value=j["access_token"], exp=time.time() + float(j.get("expires_in", 3600)))
    return _token["value"]


async def gql(db, register: str, query: str, *, protected: bool = False) -> dict:
    import httpx
    url, headers = f"{GQL}/{register}/v1", {"User-Agent": UA}
    if protected:
        headers["Authorization"] = f"Bearer {await _oauth(db)}"
    else:
        key = await _secret(db, "datafordeler_api_key")
        if not key:
            raise SetupNeeded(SETUP_TEXT)
        url += f"?apiKey={key}"
    async with httpx.AsyncClient(timeout=30, headers=headers) as c:
        r = await c.post(url, json={"query": query})
    if r.status_code in (401, 403):
        raise SetupNeeded(f"Datafordeleren giver ikke adgang til {register} endnu (HTTP {r.status_code}). {SETUP_TEXT}")
    r.raise_for_status()
    j = r.json()
    if j.get("errors"):
        raise RuntimeError(f"{register}: " + "; ".join(e.get("message", "") for e in j["errors"])[:300])
    return j.get("data") or {}


def _ids(xs) -> str:
    return ", ".join(f'"{x}"' for x in xs if x)


async def nearby_bfe(db, x: float, y: float, radius: float = 250, limit: int = 60) -> list[int]:
    t = now_iso()
    lod = nodes(await gql(db, "MAT", f'''{{ MAT_Lodflade(first: {limit}, virkningstid: "{t}",
        where: {{ geometri: {{ intersects: {{ wkt: "{circle_wkt(x, y, radius)}", crs: 25832 }} }} }}) {{ nodes {{ jordstykkeLokalId }} }} }}'''), "MAT_Lodflade")
    js_ids = list({n.get("jordstykkeLokalId") for n in lod if n.get("jordstykkeLokalId")})[:100]
    if not js_ids:
        return []
    js = nodes(await gql(db, "MAT", f'''{{ MAT_Jordstykke(first: 100, virkningstid: "{t}", where: {{ id_lokalId: {{ in: [{_ids(js_ids)}] }} }})
        {{ nodes {{ id_lokalId samletFastEjendomLokalId }} }} }}'''), "MAT_Jordstykke")
    sfe_ids = list({n.get("samletFastEjendomLokalId") for n in js if n.get("samletFastEjendomLokalId")})[:100]
    if not sfe_ids:
        return []
    sfe = nodes(await gql(db, "MAT", f'''{{ MAT_SamletFastEjendom(first: 100, virkningstid: "{t}", where: {{ id_lokalId: {{ in: [{_ids(sfe_ids)}] }} }})
        {{ nodes {{ BFEnummer }} }} }}'''), "MAT_SamletFastEjendom")
    return [int(n["BFEnummer"]) for n in sfe if n.get("BFEnummer")]


async def sales_for(db, bfes: list[int], since_years: int = 3) -> list[dict]:
    t = now_iso()
    bf = ", ".join(str(b) for b in bfes[:100])
    sk = nodes(await gql(db, "EJF", f'''{{ EJF_Ejerskifte(first: 300, virkningstid: "{t}", where: {{ bestemtFastEjendomBFENr: {{ in: [{bf}] }} }})
        {{ nodes {{ bestemtFastEjendomBFENr overtagelsesdato handelsoplysningerLokalId }} }} }}''', protected=True), "EJF_Ejerskifte")
    hid = list({s.get("handelsoplysningerLokalId") for s in sk if s.get("handelsoplysningerLokalId")})[:200]
    if not hid:
        return []
    ho = nodes(await gql(db, "EJF", f'''{{ EJF_Handelsoplysninger(first: 300, virkningstid: "{t}", where: {{ id_lokalId: {{ in: [{_ids(hid)}] }} }})
        {{ nodes {{ id_lokalId samletKoebesum kontantKoebesum koebsaftaleDato bygningerOmfattet }} }} }}''', protected=True), "EJF_Handelsoplysninger")
    return parse_sales(sk, ho, since_years)


async def areas_for(db, bfes: list[int]) -> dict:
    """Boligareal pr. BFE fra BBR (fri data): Ejendomsrelation (BFE) → Grund → Bygning. Summerer boligarealet."""
    if not bfes:
        return {}
    t = now_iso()
    rel = nodes(await gql(db, "BBR", f'''{{ BBR_Ejendomsrelation(first: 200, virkningstid: "{t}", where: {{ bfeNummer: {{ in: [{", ".join(map(str, bfes[:100]))}] }} }})
        {{ nodes {{ id_lokalId bfeNummer }} }} }}'''), "BBR_Ejendomsrelation")
    rel_bfe = {r["id_lokalId"]: int(r["bfeNummer"]) for r in rel if r.get("id_lokalId") and r.get("bfeNummer")}
    if not rel_bfe:
        return {}
    grunde = nodes(await gql(db, "BBR", f'''{{ BBR_Grund(first: 300, virkningstid: "{t}", where: {{ bestemtFastEjendom: {{ in: [{_ids(rel_bfe)}] }} }})
        {{ nodes {{ id_lokalId bestemtFastEjendom }} }} }}'''), "BBR_Grund")
    grund_bfe = {g["id_lokalId"]: rel_bfe.get(g.get("bestemtFastEjendom")) for g in grunde if g.get("id_lokalId")}
    if not grund_bfe:
        return {}
    byg = nodes(await gql(db, "BBR", f'''{{ BBR_Bygning(first: 300, virkningstid: "{t}", where: {{ grund: {{ in: [{_ids(grund_bfe)}] }} }})
        {{ nodes {{ grund byg039BygningensSamledeBoligAreal byg026Opfoerelsesaar }} }} }}'''), "BBR_Bygning")
    out: dict = {}
    for b in byg:
        bfe = grund_bfe.get(b.get("grund"))
        if not bfe:
            continue
        a = out.setdefault(bfe, {"m2": 0, "opfoert": None})
        a["m2"] += int(b.get("byg039BygningensSamledeBoligAreal") or 0)
        a["opfoert"] = a["opfoert"] or b.get("byg026Opfoerelsesaar")
    return {k: v for k, v in out.items() if v["m2"]}


async def comps(db, adresse: str, radius: float = 250, since_years: int = 3) -> dict:
    """Naboernes handler omkring en adresse med median kr/m²."""
    from app.services import property as P
    g = await P.geocode(adresse)
    x, y = P.wgs84_to_utm32(g["lat"], g["lon"])
    bfes = await nearby_bfe(db, x, y, radius)
    if not bfes:
        return {"antal": 0, "handler": [], "adresse": g.get("adresse"), "radius_m": radius,
                "kilde": "Datafordeleren (MAT, EJF, BBR)", "note": "Ingen ejendomme fundet i radius"}
    sales = await sales_for(db, bfes, since_years)
    try:
        areas = await areas_for(db, [s["bfe"] for s in sales])
    except SetupNeeded:
        raise
    except Exception:  # noqa: BLE001 – priser uden areal er stadig nyttige
        areas = {}
    res = with_area(sales, areas)
    res.update({"adresse": g.get("adresse"), "radius_m": radius, "aar": since_years, "ejendomme_i_radius": len(bfes),
                "kilde": "Ejerfortegnelsen (Geodatastyrelsen, CC BY 4.0), Matriklen og BBR via Datafordeleren"})
    return res


async def status(db) -> dict:
    have = {k: bool(await _secret(db, k)) for k in KEYS}
    return {"klar": all(have.values()), "noegler": have, "vejledning": SETUP_TEXT}
