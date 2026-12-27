"""Ejendomsmappe: alt offentligt om én adresse samlet ét sted.

Kilder (hver hentes for sig; fejler én, kommer resten stadig med, og fejlen står i svaret):
- Adresse og koordinat: property.geocode (OpenStreetMap/Photon).
- Planer og byggeret: Plandata.dk (lokalplan, kommuneplanramme) via property.plan_at.
- Matrikel og BBR (Datafordeleren, kræver API-nøgle under Konto → Nøgler): jordstykke, matrikelnr., ejerlav,
  grundareal, grundens omrids, bygninger med anvendelse, opførelsesår, arealer, etager, tag, ydervæg og varme.
- Geo: jordart (GEUS via Klimadatastyrelsen), vejstøj (Miljøstyrelsens støjkort), jordforurening V1/V2 (Miljøportalen).
- Salg og annoncer: Boligsiden (offentlige, men uofficielle JSON-svar – kan ændre sig) og Boliga som reserve.
- Dokumenter: direkte links til lokalplan-PDF'er, BBR-meddelelse, jordforureningsattest, tinglysning (servitutter),
  energimærke, LER (ledninger/kloak), kommunens byggesagsarkiv (tegninger og kloaktegninger) og Danmarks Arealinformation.
Parserne er rene funktioner (testes uden net).
"""
from __future__ import annotations

import asyncio
import re
import statistics
from datetime import date, datetime, timezone
from typing import Any
from urllib.parse import quote, urlencode

