"""Søg firmaer direkte i CVR (Erhvervsstyrelsens system-til-system-adgang, distribution.virk.dk).

Kræver et login, ejeren selv søger om hos Erhvervsstyrelsen: cvr_username + cvr_password under Konto → Nøgler.
Feltnavnene følger Erhvervsstyrelsens datakatalog (Vrvirksomhed.virksomhedMetadata). Reklamebeskyttede firmaer hentes aldrig.
Rene funktioner er testbare uden netværk. Der søges på branchens TEKST, ikke koder, fordi koderne skifter."""
from __future__ import annotations

import re
from datetime import date, timedelta

URL = "http://distribution.virk.dk/cvr-permanent/virksomhed/_search"      # styrelsens adresse; den tilbydes kun over http
MAX = 300
M = "Vrvirksomhed.virksomhedMetadata."

# Hverdagsord → sådan begynder ordene i CVR's branchetekster
ORD = [
    (r"kontor", ["revision", "bogføring", "juridisk", "advokat", "arkitekt", "rådgivende ingeniør", "ejendomsmægler", "forsikring", "computerprogrammering", "virksomhedsrådgivning"]),
    (r"klinik", ["tandlæge", "fysioterap", "praktiserende læge", "speciallæge", "kiropraktor", "sundhedsvæsen", "dyrlæge"]),
    (r"revisor|bogholder", ["revision", "bogføring"]), (r"advokat|jurist", ["juridisk", "advokat"]), (r"tandlæge", ["tandlæge"]), (r"dyrlæge|dyreklinik", ["dyrlæge"]),
    (r"læge", ["praktiserende læge", "speciallæge", "almen lægepraksis"]), (r"fysio", ["fysioterap"]), (r"frisør", ["frisør"]), (r"skønhed|kosmetolog", ["skønhed"]),
    (r"restaurant|spisested", ["restaurant"]), (r"caf[eé]", ["cafe", "café"]), (r"hotel", ["hotel"]), (r"bager", ["bager", "brød"]), (r"slagter", ["slagter"]),
    (r"supermarked|dagligvare", ["supermarked", "købmænd", "discount"]), (r"værksted|mekaniker", ["autoreparation", "bilreparation", "reparation og vedligeholdelse af motorkøretøjer", "autoværksted"]),
    (r"bilforhandler", ["engroshandel med personbiler", "detailhandel med personbiler", "bilforhandler"]), (r"vvs|blikkenslager", ["vvs"]), (r"elektriker", ["elinstallation", "el-installation"]),
    (r"tømrer|snedker", ["tømrer", "bygningssnedker"]), (r"murer", ["murer"]), (r"maler", ["maler"]), (r"tagdækker", ["tagdækning"]), (r"glarmester", ["glarmester"]),
    (r"gartner", ["anlægsgartner", "landskabspleje"]), (r"entreprenør|byggefirma", ["opførelse af bygninger", "anlægsarbejde", "entreprenør"]),
    (r"ejendomsmægler|mægler", ["ejendomsmægler"]), (r"boligforening|boligselskab|ejendomsselskab|udlejer", ["udlejning af", "administration af fast ejendom", "boligselskab", "almene boligselskaber"]),
    (r"fitness|træning", ["fitness"]), (r"børnehave|vuggestue|daginstitution", ["børnehave", "vuggestue", "integrerede institutioner"]), (r"skole", ["folkeskole", "grundskole", "skole"]),
    (r"plejehjem", ["plejehjem"]), (r"it-?firma|software", ["computerprogrammering", "konsulentbistand vedrørende informationsteknologi"]), (r"webbureau|reklamebureau", ["reklamebureau"]),
    (r"butik|detail", ["detailhandel"]), (r"lager|engros", ["engroshandel", "oplagring"]), (r"produktion|fabrik|industri", ["fremstilling"]), (r"vognmand|transport", ["vejgodstransport", "flytteforretning"]),
]


def words(branche: str) -> list[str]:
    """"tandlæger, revisorer og kontorer" → begyndelsen af ordene i CVR's branchetekster. Ren funktion."""
    out: list[str] = []
    for b in re.split(r",|/|\s+og\s+|\s+eller\s+", str(branche or "").lower()):
        b = b.strip()
        if len(b) < 3 or re.fullmatch(r"alle?( slags)?( firmaer| virksomheder)?|firmaer|virksomheder", b):
            continue
        hit = next((w for rx, w in ORD if re.search(rx, b)), None)
        for w in hit or [re.sub(r"(erne|ere|er|e)$", "", b) if len(b) > 6 else b]:
            if w not in out:
                out.append(w)
    return out[:20]


