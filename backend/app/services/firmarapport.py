"""Firmarapport: et firmas offentliggjorte årsrapporter fra Erhvervsstyrelsen (de åbne regnskabsdata).

Kilden er "offentliggørelser" i distribution.virk.dk (åben, uden login) → XBRL-filen for hvert regnskab
(regnskaber.virk.dk). Herfra læses nøgletal i den danske taksonomi (fsa:…): omsætning, bruttofortjeneste,
resultat, egenkapital, aktiver og ansatte. Rene funktioner (build_query, parse_xbrl, analyse) testes uden netværk.
"""
from __future__ import annotations

import re
import time
import xml.etree.ElementTree as ET

SEARCH = "http://distribution.virk.dk/offentliggoerelser/_search"     # styrelsens adresse; tilbydes kun over http
UA = {"User-Agent": "JARVIS firmatjek (personlig assistent)"}
_cache: dict[str, tuple[float, dict]] = {}
TTL = 6 * 3600

# Nøgletal → mulige elementnavne i taksonomien (første fundne vinder)
FIELDS = {
    "omsaetning": ["Revenue", "RevenueFromContractsWithCustomers", "NetRevenue"],
    "bruttofortjeneste": ["GrossProfitLoss", "GrossResult", "GrossProfit"],
    "resultat": ["ProfitLoss", "ProfitLossFromOrdinaryActivitiesAfterTax"],
    "resultat_foer_skat": ["ProfitLossFromOrdinaryActivitiesBeforeTax", "ProfitLossBeforeTax"],
    "egenkapital": ["Equity"],
    "aktiver": ["Assets", "LiabilitiesAndEquity"],
    "likvider": ["CashAndCashEquivalents"],
    "ansatte": ["AverageNumberOfEmployees", "NumberOfEmployees"],
    "personaleomk": ["EmployeeBenefitsExpense"],
}


def build_query(cvr: str, size: int = 10) -> dict:
    """Forespørgslen efter et firmas regnskaber, nyeste først. Ren funktion."""
    n = re.sub(r"\D", "", str(cvr))
    if len(n) != 8:
        raise ValueError("CVR-nummeret skal have 8 cifre")
    return {"query": {"bool": {"must": [{"term": {"cvrNummer": int(n)}}, {"term": {"offentliggoerelsestype": "regnskab"}}]}},
            "sort": [{"offentliggoerelsesTidspunkt": {"order": "desc"}}], "size": size}


def hits_to_reports(j: dict) -> list[dict]:
    """Søgeresultat → [{start, slut, offentliggjort, xbrl, pdf}] (én pr. periode, nyeste først). Ren funktion."""
    out, seen = [], set()
    for h in (j or {}).get("hits", {}).get("hits", []):
        s = h.get("_source") or {}
        per = (s.get("regnskab") or {}).get("regnskabsperiode") or {}
        slut = str(per.get("slutDato") or "")[:10]
        if not slut or slut in seen:
            continue
        docs = s.get("dokumenter") or []
        xbrl = next((d.get("dokumentUrl") for d in docs if "xml" in str(d.get("dokumentMimeType", "")).lower() and d.get("dokumentType") in (None, "AARSRAPPORT")), None) \
            or next((d.get("dokumentUrl") for d in docs if "xml" in str(d.get("dokumentMimeType", "")).lower()), None)
        pdf = next((d.get("dokumentUrl") for d in docs if "pdf" in str(d.get("dokumentMimeType", "")).lower()), None)
        if not xbrl and not pdf:
            continue
        seen.add(slut)
        out.append({"start": str(per.get("startDato") or "")[:10], "slut": slut, "offentliggjort": str(s.get("offentliggoerelsesTidspunkt") or "")[:10], "xbrl": xbrl, "pdf": pdf})
    return out


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag.split(":")[-1]


def parse_xbrl(xml: str | bytes, slut: str) -> dict:
    """Nøgletal for perioden, der slutter på `slut` (ÅÅÅÅ-MM-DD), fra en XBRL-årsrapport. Kun tal uden dimensioner. Ren funktion."""
    raw = xml.encode() if isinstance(xml, str) else bytes(xml)
    if b"<!DOCTYPE" in raw[:4096].upper() or b"<!ENTITY" in raw.upper():      # ingen DTD/entiteter (beskytter mod "billion laughs")
        raise ValueError("XBRL-filen har en DTD – læses ikke")
    root = ET.fromstring(raw)
    ctx: dict[str, bool] = {}          # kontekst-id → passer til perioden og har ingen dimensioner
    for c in root.iter():
        if _local(c.tag) != "context":
            continue
        cid = c.get("id") or ""
        end = ""
        dims = False
        for e in c.iter():
            n = _local(e.tag)
            if n in ("endDate", "instant"):
                end = (e.text or "").strip()[:10]
            if n in ("segment", "scenario"):
                dims = True
        ctx[cid] = (end == slut) and not dims
    wanted = {name: key for key, names in FIELDS.items() for name in names}
    found: dict[str, tuple[int, float]] = {}
    for e in root.iter():
        key = wanted.get(_local(e.tag))
        if not key or not ctx.get(e.get("contextRef") or ""):
            continue
        try:
            v = float(str(e.text or "").strip().replace(",", "."))
        except ValueError:
            continue
        rank = FIELDS[key].index(_local(e.tag))
        if key not in found or rank < found[key][0]:
            found[key] = (rank, v)
    out = {k: v for k, (_, v) in found.items()}
    if "ansatte" in out:
        out["ansatte"] = round(out["ansatte"], 1)
    return out