UA = "Mozilla/5.0 (compatible; JarvisEjendom/1.0; +https://renegardos.github.io/jarvis/)"
GEUS = "https://kort.vd.dk/server/rest/services/Grunddata/Jordartskort_GEUS/MapServer/1/query"
STOEJ = "https://wfs2-miljoegis.mim.dk/stoej/ows"
DKJORD = "https://jord.miljoeportal.dk/geo/wfs"
BOLIGSIDEN = "https://api.boligsiden.dk"
OVERPASS = "https://overpass-api.de/api/interpreter"
# Spejle: overpass-api.de afviser ofte forespørgsler fra skyen (429/504) – så prøves de næste
OVERPASS_MIRRORS = [OVERPASS, "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
ESRI_EXPORT = "https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/export"
BYG_TYPE = {"garage": "Garage", "carport": "Carport", "shed": "Udhus", "greenhouse": "Drivhus", "hut": "Udhus", "garages": "Garage", "roof": "Overdækning",
            "house": "Hus", "detached": "Hus", "residential": "Bolig", "semidetached_house": "Dobbelthus", "terrace": "Rækkehus", "apartments": "Etagebolig", "farm": "Stuehus", "barn": "Lade"}
STOEJ_LAYERS = [("stoej:b1_dk_aggroad_lden1_5_test", "Vejstøj i byer"), ("stoej:a1_mroad_lden_1_5", "Større veje")]
NOISE_IN_TO_DB = {1: 55, 2: 60, 3: 65, 4: 70, 5: 75}

# BBR-kodelister (teknik.bbr.dk/kodelister) – de mest brugte værdier
ANVENDELSE = {"110": "Stuehus til landbrug", "120": "Fritliggende enfamiliehus", "121": "Sammenbygget enfamiliehus", "122": "Fritliggende enfamiliehus i tæt-lav",
              "130": "Række-, kæde- eller dobbelthus", "131": "Række-, kæde- og klyngehus", "132": "Dobbelthus", "140": "Etagebolig", "510": "Sommerhus",
              "585": "Anneks", "910": "Garage", "920": "Carport", "930": "Udhus", "940": "Drivhus", "950": "Fritliggende overdækning", "960": "Fritliggende udestue", "970": "Tiloversbleven landbrugsbygning"}
YDERVAEG = {"1": "Mursten", "2": "Letbeton", "3": "Fibercement (asbest)", "4": "Bindingsværk", "5": "Træ", "6": "Betonelementer", "8": "Metal",
            "10": "Fibercement (asbestfri)", "11": "Plast", "12": "Glas", "80": "Ingen", "90": "Andet"}
TAG = {"1": "Fladt tag (built-up)", "2": "Tagpap med hældning", "3": "Fibercement (asbest)", "4": "Betontagsten", "5": "Tegl", "6": "Metal",
       "7": "Strå", "10": "Fibercement (asbestfri)", "11": "PVC", "12": "Glas", "20": "Grønt tag", "80": "Ingen", "90": "Andet"}
VARME = {"1": "Fjernvarme", "2": "Centralvarme (én fyringsenhed)", "3": "Ovne", "5": "Varmepumpe", "6": "Centralvarme (to fyringsenheder)",
         "7": "Elvarme", "8": "Gasradiator", "9": "Ingen varme", "99": "Blandet"}
BRAENDSEL = {"1": "El", "2": "Gas", "3": "Olie", "4": "Fast brændsel", "6": "Halm", "7": "Naturgas", "9": "Andet"}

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



# ---------------- rene parsere ----------------
def code(v: Any) -> str:
    """BBR-koder kommer som tal, tekst eller {"kode": …}. Returnér koden som tekst."""
    if isinstance(v, dict):
        v = v.get("kode") or v.get("value")
    return str(v).strip() if v not in (None, "") else ""


def parse_buildings(nodes: list[dict]) -> list[dict]:
    out = []
    for b in nodes or []:
        a = code(b.get("byg021BygningensAnvendelse"))
        out.append({
            "anvendelse_kode": a, "anvendelse": ANVENDELSE.get(a, f"Kode {a}" if a else "Ukendt"),
            "opfoert": _num(b.get("byg026Opfoerelsesaar")), "ombygget": _num(b.get("byg027OmTilbygningsaar")),
            "bebygget_m2": _num(b.get("byg041BebyggetAreal")), "samlet_m2": _num(b.get("byg038SamletBygningsareal")),
            "bolig_m2": _num(b.get("byg039BygningensSamledeBoligAreal")), "erhverv_m2": _num(b.get("byg040BygningensSamledeErhvervsAreal")),
            "etager": _num(b.get("byg054AntalEtager")),
            "ydervaeg": YDERVAEG.get(code(b.get("byg032YdervaeggensMateriale")), "") or None,
            "tag": TAG.get(code(b.get("byg033Tagdaekningsmateriale")), "") or None,
            "varme": VARME.get(code(b.get("byg056Varmeinstallation")), "") or None,
            "braendsel": BRAENDSEL.get(code(b.get("byg057Opvarmningsmiddel")), "") or None,
            "punkt": parse_wkt_point(b.get("byg404Koordinat")),     # BBR's eget punkt for bygningen (UTM32) – ligger på huset
            "asbest": code(b.get("byg036AsbestholdigtMateriale")) not in ("", "0", "1") or "asbest" in (TAG.get(code(b.get("byg033Tagdaekningsmateriale")), "") + YDERVAEG.get(code(b.get("byg032YdervaeggensMateriale")), "")).lower(),
        })
    # Største boligbygning først
    return sorted(out, key=lambda x: -((x["bolig_m2"] or 0) * 10 + (x["bebygget_m2"] or 0)))


def parse_wkt_point(w: Any) -> list[float] | None:
    """WKT POINT eller GeoJSON-punkt → [x, y] (UTM32). Ren funktion."""
    if isinstance(w, dict) and isinstance(w.get("coordinates"), (list, tuple)) and len(w["coordinates"]) >= 2:
        try:
            return [float(w["coordinates"][0]), float(w["coordinates"][1])]
        except (TypeError, ValueError):
            return None
    m = re.search(r"POINT\s*Z?\s*\(\s*([-\d.eE]+)\s+([-\d.eE]+)", w) if isinstance(w, str) else None
    return [float(m.group(1)), float(m.group(2))] if m else None


def parse_wkt_polygon(w: Any) -> list[list[float]] | None:
    """WKT POLYGON/MULTIPOLYGON eller GeoJSON → ydre ring som [[x,y], …] (UTM32). Ren funktion."""
    if isinstance(w, dict) and w.get("coordinates"):
        c = w["coordinates"]
        ring = c[0][0] if w.get("type") == "MultiPolygon" else c[0]
        return [[float(x), float(y)] for x, y, *_ in ring]
    if not isinstance(w, str) or "POLYGON" not in w.upper():
        return None
    m = re.search(r"\(\(+([^()]+)\)", w)
    if not m:
        return None
    pts = []
    for pair in m.group(1).split(","):
        xs = pair.strip().split()
        if len(xs) >= 2:
            pts.append([float(xs[0]), float(xs[1])])
    return pts if len(pts) >= 3 else None


def polygon_area(pts: list[list[float]]) -> float:
    return abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2


def parse_jordart(body: Any) -> str | None:
    feats = (body or {}).get("features") or []
    a = (feats[0].get("attributes") if feats else None) or {}
    return a.get("jordart") or a.get("TSYM") or None


def jordart_vurdering(j: str | None) -> dict:
    """Groft skøn over funderingsforhold ud fra overfladens jordart (GEUS 1:25.000/200.000). Ikke en geoteknisk rapport."""
    t = (j or "").lower()
    if not t:
        return {"niveau": "ukendt", "tekst": "Jordart ikke fundet – få lavet en jordbundsundersøgelse før byggeri."}
    if any(k in t for k in ("tørv", "gytje", "organisk", "marsk", "strandeng", "ferskvand")):
        return {"niveau": "høj", "tekst": f"{j}: blød/organisk jord – risiko for sætninger. Geoteknisk undersøgelse og evt. pæle eller dybere fundament."}
    if "ler" in t or "moræne" in t:
        return {"niveau": "lav", "tekst": f"{j}: normalt gode funderingsforhold for et parcelhus (frostfri dybde 0,9 m)."}
    if "sand" in t or "grus" in t:
        return {"niveau": "lav", "tekst": f"{j}: normalt gode funderingsforhold; god dræning."}
    return {"niveau": "middel", "tekst": f"{j}: tjek funderingsforholdene lokalt."}


def parse_noise(body: Any) -> int | None:
    best = None
    for f in (body or {}).get("features") or []:
        p = f.get("properties") or {}
        lo = _num(p.get("db_low")) or NOISE_IN_TO_DB.get(int(_num(p.get("noise_in")) or 0))
        if lo and (best is None or lo > best):
            best = int(lo)
    return best


def parse_dkjord(body: Any) -> list[dict]:
    out = []
    for f in (body or {}).get("features") or []:
        p = f.get("properties") or {}
        out.append({"nr": p.get("Lokalitetsnr"), "navn": p.get("Lokalitetsnavn"), "attest": p.get("Jordforureningsattester")})
    return out


def documents(adr: dict, mat: dict | None, plan: dict | None, kommune: str) -> list[dict]:
    """Direkte links til dokumenter og registre for adressen. Ren funktion."""
    a = adr.get("adresse") or ""
    q = quote(a)
    docs = []
    if plan and (plan.get("lokalplan") or {}).get("link"):
        lp = plan["lokalplan"]; docs.append({"titel": f"Lokalplan {lp.get('nr') or ''} {lp.get('navn') or ''}".strip(), "url": lp["link"], "hvad": "Lokalplanens PDF med bestemmelser (bebyggelse, højde, materialer)", "type": "plan"})
    if plan and (plan.get("kommuneplanramme") or {}).get("link"):
        kp = plan["kommuneplanramme"]; docs.append({"titel": f"Kommuneplanramme {kp.get('nr') or ''}".strip(), "url": kp["link"], "hvad": "Kommuneplanens rammer for området", "type": "plan"})
    if mat and mat.get("ejerlavskode") and mat.get("matrikelnr"):
        docs.append({"titel": "Jordforureningsattest", "url": "https://jord.miljoeportal.dk/report/?" + urlencode({"elav": mat["ejerlavskode"], "matrnr": mat["matrikelnr"]}), "hvad": "Officiel attest om kortlagt forurening (PDF)", "type": "miljø"})
    docs += [
        {"titel": "BBR-meddelelse", "url": "https://bbr.dk/se-bbr-oplysninger", "hvad": "Bygningens registrerede data – søg på adressen", "type": "register"},
        {"titel": "Byggesagsarkiv: tegninger og kloaktegninger", "url": f"https://www.google.com/search?q={quote(kommune + ' kommune byggesagsarkiv weblager')}" if kommune else "https://weblager.dk/", "hvad": f"{kommune or 'Kommunens'} arkiv med godkendte tegninger, byggetilladelser og kloaktegninger (søg på adressen)", "type": "tegninger"},
        {"titel": "LER – ledninger og kloak i jorden", "url": "https://ler.dk/", "hvad": "Gratis graveforespørgsel: placering af kloak, el, vand, fjernvarme og fiber før du graver", "type": "tegninger"},
        {"titel": "Servitutter og skøde (Tinglysning)", "url": "https://www.tinglysning.dk/", "hvad": "Tinglyste servitutter, pantehæftelser og skøder – søg på adressen", "type": "jura"},
        {"titel": "Energimærke", "url": "https://sparenergi.dk/forbruger/vaerktoejer/find-dit-energimaerke", "hvad": "Gældende energimærke og forslag til forbedringer", "type": "register"},
        {"titel": "Danmarks Arealinformation", "url": "https://arealinformation.miljoeportal.dk/", "hvad": "Kort over beskyttet natur, fredninger, drikkevand, jordforurening og zoner", "type": "miljø"},
        {"titel": "Plandata-kort", "url": "https://kort.plandata.dk/", "hvad": "Alle planer på kortet (lokalplaner, zoner, kommuneplan)", "type": "plan"},
        {"titel": "Salgsopstilling og tidligere salg (Boligsiden)", "url": f"https://www.google.com/search?q={quote('site:boligsiden.dk ' + a)}", "hvad": "Annonce/salgsopstilling og handelshistorik for adressen", "type": "salg"},
        {"titel": "Solgte boliger i området (Boliga)", "url": f"https://www.boliga.dk/salg/resultater?zipcodeFrom={adr.get('postnr')}&zipcodeTo={adr.get('postnr')}" if adr.get("postnr") else "https://www.boliga.dk/salg", "hvad": "Handelspriser i postnummeret", "type": "salg"},
        {"titel": "Skråfoto og kort (Dataforsyningen)", "url": f"https://skraafoto.dataforsyningen.dk/?search={q}", "hvad": "Skråfotos af huset fra alle fire sider", "type": "kort"},
    ]
    return docs


def summarize(d: dict) -> list[dict]:
    """Vurderinger og røde flag ud fra de hentede data. Ren funktion."""
    out = []
    plan, br, geo, b = d.get("plan") or {}, d.get("byggeret") or {}, d.get("geo") or {}, (d.get("bygninger") or [None])[0]
    if br.get("rest_m2") is not None:
        out.append({"type": "mulighed" if br["rest_m2"] >= 15 else "info", "tekst": f"Ledig byggeret ca. {br['rest_m2']} m² ({br.get('bebygpct')} % efter {br.get('kilde')})."})
    if plan.get("lokalplan"):
        out.append({"type": "info", "tekst": f"Lokalplan {plan['lokalplan'].get('nr') or ''} gælder – læs bestemmelserne om udseende og placering før en tilbygning."})
    if (plan.get("zone") or "").lower().startswith("land"):
        out.append({"type": "advarsel", "tekst": "Landzone: tilbygning kræver ofte landzonetilladelse (over 250 m² samlet boligareal)."})
    if geo.get("forurening"):
        out.append({"type": "advarsel", "tekst": "Grunden er kortlagt for jordforurening (V1/V2) – jordflytning skal anmeldes, og lån/forsikring kan påvirkes."})
    if (geo.get("stoej_db") or 0) >= 58:
        out.append({"type": "advarsel", "tekst": f"Vejstøj ca. {geo['stoej_db']} dB (Lden) – over Miljøstyrelsens vejledende grænse på 58 dB for boliger."})
    if (geo.get("jord") or {}).get("niveau") == "høj":
        out.append({"type": "advarsel", "tekst": geo["jord"]["tekst"]})
    if b:
        if b.get("asbest"):
            out.append({"type": "advarsel", "tekst": "Materialer der kan indeholde asbest (tag eller facade) – tjek før renovering."})
        if b.get("braendsel") == "Olie":
            out.append({"type": "advarsel", "tekst": "Oliefyr registreret – tjek olietank (kan være nedgravet) og overvej varmepumpe."})
        if (b.get("opfoert") or 3000) < 1979:
            out.append({"type": "mulighed", "tekst": f"Opført {int(b['opfoert'])}: typisk lidt isolering – efterisolering af loft og hulmur giver ofte god besparelse."})
    s = (d.get("salg") or {}).get("marked") or {}
    if s.get("median_kvm_pris"):
        out.append({"type": "info", "tekst": f"Områdets m²-pris (median) ca. {int(s['median_kvm_pris']):,} kr. ({s.get('antal')} handler)".replace(",", ".")})
    return out


def point_in_poly(x: float, y: float, ring: list[list[float]]) -> bool:
    inside = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i][:2], ring[(i + 1) % len(ring)][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / ((y2 - y1) or 1e-12) + x1:
            inside = not inside
    return inside


def centroid(ring: list[list[float]]) -> tuple[float, float]:
    return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)