def build_query(branche: str, postnumre: list[tuple[int, int]], *, nye_dage: int = 0, size: int = 100, today: date | None = None) -> dict:
    """Forespørgslen til CVR. Ren funktion. Kaster ValueError, hvis den ville hente hele registret."""
    w = words(branche)
    if not w and not nye_dage:
        raise ValueError("Skriv, hvilken slags firmaer du leder efter")
    if not postnumre:
        raise ValueError("Jeg kender ikke området")
    must: list[dict] = [
        {"bool": {"should": [{"range": {M + "nyesteBeliggenhedsadresse.postnummer": {"gte": int(a), "lte": int(b)}}} for a, b in postnumre[:200]], "minimum_should_match": 1}},
        {"terms": {M + "sammensatStatus": ["NORMAL", "AKTIV", "Normal", "Aktiv", "normal", "aktiv"]}},
    ]
    if w:
        must.append({"bool": {"should": [{"match_phrase_prefix": {M + "nyesteHovedbranche.branchetekst": x}} for x in w], "minimum_should_match": 1}})
    if nye_dage:
        fra = (today or date.today()) - timedelta(days=min(730, max(1, int(nye_dage))))
        must.append({"range": {M + "stiftelsesDato": {"gte": fra.isoformat()}}})
    q: dict = {"query": {"bool": {"must": must, "must_not": [{"term": {"Vrvirksomhed.reklamebeskyttet": True}}]}}, "size": max(1, min(MAX, int(size))),
               "_source": ["Vrvirksomhed.cvrNummer", "Vrvirksomhed.reklamebeskyttet", "Vrvirksomhed.virksomhedMetadata", "Vrvirksomhed.telefonNummer",
                           "Vrvirksomhed.elektroniskPost", "Vrvirksomhed.hjemmeside"]}
    if nye_dage:
        q["sort"] = [{M + "stiftelsesDato": {"order": "desc"}}]
    return q


def _now(rows) -> str:
    """Den gældende værdi af en liste med perioder (hemmelige oplysninger springes over)."""
    for r in rows or []:
        if isinstance(r, dict) and not (r.get("periode") or {}).get("gyldigTil") and not r.get("hemmelig") and r.get("kontaktoplysning"):
            return str(r["kontaktoplysning"]).strip()
    return ""


def employees(code: str) -> tuple[int, int] | None:
    """"ANTAL_10_19" → (10, 19); "ANTAL_1000_999999" → (1000, 999999). Ren funktion."""
    n = [int(x) for x in re.findall(r"\d+", str(code or ""))]
    return (n[0], n[1] if len(n) > 1 else n[0]) if n else None


def parse_company(hit: dict) -> dict | None:
    """Ét CVR-svar → samme form som appens leads. None = reklamebeskyttet eller ubrugeligt. Ren funktion."""
    v = ((hit or {}).get("_source") or {}).get("Vrvirksomhed") or {}
    m = v.get("virksomhedMetadata") or {}
    navn, cvr = str((m.get("nyesteNavn") or {}).get("navn") or "").strip(), v.get("cvrNummer")
    if not navn or not cvr or str(v.get("reklamebeskyttet")).lower() != "false":        # mangler svaret, regnes firmaet for beskyttet
        return None
    a = m.get("nyesteBeliggenhedsadresse") or {}
    hus = f"{a.get('husnummerFra') or ''}{a.get('bogstavFra') or ''}"
    adresse = ", ".join(x for x in (" ".join(str(y) for y in (a.get("vejnavn"), hus) if y), " ".join(str(y) for y in (a.get("postnummer"), a.get("postdistrikt") or a.get("bynavn")) if y)) if x)
    info = [str(x).strip() for x in m.get("nyesteKontaktoplysninger") or []]
    tlf = _now(v.get("telefonNummer")) or next((x for x in info if re.fullmatch(r"(\+45)?\s*\d[\d ]{7,10}", x)), "")
    mail = _now(v.get("elektroniskPost")) or next((x for x in info if re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}", x)), "")
    web = _now(v.get("hjemmeside")) or next((x for x in info if "@" not in x and re.match(r"^(https?://|www\.)|^[a-z0-9.-]+\.(dk|com|net|eu|org)(/|$)", x, re.I)), "")
    emp = None
    for k in ("nyesteErstMaanedsbeskaeftigelse", "nyesteMaanedsbeskaeftigelse", "nyesteKvartalsbeskaeftigelse", "nyesteAarsbeskaeftigelse"):
        emp = emp or employees((m.get(k) or {}).get("intervalKodeAntalAnsatte"))
    return {"navn": navn[:120], "cvr": int(cvr), "adresse": adresse, "branche": str((m.get("nyesteHovedbranche") or {}).get("branchetekst") or ""), "telefon": tlf, "email": mail.lower(),
            "web": web if not web or re.match(r"^https?://", web, re.I) else "https://" + web, "startdato": str(m.get("stiftelsesDato") or "")[:10], "ansatte_min": emp[0] if emp else None,
            "ansatte": f"{emp[0]}-{emp[1]}" if emp and emp[1] != emp[0] else str(emp[0]) if emp else "", "reklamebeskyttet": False,
            "url": f"https://datacvr.virk.dk/enhed/virksomhed/{cvr}"}


async def search(user: str, password: str, branche: str, postnumre: list[tuple[int, int]], *, antal: int = 50, min_ansatte: int = 0, max_ansatte: int = 0, nye_dage: int = 0) -> list[dict]:
    import httpx
    filt = bool(min_ansatte or max_ansatte)
    q = build_query(branche, postnumre, nye_dage=nye_dage, size=MAX if filt else antal * 2)
    async with httpx.AsyncClient(timeout=40) as c:
        r = await c.post(URL, json=q, auth=(user, password))
    if r.status_code in (401, 403):
        raise PermissionError("CVR siger nej til loginnet. Tjek brugernavn og kode under Konto → Nøgler")
    if r.status_code >= 300:
        raise RuntimeError(f"CVR svarede {r.status_code}")
    out = [x for x in (parse_company(h) for h in ((r.json().get("hits") or {}).get("hits") or [])) if x]
    if filt:
        out = [x for x in out if x["ansatte_min"] is not None and x["ansatte_min"] >= min_ansatte and (not max_ansatte or x["ansatte_min"] <= max_ansatte)]
    return out[:antal]