def analyse(years: list[dict], today: str | None = None) -> dict:
    """Nøgletal og faresignaler ud fra årene (nyeste først). Ren funktion."""
    today = today or time.strftime("%Y-%m-%d")
    y = [x for x in years if any(k in x for k in ("resultat", "egenkapital", "bruttofortjeneste", "omsaetning"))]
    flags, plus = [], []
    if not y:
        return {"flag": ["Ingen offentliggjorte regnskabstal fundet"] if not years else ["Regnskaberne kunne ikke læses"], "plus": [], "solvens": None, "vaekst": None}
    nu = y[0]
    solvens = round(nu["egenkapital"] / nu["aktiver"] * 100, 1) if nu.get("egenkapital") is not None and nu.get("aktiver") else None
    top = "omsaetning" if nu.get("omsaetning") else "bruttofortjeneste"
    vaekst = None
    if len(y) > 1 and y[1].get(top):
        vaekst = round((nu.get(top, 0) - y[1][top]) / abs(y[1][top]) * 100, 1)
    if nu.get("egenkapital") is not None and nu["egenkapital"] < 0:
        flags.append("Negativ egenkapital – firmaet skylder mere, end det ejer")
    if len(y) >= 2 and all((x.get("resultat") or 0) < 0 for x in y[:2]):
        flags.append("Underskud to år i træk")
    elif nu.get("resultat") is not None and nu["resultat"] < 0:
        flags.append("Underskud i seneste regnskab")
    if len(y) >= 2 and nu.get("egenkapital") is not None and y[1].get("egenkapital") and nu["egenkapital"] < y[1]["egenkapital"] * 0.7:
        flags.append("Egenkapitalen er faldet mere end 30 % på et år")
    if solvens is not None and 0 <= solvens < 10:
        flags.append(f"Lav soliditet ({solvens:g} %)")
    if vaekst is not None and vaekst <= -25:
        flags.append(f"{'Omsætningen' if top == 'omsaetning' else 'Bruttofortjenesten'} faldt {abs(vaekst):g} %")
    last = years[0].get("slut") or ""
    if last and _months(last, today) > 20:
        flags.append(f"Seneste regnskab er fra {last[:4]} – nyere mangler")
    if nu.get("resultat") is not None and nu["resultat"] > 0 and len(y) >= 3 and all((x.get("resultat") or 0) > 0 for x in y[:3]):
        plus.append("Overskud de seneste tre år")
    elif nu.get("resultat") is not None and nu["resultat"] > 0:
        plus.append("Overskud i seneste regnskab")
    if solvens is not None and solvens >= 30:
        plus.append(f"Solid økonomi (soliditet {solvens:g} %)")
    if vaekst is not None and vaekst >= 10:
        plus.append(f"Vækst på {vaekst:g} % på et år")
    return {"flag": flags, "plus": plus, "solvens": solvens, "vaekst": vaekst, "noegle": top}


def _months(a: str, b: str) -> int:
    try:
        return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7])
    except ValueError:
        return 0


async def regnskaber(cvr: str, max_years: int = 5) -> dict:
    """Hent og læs et firmas seneste årsrapporter. {cvr, aar:[…], analyse, kilde}."""
    import httpx
    q = build_query(cvr)
    key = re.sub(r"\D", "", cvr)
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    async with httpx.AsyncClient(timeout=20, headers=UA, follow_redirects=True) as c:
        r = await c.post(SEARCH, json=q)
        r.raise_for_status()
        reps = hits_to_reports(r.json())[:max_years]
        years = []
        for rep in reps:
            row = {"start": rep["start"], "slut": rep["slut"], "aar": rep["slut"][:4], "offentliggjort": rep["offentliggjort"], "pdf": rep.get("pdf")}
            if rep.get("xbrl"):
                try:
                    x = await c.get(rep["xbrl"])
                    if x.status_code < 300 and len(x.content) < 15_000_000:
                        row.update(parse_xbrl(x.content, rep["slut"]))
                except Exception:  # noqa: BLE001 – ét regnskab, der ikke kan læses, stopper ikke resten
                    pass
            years.append(row)
    out = {"cvr": key, "aar": years, "analyse": analyse(years), "kilde": "Erhvervsstyrelsen – offentliggjorte årsrapporter (distribution.virk.dk)"}
    _cache[key] = (time.time(), out)
    return out