def parse_overpass(body: Any, to_utm) -> list[dict]:
    """Overpass "out geom" → bygningspolygoner i UTM32 (ydre ring, uden lukkepunkt). to_utm(lat, lon) → (x, y). Ren funktion."""
    out = []
    for el in (body or {}).get("elements") or []:
        geom = el.get("geometry") or []
        if el.get("type") != "way" or len(geom) < 4:
            continue
        ring = [list(to_utm(g["lat"], g["lon"])) for g in geom]
        if ring[0] == ring[-1]:
            ring = ring[:-1]
        if len(ring) < 3:
            continue
        tags = el.get("tags") or {}
        out.append({"id": el.get("id"), "ring": [[round(x, 2), round(y, 2)] for x, y in ring], "areal": round(polygon_area(ring), 1),
                    "osm_type": tags.get("building") or "yes", "etager": _num(tags.get("building:levels")), "tagform": tags.get("roof:shape"),
                    "husnr": (tags.get("addr:housenumber") or "").strip().lower() or None, "vej": (tags.get("addr:street") or "").strip().lower() or None})
    return out


OSM_API = "https://api.openstreetmap.org/api/0.6/map.json"


def parse_osm_map(body: Any, to_utm) -> list[dict]:
    """OSM API "map"-svar (noder + veje hver for sig) → samme bygningsliste som parse_overpass. Ren funktion."""
    els = (body or {}).get("elements") or []
    nodes = {e["id"]: e for e in els if e.get("type") == "node" and "lat" in e}
    ways = []
    for e in els:
        if e.get("type") != "way" or "building" not in (e.get("tags") or {}):
            continue
        geom = [{"lat": nodes[n]["lat"], "lon": nodes[n]["lon"]} for n in e.get("nodes") or [] if n in nodes]
        if len(geom) == len(e.get("nodes") or []):   # veje der rækker ud over udsnittet mangler noder – spring dem over
            ways.append({"type": "way", "id": e["id"], "tags": e.get("tags"), "geometry": geom})
    # adressepunkter (noder med husnummer) lånes ud til den bygning, de ligger i
    out = parse_overpass({"elements": ways}, to_utm)
    for nd in nodes.values():
        t = nd.get("tags") or {}
        if not t.get("addr:housenumber"):
            continue
        x, y = to_utm(nd["lat"], nd["lon"])
        for b in out:
            if not b.get("husnr") and point_in_poly(x, y, b["ring"]):
                b["husnr"], b["vej"] = t["addr:housenumber"].strip().lower(), (t.get("addr:street") or "").strip().lower() or None
    return out


def split_address(adr: str) -> tuple[str, str]:
    """"Danmarksgade 31, 7430 Ikast" → ("danmarksgade", "31"). Ren funktion."""
    import re
    m = re.match(r"\s*(.+?)\s+(\d+\s*[A-Za-z]?)\b", str(adr or ""))
    return (m.group(1).strip().lower(), m.group(2).replace(" ", "").lower()) if m else ("", "")


RESIDENTIAL = {"house", "detached", "residential", "semidetached_house", "terrace", "farm", "bungalow", "yes", "apartments"}


def house_area_bbr(bbr: list[dict]) -> float | None:
    """Beboelsens bebyggede areal fra BBR (den største boligbygning). Ren funktion."""
    bol = [b for b in (bbr or []) if b.get("bebygget_m2") and not str(b.get("anvendelse_kode") or "").startswith(("9", "585"))
           and not re.search(r"garage|carport|udhus|drivhus|skur|overdæk", str(b.get("anvendelse") or ""), re.I)]
    return max((b["bebygget_m2"] for b in bol), default=None)


def pick_house(cands: list[dict], x: float, y: float, bbr: list[dict], dist) -> dict:
    """Vælg huset blandt bygningerne: indeholder adressepunktet, passer med BBR's areal, er en boligbygning og ligger tæt på.
    Adressepunktet kan ligge ude ved vejen – så afgør BBR-arealet. Ren funktion."""
    import math
    A = house_area_bbr(bbr)
    def score(b):
        fit = math.exp(-abs(math.log(max(b["areal"], 1) / A)) * 2.2) if A else 0.4
        inside = point_in_poly(x, y, b["ring"])
        return fit * 3.2 + (1.6 if inside else 0) - dist(b) / 14 + (0.5 if b.get("osm_type") in RESIDENTIAL else -0.6) + (0.3 if b["areal"] >= 50 else -0.8)
    return max(cands, key=score)


def main_bbr_point(bbr: list[dict]) -> list[float] | None:
    """Punktet for hovedhuset i BBR (største boligbygning; udhuse/garager tæller ikke). Ren funktion."""
    bol = [b for b in (bbr or []) if b.get("punkt") and not str(b.get("anvendelse_kode") or "").startswith(("9", "585"))]
    if not bol:
        return None
    return max(bol, key=lambda b: ((b.get("bolig_m2") or 0) * 10 + (b.get("bebygget_m2") or 0)))["punkt"]


def classify_footprints(blds: list[dict], x: float, y: float, grund: list[list[float]] | None, bbr: list[dict], adresse: str = "") -> dict:
    """Hvilken bygning er huset, og hvilke er udhuse på samme grund? Matcher udhuse med BBR (garage/carport/udhus) på areal. Ren funktion."""
    if not blds:
        return {"hus": None, "udhuse": []}
    def dist(b):
        cx, cy = centroid(b["ring"])
        return 0 if point_in_poly(x, y, b["ring"]) else ((cx - x) ** 2 + (cy - y) ** 2) ** 0.5
    on = [b for b in blds if grund and point_in_poly(*centroid(b["ring"]), grund)] if grund else [b for b in blds if dist(b) < 45]
    if not on:
        on = [min(blds, key=dist)]
    # Huset: den bygning, BBR's eget punkt for hovedhuset ligger i (sikrest), ellers samme vej og husnummer i OSM,
    # ellers den der indeholder adressepunktet, ellers den største tæt på
    vej, nr = split_address(adresse)
    main = main_bbr_point(bbr)
    hit = [b for b in blds if main and point_in_poly(main[0], main[1], b["ring"])]
    tagged = [b for b in blds if nr and b.get("husnr") == nr and (not b.get("vej") or not vej or b["vej"] == vej) and dist(b) < 150]
    if hit:
        hus = min(hit, key=lambda b: b["areal"])           # inderste, hvis omrids overlapper
        if hus not in on:
            on = list({id(b): b for b in on + [hus]}.values())
    elif tagged:
        hus = max(tagged, key=lambda b: b["areal"])
        if hus not in on:
            on = [b for b in blds if dist(b) < 60 and (not grund or point_in_poly(*centroid(b["ring"]), grund))] + [hus]
            on = list({id(b): b for b in on}.values())
    else:
        hus = pick_house(on if grund else [b for b in blds if dist(b) < 60] or on, x, y, bbr, dist)
        if hus not in on:
            on = list({id(b): b for b in on + [hus]}.values())
    rest = [b for b in on if b is not hus]
    small = [b for b in (bbr or []) if str(b.get("anvendelse_kode") or "").startswith(("9", "585"))]
    udhuse = []
    for b in sorted(rest, key=lambda b: -b["areal"]):
        typ = BYG_TYPE.get(b["osm_type"])
        if small:
            best = min(small, key=lambda s: abs((s.get("bebygget_m2") or 0) - b["areal"]))
            if abs((best.get("bebygget_m2") or 0) - b["areal"]) < max(8, b["areal"] * 0.35):
                typ = best["anvendelse"]; small.remove(best)
        udhuse.append({**b, "type": typ or ("Udhus" if b["areal"] < 25 else "Garage/udhus" if b["areal"] < 60 else "Bygning")})
    return {"hus": {**hus, "type": BYG_TYPE.get(hus["osm_type"], "Hus")}, "udhuse": udhuse[:8]}


ARCHIVE_HOSTS = {"weblager.dk": "Weblager", "filarkiv.dk": "Filarkiv", "eskot.dk": "Eskot", "byggesager": "Kommunen"}


def pick_archive(results: list[dict], kommune: str) -> list[dict]:
    """Websøgeresultater → kommunens digitale byggesagsarkiv (Weblager, Filarkiv eller kommunens eget). Ren funktion."""
    out, seen = [], set()
    k = (kommune or "").lower().replace("å", "aa").replace("ø", "oe").replace("æ", "ae")
    for r in results or []:
        url = str(r.get("url") or ""); low = url.lower(); title = str(r.get("title") or "")
        system = next((v for h, v in ARCHIVE_HOSTS.items() if h in low and h != "byggesager"), None)
        if not system and ("byggesag" in low or "byggesag" in title.lower()) and (k[:5] in low or ".dk" in low) and "bolius" not in low:
            system = "Kommunen"
        if not system:
            continue
        host = low.split("/")[2] if "//" in low else low
        key = (system, host)
        if key in seen:
            continue
        seen.add(key)
        out.append({"titel": title[:90] or f"{system} – byggesagsarkiv", "url": url, "system": system})
    return out[:3]


async def archive_links(kommune: str) -> list[dict]:
    """Find kommunens byggesagsarkiv med tegninger og kloaktegninger (bedste forsøg via websøgning)."""
    if not kommune:
        return []
    from app.tools import web
    res = await web.search(f"{kommune} kommune byggesagsarkiv tegninger weblager filarkiv", limit=8)
    return pick_archive(res, kommune)


# ---------------- hentning ----------------
async def _get(client, url: str, params: dict | None = None) -> Any:
    r = await client.get(url, params=params, headers={"User-Agent": UA, "Accept": "application/json"})
    r.raise_for_status()
    return r.json()


async def geo_at(client, lat: float, lon: float, x: float, y: float) -> dict:
    pt = f"POINT({x:.2f} {y:.2f})"
    async def jord():
        return parse_jordart(await _get(client, GEUS, {"geometry": f"{lon},{lat}", "geometryType": "esriGeometryPoint", "inSR": "4326", "outFields": "jordart,TSYM", "f": "json"}))
    async def stoej():
        best = None
        for layer, _ in STOEJ_LAYERS:
            v = parse_noise(await _get(client, STOEJ, {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": layer, "outputFormat": "application/json",
                                                      "count": "5", "propertyName": "db_low,db_high,noise_in", "CQL_FILTER": f"INTERSECTS(wkb_geometry,SRID=25832;{pt})"}))
            if v and (best is None or v > best):
                best = v
        return best
    async def forurening():
        hits = []
        for layer in ("DKJord:View_V1Flader", "DKJord:View_V2Flader"):
            for h in parse_dkjord(await _get(client, DKJORD, {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": layer, "outputFormat": "application/json",
                                                              "count": "5", "propertyName": "Lokalitetsnr,Lokalitetsnavn,Jordforureningsattester", "CQL_FILTER": f"INTERSECTS(Fladegeometri,SRID=25832;{pt})"})):
                hits.append({**h, "niveau": layer[-8:-6]})
        return hits
    res = await asyncio.gather(jord(), stoej(), forurening(), return_exceptions=True)
    j, s, f = (None if isinstance(r, Exception) else r for r in res)
    return {"jordart": j, "jord": jordart_vurdering(j) if not isinstance(res[0], Exception) else None, "stoej_db": s, "forurening": f or [],
            "fejl": [n for n, r in zip(("jordart", "støj", "jordforurening"), res) if isinstance(r, Exception)]}


async def matrikel_bbr(db, x: float, y: float) -> dict:
    """Jordstykke (matrikelnr., ejerlav, areal, omrids) og bygninger fra Datafordeleren. Kræver API-nøgle."""
    from app.services import salgsdata as SD
    t = SD.now_iso()
    lod = SD.nodes(await SD.gql(db, "MAT", f'''{{ MAT_Lodflade(first: 3, virkningstid: "{t}",
        where: {{ geometri: {{ intersects: {{ wkt: "{SD.circle_wkt(x, y, 0.5, 8)}", crs: 25832 }} }} }}) {{ nodes {{ jordstykkeLokalId geometri }} }} }}'''), "MAT_Lodflade")
    if not lod:
        return {"matrikel": None, "bygninger": []}
    jid = lod[0].get("jordstykkeLokalId")
    poly = parse_wkt_polygon(lod[0].get("geometri"))
    js = SD.nodes(await SD.gql(db, "MAT", f'''{{ MAT_Jordstykke(first: 1, virkningstid: "{t}", where: {{ id_lokalId: {{ eq: "{jid}" }} }})
        {{ nodes {{ id_lokalId matrikelnummer registreretAreal samletFastEjendomLokalId ejerlavLokalId }} }} }}'''), "MAT_Jordstykke")
    j = js[0] if js else {}
    mat = {"matrikelnr": j.get("matrikelnummer"), "grundareal": _num(j.get("registreretAreal")), "omrids": poly,
           "omrids_areal": round(polygon_area(poly)) if poly else None, "ejerlav": None, "ejerlavskode": None, "bfe": None}
    try:
        if j.get("ejerlavLokalId"):
            el = SD.nodes(await SD.gql(db, "MAT", f'''{{ MAT_Ejerlav(first: 1, virkningstid: "{t}", where: {{ id_lokalId: {{ eq: "{j['ejerlavLokalId']}" }} }}) {{ nodes {{ ejerlavsnavn ejerlavskode }} }} }}'''), "MAT_Ejerlav")
            if el:
                mat["ejerlav"], mat["ejerlavskode"] = el[0].get("ejerlavsnavn"), str(el[0].get("ejerlavskode") or "") or None
        if j.get("samletFastEjendomLokalId"):
            sfe = SD.nodes(await SD.gql(db, "MAT", f'''{{ MAT_SamletFastEjendom(first: 1, virkningstid: "{t}", where: {{ id_lokalId: {{ eq: "{j['samletFastEjendomLokalId']}" }} }}) {{ nodes {{ BFEnummer }} }} }}'''), "MAT_SamletFastEjendom")
            if sfe:
                mat["bfe"] = int(sfe[0]["BFEnummer"])
    except Exception:  # noqa: BLE001 – ejerlav/BFE er rart, ikke nødvendigt
        pass
    byg = []
    if mat["bfe"]:
        rel = SD.nodes(await SD.gql(db, "BBR", f'''{{ BBR_Ejendomsrelation(first: 5, virkningstid: "{t}", where: {{ bfeNummer: {{ eq: {mat['bfe']} }} }}) {{ nodes {{ id_lokalId }} }} }}'''), "BBR_Ejendomsrelation")
        rid = [r["id_lokalId"] for r in rel if r.get("id_lokalId")]
        if rid:
            gr = SD.nodes(await SD.gql(db, "BBR", f'''{{ BBR_Grund(first: 10, virkningstid: "{t}", where: {{ bestemtFastEjendom: {{ in: [{SD._ids(rid)}] }} }}) {{ nodes {{ id_lokalId }} }} }}'''), "BBR_Grund")
            gid = [g["id_lokalId"] for g in gr if g.get("id_lokalId")]
            if gid:
                fields = "byg021BygningensAnvendelse byg026Opfoerelsesaar byg027OmTilbygningsaar byg032YdervaeggensMateriale byg033Tagdaekningsmateriale byg038SamletBygningsareal byg039BygningensSamledeBoligAreal byg040BygningensSamledeErhvervsAreal byg041BebyggetAreal byg054AntalEtager byg056Varmeinstallation byg057Opvarmningsmiddel status"
                q = lambda f: f'''{{ BBR_Bygning(first: 20, virkningstid: "{t}", where: {{ grund: {{ in: [{SD._ids(gid)}] }} }}) {{ nodes {{ {f} }} }} }}'''  # noqa: E731
                try:                                     # med bygningens eget punkt; kender registret ikke feltet, hentes uden
                    bn = SD.nodes(await SD.gql(db, "BBR", q(fields + " byg404Koordinat")), "BBR_Bygning")
                except RuntimeError:
                    bn = SD.nodes(await SD.gql(db, "BBR", q(fields)), "BBR_Bygning")
                byg = parse_buildings([b for b in bn if str(b.get("status") or "6") in ("6", "Opført", "")] or bn)
    return {"matrikel": mat, "bygninger": byg}


async def footprints(client, lat: float, lon: float) -> list[dict]:
    """Bygningsomrids fra OpenStreetMap (i Danmark for det meste importeret fra GeoDanmark) inden for 90 m."""
    from app.services import property as P
    q = f"[out:json][timeout:20];way[building](around:120,{lat:.6f},{lon:.6f});out tags geom;"
    errs = []
    # 1) OpenStreetMaps eget API (kort-udsnit) – stabilt og hurtigt for et lille område. Overpass-spejlene er ofte nede
    #    eller svarer "200 OK" med en fejlside, så de er kun reserve og får kort tid hver.
    try:
        import math
        dlat, dlon = 110 / 111320, 110 / (111320 * math.cos(math.radians(lat)))
        r = await client.get(OSM_API, params={"bbox": f"{lon - dlon:.6f},{lat - dlat:.6f},{lon + dlon:.6f},{lat + dlat:.6f}"}, headers={"User-Agent": UA, "Accept": "application/json"}, timeout=12)
        r.raise_for_status()
        return parse_osm_map(r.json(), P.wgs84_to_utm32)
    except Exception as e:  # noqa: BLE001
        errs.append(f"osm-api: {str(e)[:60] or type(e).__name__}")
    for url in OVERPASS_MIRRORS:
        try:
            r = await client.post(url, data={"data": q}, headers={"User-Agent": UA}, timeout=8)
            r.raise_for_status()
            if not r.text.lstrip().startswith("{"):
                raise RuntimeError("fejlside i stedet for data")
            return parse_overpass(r.json(), P.wgs84_to_utm32)
        except Exception as e:  # noqa: BLE001
            errs.append(f"{url.split('/')[2]}: {str(e)[:60] or type(e).__name__}")
    raise RuntimeError("Bygningsomrids kunne ikke hentes – " + "; ".join(errs))


def aerial_bbox(x: float, y: float, r: float = 40) -> list[float]:
    return [round(x - r, 2), round(y - r, 2), round(x + r, 2), round(y + r, 2)]


def utm32_to_wgs84(e: float, n: float) -> tuple[float, float]:
    """UTM zone 32N (ETRS89/WGS84) → (lat, lon) i grader. Ren funktion (Krüger-serie, mm-præcis i Danmark)."""
    import math
    a, f, k0 = 6378137.0, 1 / 298.257222101, 0.9996
    n_ = f / (2 - f); A = a / (1 + n_) * (1 + n_ ** 2 / 4 + n_ ** 4 / 64)
    b = [n_ / 2 - 2 * n_ ** 2 / 3 + 37 * n_ ** 3 / 96, n_ ** 2 / 48 + n_ ** 3 / 15, 17 * n_ ** 3 / 480]
    d = [2 * n_ - 2 * n_ ** 2 / 3 - 2 * n_ ** 3, 7 * n_ ** 2 / 3 - 8 * n_ ** 3 / 5, 56 * n_ ** 3 / 15]
    xi, eta = n / (k0 * A), (e - 500000) / (k0 * A)
    xi_ = xi - sum(b[j] * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j in range(3))
    eta_ = eta - sum(b[j] * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j in range(3))
    chi = math.asin(math.sin(xi_) / math.cosh(eta_))
    lat = chi + sum(d[j] * math.sin(2 * (j + 1) * chi) for j in range(3))
    lon = math.radians(9) + math.atan2(math.sinh(eta_), math.cos(xi_))
    return math.degrees(lat), math.degrees(lon)


def merc(lat: float, lon: float) -> tuple[float, float]:
    """WGS84 → Web Mercator (EPSG:3857) i meter. Ren funktion."""
    import math
    R = 6378137.0
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


ESRI_HOSTS = ["https://services.arcgisonline.com", "https://server.arcgisonline.com"]
ESRI_PATH = "/arcgis/rest/services/World_Imagery/MapServer"


async def _stitch_tiles(c, bb3857: list[float], size: int, hent=None, z: int = 19) -> bytes:
    """Hent kortfliser og sæt dem sammen til ét billede over bbox (Web Mercator). Uden `hent`: Esri (reserve).
    `hent(z, row, col)` giver (adresse, parametre). Er udsnittet for stort til zoomtrinnet, bruges et grovere."""
    import asyncio
    import io
    import math
    from PIL import Image
    hent = hent or (lambda z, row, col: (f"{ESRI_HOSTS[1]}{ESRI_PATH}/tile/{z}/{row}/{col}", None))
    world = 2 * math.pi * 6378137.0; x0, y0, x1, y1 = bb3857
    while True:
        tile_m = world / 2 ** z
        tx = lambda x: (x + world / 2) / tile_m  # noqa: E731, B023
        ty = lambda y: (world / 2 - y) / tile_m  # noqa: E731, B023
        c0, c1, r0, r1 = int(tx(x0)), int(tx(x1)), int(ty(y1)), int(ty(y0))
        if (c1 - c0 + 1) * (r1 - r0 + 1) <= 36:
            break
        z -= 1
    mosaic = Image.new("RGB", ((c1 - c0 + 1) * 256, (r1 - r0 + 1) * 256))

    async def en(col, row):
        url, params = hent(z, row, col)
        res = await c.get(url, params=params, headers={"User-Agent": UA})
        res.raise_for_status()
        mosaic.paste(Image.open(io.BytesIO(res.content)).convert("RGB"), ((col - c0) * 256, (row - r0) * 256))
    await asyncio.gather(*(en(col, row) for col in range(c0, c1 + 1) for row in range(r0, r1 + 1)))
    px = lambda v: round(v * 256)  # noqa: E731
    box = (px(tx(x0) - c0), px(ty(y1) - r0), px(tx(x1) - c0), px(ty(y0) - r0))
    out = io.BytesIO(); mosaic.crop(box).resize((size, size), Image.LANCZOS).save(out, "JPEG", quality=88)
    return out.getvalue()


ARKIV = "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery"
ARKIV_LISTE = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json"
ARKIV_TID = 9.0   # sekunder i alt; ellers beholdes det foto, vi har
_arkiv: dict[str, Any] = {"liste": [], "valg": {}}


def skarphed(im) -> float:
    """Hvor meget af billedets kontrast der ligger i de fineste detaljer. Et forstørret, uskarpt foto ligger tæt på 0. Ren funktion."""
    from PIL import ImageChops, ImageFilter, ImageStat
    g = im.convert("L")
    v = ImageStat.Stat(g).var[0]
    return 0.0 if v < 1 else ImageStat.Stat(ImageChops.difference(g, g.filter(ImageFilter.GaussianBlur(1.5)))).sum2[0] / (g.width * g.height) / v


async def arkiv_udgaver(c, col: int, row: int, z: int = 19) -> list[tuple[str, str]]:
    """De udgaver i Esris åbne arkiv, hvor fotoet på netop dette sted er forskelligt: [(nummer, dato)], nyeste først."""
    if not _arkiv["liste"]:
        r = await c.get(ARKIV_LISTE); r.raise_for_status()
        d = [(k, (re.search(r"\d{4}-\d{2}-\d{2}", str(v.get("itemTitle"))) or [""])[0]) for k, v in r.json().items()]
        _arkiv["liste"] = sorted((q for q in d if q[1]), key=lambda q: q[1], reverse=True)
    liste, ud, i = _arkiv["liste"], [], 0
    while i < len(liste) and len(ud) < 8:
        r = await c.get(f"{ARKIV}/MapServer/tilemap/{liste[i][0]}/{z}/{row}/{col}"); r.raise_for_status(); d = r.json()
        if not (d.get("data") or [0])[0]:
            break
        nr = str((d.get("select") or [liste[i][0]])[0])   # flisen stammer fra denne (ældre) udgave
        j = next((n for n, q in enumerate(liste) if q[0] == nr), i)
        if j < i:
            break
        ud.append(liste[j]); i = j + 1
    return ud


async def _arkiv_foto(c, bbm: list[float], size: int) -> tuple[bytes, str] | None:
    """Er en anden årgang i arkivet tydeligt skarpere her end den nyeste, så hent den: (jpeg, dato). Ellers None."""
    import asyncio
    import io
    import math
    from PIL import Image
    world = 2 * math.pi * 6378137.0; t = world / 2 ** 19
    col, row = int(((bbm[0] + bbm[2]) / 2 + world / 2) / t), int((world / 2 - (bbm[1] + bbm[3]) / 2) / t)
    flise = lambda nr: lambda z, r, k: (f"{ARKIV}/WMTS/1.0.0/default028mm/MapServer/tile/{nr}/{z}/{r}/{k}", None)  # noqa: E731
    if (col, row) not in _arkiv["valg"]:
        ud = await arkiv_udgaver(c, col, row)

        async def maal(q):
            try:
                r = await c.get(flise(q[0])(19, row, col)[0]); r.raise_for_status()
                return skarphed(Image.open(io.BytesIO(r.content)).convert("RGB"))
            except Exception:  # noqa: BLE001 – en udgave uden foto her tæller ikke
                return 0.0
        tal = await asyncio.gather(*(maal(q) for q in ud))
        b = max(range(len(ud)), key=tal.__getitem__) if ud else 0
        if len(_arkiv["valg"]) > 500:
            _arkiv["valg"].clear()
        _arkiv["valg"][(col, row)] = ud[b] if ud and b and tal[b] > 1.5 * max(tal[0], 1e-6) else None
    v = _arkiv["valg"][(col, row)]
    return (await _stitch_tiles(c, bbm, size, flise(v[0])), v[1]) if v else None


async def aerial(x: float, y: float, r: float = 40, size: int = 768, db=None) -> dict:
    """Luftfoto (ortofoto) over grunden. bbox er altid UTM32, så bygningsomrids kan lægges præcist ovenpå.
    Prøver Esri-eksport i UTM32, så i Web Mercator (begge værter), og til sidst sammensatte fliser."""
    import base64
    import httpx
    bb = aerial_bbox(x, y, r)
    # Samme kvadrat i Web Mercator: midtpunktet omregnes, og siden skaleres med 1/cos(breddegrad)
    import math
    lat, lon = utm32_to_wgs84(x, y); mx, my = merc(lat, lon); k = 1 / math.cos(math.radians(lat))
    bbm = [mx - r * k, my - r * k, mx + r * k, my + r * k]
    # Web Mercator først: Esris eksport i UTM32 svarer konsekvent med fejl 500 og kostede 3-4 sekunder pr. opslag
    tries = [(h, {"bbox": ",".join(f"{v:.2f}" for v in bbm), "bboxSR": "3857", "imageSR": "3857"}) for h in ESRI_HOSTS] + \
            [(h, {"bbox": ",".join(map(str, bb)), "bboxSR": "25832", "imageSR": "25832"}) for h in ESRI_HOSTS[:1]]
    errs = []
    grund = ""   # hvorfor statens skarpe foto ikke kom: mangler | afvist | fejl
    if db is not None:  # officielt forårs-ortofoto (10-12,5 cm, lodret) når Datafordeler-nøglen findes
        try:
            from app.services import geodk
            img = await geodk.ortho(db, bb, size, bbm)
            return {"skarp": True, "bbox": bb, "size": size, "m_pr_px": round(2 * r / size, 4), "data": "data:image/jpeg;base64," + base64.b64encode(img).decode(), "kilde": "Luftfoto: GeoDanmark forårs-ortofoto (Klimadatastyrelsen)"}
        except Exception as e:  # noqa: BLE001
            grund = getattr(e, "grund", "fejl"); errs.append(f"GeoDanmark: {geodk.skjul(e)[:60]}")
    async with httpx.AsyncClient(timeout=20, follow_redirects=True) as c:
        try:   # statens foto kom ikke: en ældre årgang i det åbne arkiv kan være skarpere end den nyeste
            fundet = await asyncio.wait_for(_arkiv_foto(c, bbm, size), ARKIV_TID)
            if fundet:
                return {"skarp": False, "grund": grund, "arkiv": fundet[1], "bbox": bb, "size": size, "m_pr_px": round(2 * r / size, 4),
                        "data": "data:image/jpeg;base64," + base64.b64encode(fundet[0]).decode(), "kilde": f"Luftfoto: Esri World Imagery, udgave {fundet[1]} (Maxar, Earthstar Geographics, SDFI)"}
        except Exception as e:  # noqa: BLE001
            errs.append(f"arkiv: {type(e).__name__}")
        for host, p in tries:
            try:
                res = await c.get(host + ESRI_PATH + "/export", params={**p, "size": f"{size},{size}", "format": "jpg", "f": "image"}, headers={"User-Agent": UA})
                res.raise_for_status()
                if not res.headers.get("content-type", "").startswith("image") or len(res.content) < 2000:
                    raise RuntimeError("intet billede")
                return {"skarp": False, "grund": grund, "bbox": bb, "size": size, "m_pr_px": round(2 * r / size, 4), "data": "data:image/jpeg;base64," + base64.b64encode(res.content).decode(),
                        "kilde": "Luftfoto: Esri World Imagery (Maxar, Earthstar Geographics, SDFI)"}
            except Exception as e:  # noqa: BLE001
                errs.append(f"{host.split('//')[1].split('.')[0]}/{p['bboxSR']}: {str(e)[:50]}")
        try:
            img = await _stitch_tiles(c, bbm, size)
            return {"skarp": False, "grund": grund, "bbox": bb, "size": size, "m_pr_px": round(2 * r / size, 4), "data": "data:image/jpeg;base64," + base64.b64encode(img).decode(),
                    "kilde": "Luftfoto: Esri World Imagery-fliser (Maxar, Earthstar Geographics, SDFI)"}
        except Exception as e:  # noqa: BLE001
            errs.append(f"fliser: {str(e)[:50]}")
    raise RuntimeError("Luftfotoet kunne ikke hentes lige nu – prøv igen om lidt (" + "; ".join(errs) + ")")


def parse_boligsiden_buildings(a: dict) -> list[dict]:
    """Bygningerne på adressen, hvis Boligsidens svar har dem med (feltnavnene er uofficielle – derfor flere muligheder).
    Bruges kun, når BBR ikke kunne hentes: så kendes husets areal og udhusenes areal alligevel. Ren funktion."""
    out = []
    for b in (a.get("buildings") or a.get("bbrBuildings") or []) if isinstance(a, dict) else []:
        if not isinstance(b, dict):
            continue
        navn = str(_first(b, "buildingName", "usageName", "usage", "name", "type") or "")
        areal, bolig = _num(_first(b, "totalArea", "buildingArea", "builtArea", "area")), _num(_first(b, "housingArea", "livingArea"))
        etager = _num(_first(b, "numberOfFloors", "floors"))
        low = navn.lower()
        kode = "910" if "garage" in low else "920" if "carport" in low else "940" if "drivhus" in low else "930" if re.search(r"udhus|skur|redskab", low) else \
            "585" if "anneks" in low else ("120" if (bolig or re.search(r"enfamilie|parcel|bolig|villa|stuehus|række", low)) else "")
        if not (areal or bolig):
            continue
        udhus = kode.startswith("9")
        out.append({"anvendelse_kode": kode, "anvendelse": navn or ANVENDELSE.get(kode, "Ukendt"), "opfoert": _num(_first(b, "yearBuilt", "buildYear")), "ombygget": _num(_first(b, "yearRenovated")),
                    # bebygget areal kendes kun sikkert for udhuse og huse i ét plan (ellers er tallet det samlede areal over flere etager)
                    "bebygget_m2": areal if (udhus or (etager or 0) == 1) else None, "samlet_m2": areal, "bolig_m2": None if udhus else bolig, "erhverv_m2": None,
                    "etager": etager, "ydervaeg": None, "tag": None, "varme": None, "braendsel": None, "punkt": None, "asbest": False, "kilde": "Boligsiden"})
    return sorted(out, key=lambda x: -((x["bolig_m2"] or 0) * 10 + (x["bebygget_m2"] or 0)))


async def boligsiden(client, adr: dict) -> dict:
    """Bedste forsøg: adressens egen side (handler, evt. annonce) og annoncer/handler i postnummeret."""
    out = {"adresse": None, "handler": [], "annoncer": [], "marked": {}}
    pn = (adr.get("postnr") or "").strip()
    street = (f"{adr.get('vej', '')} {adr.get('husnr', '')}".strip() if adr.get("vej") else re.sub(r",.*", "", adr.get("adresse") or "").strip())
    if street:
        body = await _get(client, f"{BOLIGSIDEN}/search/addresses", {"text": street, "zipCodes": pn, "per_page": "5"})
        rows = _first(body, "addresses", "results") or []
        if rows:
            a = rows[0]
            regs = sorted([r for r in (a.get("registrations") or []) if isinstance(r, dict)], key=lambda r: str(r.get("date") or ""), reverse=True)
            case = a.get("cases")[0] if isinstance(a.get("cases"), list) and a.get("cases") else None
            out["adresse"] = {"boligareal": _num(_first(a, "livingArea", "housingArea")), "grundareal": _num(_first(a, "lotArea", "plotArea")),
                              "vaerelser": _num(_first(a, "numberOfRooms", "rooms")), "byggeaar": _num(_first(a, "yearBuilt", "buildYear")),
                              "energimaerke": _first(a, "energyLabel") or None,
                              "bygninger": parse_boligsiden_buildings(a),
                              "handler": [{"dato": _date(r.get("date")), "pris": _num(r.get("amount")), "type": r.get("type")} for r in regs[:8]],
                              "til_salg": ({"pris": _num(_first(case, "priceCash", "price")), "url": _first(case, "caseUrl", "url")} if case else None)}
    if re.fullmatch(r"\d{4}", pn):
        lst, sal = await asyncio.gather(_get(client, f"{BOLIGSIDEN}/search/cases", {"zipCodes": pn, "addressTypes": "villa", "per_page": "50"}),
                                        _get(client, f"{BOLIGSIDEN}/search/addresses", {"zipCodes": pn, "addressTypes": "villa", "per_page": "100", "sortBy": "soldDate", "sortAscending": "false"}),
                                        return_exceptions=True)
        if not isinstance(lst, Exception):
            out["annoncer"] = parse_boligsiden_cases(lst)[:30]
        if not isinstance(sal, Exception):
            out["handler"] = parse_boligsiden_sales(sal)[:60]
            out["marked"] = market_stats(out["handler"])
    return out


PLAN_HINT = ("floor", "plan", "plantegning", "grundrids", "etageplan")


def harvest_images(obj: Any, path: str = "", out: list | None = None) -> list[dict]:
    """Find alle billed-URL'er i et JSON-svar fra en boligannonce. Ren funktion.
    Billeder under en nøgle med 'floor'/'plan' (plantegning) markeres som plan=True."""
    out = [] if out is None else out
    if isinstance(obj, dict):
        for k, v in obj.items():
            harvest_images(v, f"{path}.{k}", out)
    elif isinstance(obj, list):
        for v in obj:
            harvest_images(v, path, out)
    elif isinstance(obj, str) and obj.startswith("http") and re.search(r"\.(jpe?g|png|webp|gif)(\?|$)|/images?/", obj, re.I):
        low = path.lower()
        out.append({"url": obj, "plan": any(h in low for h in PLAN_HINT) or any(h in obj.lower() for h in ("floorplan", "plantegning")), "sti": path[-60:]})
    return out


def pick_plan_images(imgs: list[dict], max_other: int = 24) -> dict:
    """Plantegninger først (markeret i annoncen), ellers de andre billeder til AI-genkendelse. Største version, ingen dubletter. Ren funktion."""
    def base(u: str) -> str:
        return re.sub(r"/\d{2,4}x\d{2,4}/", "/", u.split("?")[0])
    def size(u: str) -> int:
        m = re.search(r"/(\d{2,4})x(\d{2,4})/", u); return int(m.group(1)) * int(m.group(2)) if m else 0
    best: dict[str, dict] = {}
    for im in imgs:
        b = base(im["url"])
        cur = best.get(b)
        if not cur or size(im["url"]) > size(cur["url"]) or (im["plan"] and not cur["plan"]):
            best[b] = {**im, "plan": im["plan"] or (cur or {}).get("plan", False)}
    vals = list(best.values())
    plans = [v["url"] for v in vals if v["plan"]]
    other = [v["url"] for v in vals if not v["plan"]][:max_other]
    return {"plantegninger": plans[:8], "andre": other}


FACT_KEYS = {"boligareal": ("livingarea", "housingarea", "boligareal"), "grundareal": ("lotarea", "plotarea", "grundareal"), "kaelder": ("basementarea", "kaelderareal"),
             "vaerelser": ("numberofrooms", "rooms"), "etager": ("numberoffloors", "floors"), "bad": ("numberofbathrooms", "bathrooms"), "toiletter": ("numberoftoilets", "toilets"),
             "byggeaar": ("yearbuilt", "buildyear"), "ombygget": ("yearrebuilt", "rebuildyear"), "bebygget": ("builtarea", "bebyggetareal"), "garage": ("garagearea", "carportarea")}


def harvest_facts(obj: Any, out: dict | None = None) -> dict:
    """Salgsopstillingens tal (boligareal, værelser, etager …) fra et annonce-svar – første fund vinder. Ren funktion."""
    out = {} if out is None else out
    if isinstance(obj, dict):
        for k, v in obj.items():
            lk = re.sub(r"[^a-z]", "", str(k).lower())
            for name, keys in FACT_KEYS.items():
                if name not in out and lk in keys:
                    n = _num(v)
                    if n is not None and n > 0:
                        out[name] = n
            if isinstance(v, (dict, list)):
                harvest_facts(v, out)
    elif isinstance(obj, list):
        for v in obj:
            harvest_facts(v, out)
    return out


def harvest_docs(obj: Any, out: list | None = None) -> list[str]:
    """PDF'er i annoncen (salgsopstilling, tilstandsrapport, energimærke). Ren funktion."""
    out = [] if out is None else out
    if isinstance(obj, dict):
        for v in obj.values():
            harvest_docs(v, out)
    elif isinstance(obj, list):
        for v in obj:
            harvest_docs(v, out)
    elif isinstance(obj, str) and obj.startswith("http") and re.search(r"\.pdf(\?|$)|salgsopstilling|tilstandsrapport", obj, re.I) and obj not in out:
        out.append(obj)
    return out


async def listing_plans(adresse: str) -> dict:
    """Plantegninger fra salgsannoncer (nuværende og tidligere) på Boligsiden for adressen."""
    import httpx
    from app.services import property as P
    g = await P.geocode(adresse)
    street = f"{g.get('vej', '')} {g.get('husnr', '')}".strip() if g.get("vej") else re.sub(r",.*", "", g.get("adresse") or adresse).strip()
    imgs: list[dict] = []
    kilder: list[str] = []
    fakta: dict = {}
    docs: list[str] = []
    async with httpx.AsyncClient(timeout=15, follow_redirects=True) as c:
        body = await _get(c, f"{BOLIGSIDEN}/search/addresses", {"text": street, "zipCodes": g.get("postnr") or "", "per_page": "3"})
        rows = _first(body, "addresses", "results") or []
        if not rows:
            return {"adresse": g.get("adresse"), "plantegninger": [], "andre": [], "kilder": [], "fakta": {}, "dokumenter": [], "note": "Ingen salgsannoncer fundet for adressen"}
        a = rows[0]
        harvest_images(a, "address", imgs)
        case_ids = []
        for cs in (a.get("cases") or []):
            if isinstance(cs, dict):
                cid = cs.get("caseID") or cs.get("id")
                if cid:
                    case_ids.append(cid)
        for cid in case_ids[:4]:
            try:
                det = await _get(c, f"{BOLIGSIDEN}/cases/{cid}")
                harvest_images(det, "case", imgs); harvest_facts(det, fakta); harvest_docs(det, docs); kilder.append(f"https://www.boligsiden.dk/viderestilling/{cid}")
            except Exception:  # noqa: BLE001
                continue
        if a.get("boligsidenUrl") or a.get("slug"):
            kilder.append(a.get("boligsidenUrl") or f"https://www.boligsiden.dk/adresse/{a.get('slug')}")
        harvest_facts(a, fakta); harvest_docs(a, docs)
    res = pick_plan_images(imgs)
    return {"adresse": g.get("adresse"), **res, "kilder": kilder, "fakta": fakta, "dokumenter": docs[:8],
            "note": None if res["plantegninger"] else ("Annoncen har ingen markeret plantegning – billederne gennemgås af AI'en" if res["andre"] else "Ingen billeder i annoncerne")}


async def _geodk_buildings(db, x: float, y: float) -> list[dict]:
    from app.services import geodk
    return await geodk.buildings(db, x, y)


def merge_sources(gdk: list[dict], osm: list[dict]) -> list[dict]:
    """GeoDanmark-omrids med husnummer/type lånt fra det OSM-omrids, hvis midtpunkt ligger i bygningen. Ren funktion."""
    out = []
    for b in gdk:
        hit = next((o for o in osm if point_in_poly(*centroid(o["ring"]), b["ring"])), None)
        nb = dict(b)
        if hit:
            nb["husnr"], nb["vej"] = hit.get("husnr"), hit.get("vej")
            if hit.get("osm_type") and hit["osm_type"] != "yes" and b.get("osm_type") == "yes":
                nb["osm_type"] = hit["osm_type"]
            nb["etager"], nb["tagform"] = hit.get("etager"), hit.get("tagform")
        out.append(nb)
    return out


async def dossier(db, adresse: str) -> dict:
    import httpx
    from app.services import property as P
    g = await P.geocode(adresse)
    x, y = P.wgs84_to_utm32(g["lat"], g["lon"])
    fejl: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=15, follow_redirects=True) as c:
        tasks = {"plan": P.plan_at(g["lat"], g["lon"]), "geo": geo_at(c, g["lat"], g["lon"], x, y), "mat": matrikel_bbr(db, x, y), "salg": boligsiden(c, g),
                 "byg": footprints(c, g["lat"], g["lon"]), "gdk": _geodk_buildings(db, x, y), "arkiv": archive_links(g.get("kommune") or "")}
        res = dict(zip(tasks, await asyncio.gather(*tasks.values(), return_exceptions=True)))
    for k, v in res.items():
        if isinstance(v, Exception):
            fejl[k] = (str(v) or type(v).__name__)[:300]
    plan = None if isinstance(res["plan"], Exception) else res["plan"]
    mb = {"matrikel": None, "bygninger": []} if isinstance(res["mat"], Exception) else res["mat"]
    salg = {} if isinstance(res["salg"], Exception) else res["salg"]
    mat, byg = mb["matrikel"], mb["bygninger"]
    if not byg:   # uden BBR (ingen nøgle eller fejl): brug bygningerne fra Boligsiden, hvis de er med – så kendes husets og udhusenes areal
        byg = list((salg.get("adresse") or {}).get("bygninger") or [])
    # Officielle GeoDanmark-omrids vinder over OpenStreetMap; husnumre fra OSM bruges stadig til at pege det rigtige hus ud
    osm_b = [] if isinstance(res["byg"], Exception) else res["byg"]
    gdk_b = [] if isinstance(res["gdk"], Exception) else res["gdk"]
    blds = merge_sources(gdk_b, osm_b) if gdk_b else osm_b
    fp = classify_footprints(blds, x, y, (mat or {}).get("omrids"), byg, adresse)
    grund = (mat or {}).get("grundareal") or ((salg.get("adresse") or {}).get("grundareal"))
    # Etageareal til bebyggelsesprocenten: beboelse og erhverv (garager, carporte og udhuse under 50 m² tæller ikke med)
    eksist = sum((b.get("samlet_m2") or b.get("bolig_m2") or b.get("bebygget_m2") or 0) for b in byg if not str(b.get("anvendelse_kode") or "").startswith("9")) \
        or ((salg.get("adresse") or {}).get("boligareal"))
    d = {
        "adresse": {**g, "x": x, "y": y}, "plan": plan, "byggeret": P.build_right(plan or {}, grund, eksist),
        "matrikel": mat, "bygninger": byg, "fodaftryk": fp, "arkiv": [] if isinstance(res["arkiv"], Exception) else res["arkiv"], "geo": None if isinstance(res["geo"], Exception) else res["geo"], "salg": salg,
        "dokumenter": documents(g, mat, plan, g.get("kommune") or ""), "fejl": fejl,
        "kilder": ["OpenStreetMap (adresse)", "Plandata.dk", "Datafordeleren: Matriklen og BBR", "GEUS jordartskort", "Miljøstyrelsens støjkort", "Miljøportalen (jordforurening)", "Boligsiden (uofficiel)", "OpenStreetMap/GeoDanmark (bygningsomrids)"],
        "hentet": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    d["fodaftryk_kilde"] = "GeoDanmark" if gdk_b else ("OpenStreetMap" if osm_b else None)
    try:
        from app.services import geodk
        d["noegle"] = bool(await geodk.api_key(db)) if db is not None else False
    except Exception:  # noqa: BLE001
        d["noegle"] = False
    d["vurdering"] = summarize(d)
    return d
