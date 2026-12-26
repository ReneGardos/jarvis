"""Manufacturer Research Agent og Technical Documentation Agent: hvad skal der søges efter, og hvad er kilderne værd? Rene funktioner.

Søgning og hentning sker gennem app.intel, som overholder blokeringer, robot-spærringer og betalingsmure (de omgås aldrig).
"""
from __future__ import annotations

import re

from app.engineering.identify import code
from app.intel.sources import domain

DOC_TYPES = [
    ("service", "Servicemanual", r"service ?manual|servicemanual|workshop manual|repair manual|reparationsmanual|værkstedshåndbog"),
    ("parts", "Reservedele og sprængskitse", r"exploded|sprængskitse|spare ?parts|parts (list|diagram|catalog)|reservedel|stykliste"),
    ("wiring", "Diagram", r"wiring|schematic|ledningsdiagram|el-?diagram|circuit diagram|hydraulic diagram|pneumatic diagram|hydraulikdiagram"),
    ("bulletin", "Servicemeddelelse", r"service bulletin|technical bulletin|recall|tilbagekald"),
    ("cad", "CAD-fil", r"\.(step|stp|stl|igs|iges|dxf|dwg|ifc|fcstd|3mf)\b|cad (model|download|file)|3d.?model"),
    ("troubleshooting", "Fejlfinding", r"troubleshoot|fejlfinding|error codes?|fejlkode|fault codes?"),
    ("installation", "Installationsvejledning", r"installation|montage|monterings|mounting instruction"),
    ("datasheet", "Datablad", r"data ?sheet|datablad|specification|specifikation|technical data|tekniske data"),
    ("manual", "Brugsanvisning", r"manual|brugsanvisning|vejledning|instructions?|betjening|user guide|handbook"),
    ("discussion", "Diskussion", r"forum|reddit|stackexchange|community|thread"),
    ("video", "Video", r"youtube|vimeo"),
]
_DOC = [(k, label, re.compile(rx, re.I)) for k, label, rx in DOC_TYPES]
DOC_LABEL = {k: label for k, label, _ in DOC_TYPES} | {"page": "Webside"}
_VERSION = re.compile(r"\b(?:rev(?:ision)?\.?|version|ver\.|edition|udgave|issue)\s*[:#]?\s*([A-Z]?\d{1,4}(?:[./-]\d{1,4}){0,2}|[A-Z])\b", re.I)
_SECOND = {"co", "com", "org", "net", "gov", "ac"}
_BRAND_SUFFIX = {"home", "professional", "group", "global", "industrial", "tools", "automotive", "service", "support", "hometools"}
# Værter, der viser fabrikantens dokumenter, men som ikke er fabrikanten
HOSTS = ("manualslib.com", "manualzz.com", "manua.ls", "scribd.com", "archive.org", "ifixit.com")


def registrable(host: str) -> str:
    """'media3.bosch-home.co.uk' → 'bosch-home'. Navnet, nogen har købt – underdomæner kan enhver kalde, hvad de vil."""
    p = host.lower().split(".")
    if len(p) < 2:
        return ""
    return p[-3] if len(p) >= 3 and p[-2] in _SECOND and len(p[-1]) == 2 else p[-2]


def is_manufacturer(url: str, maker: str) -> bool:
    """Er adressen fabrikantens egen? Kun når det købte domænenavn ER mærket (evt. med et kendt tillæg). 'bosch-reservedele-billigt.dk' er ikke Bosch."""
    name, mk = registrable(domain(url)), re.sub(r"[^a-z0-9]", "", maker.lower())
    if len(mk) < 2 or not name:
        return False
    head, _, tail = name.partition("-")
    return name.replace("-", "") == mk or (head == mk and tail in _BRAND_SUFFIX)


def doc_type(s: dict) -> str:
    hay = f"{s.get('title', '')} {s.get('url', '')} {s.get('snippet', '')[:300]}"
    return next((k for k, _, rx in _DOC if rx.search(hay)), "page")


def doc_version(s: dict) -> str:
    m = _VERSION.search(f"{s.get('title', '')} {(s.get('content') or s.get('snippet') or '')[:3000]}")
    return m.group(0)[:40] if m else ""


def label(sources: list[dict], ident: dict) -> list[dict]:
    """Mærker hver kilde: hvem står bag, hvilken slags dokument, hvilken udgave, og handler den om netop denne model?"""
    m = code(ident.get("model", ""))
    for s in sources:
        if s.get("origin") == "user":
            continue
        s["site"] = domain(s.get("url", ""))
        s["origin"] = "manufacturer" if is_manufacturer(s.get("url", ""), ident.get("manufacturer", "")) else "independent"
        s["hosted"] = any(s["site"] == h or s["site"].endswith("." + h) for h in HOSTS)
        s["doc_type"] = doc_type(s)
        s["doc_version"] = doc_version(s)
        s["exact_model"] = bool(len(m) >= 3 and m in code(f"{s.get('title', '')} {s.get('url', '')} {s.get('snippet', '')} {(s.get('content') or '')[:8000]}"))
    return sources


_VALUE = {"service": 5, "parts": 4, "wiring": 4, "troubleshooting": 4, "bulletin": 4, "datasheet": 4, "manual": 3, "installation": 3, "cad": 2, "page": 1, "discussion": 1, "video": 0}


def order(sources: list[dict]) -> list[dict]:
    """Fabrikanten først, så den rigtige model, så de mest nyttige dokumenttyper."""
    return sorted(sources, key=lambda s: (s.get("origin") == "user", 3 * (s.get("origin") == "manufacturer") + 3 * bool(s.get("exact_model"))
                                          + 0.5 * _VALUE.get(s.get("doc_type", "page"), 1) + s.get("relevance", 0) + s.get("confidence", 0)), reverse=True)


def queries(ident: dict, question: str = "", fix: bool = False) -> list[dict]:
    """Målrettede søgninger. Uden model søges der på typen, så delvise oplysninger stadig giver noget."""
    exact = bool(ident.get("model"))
    base = " ".join(x for x in (ident.get("manufacturer"), ident.get("model")) if x) if exact else " ".join(x for x in (ident.get("manufacturer"), ident.get("type")) if x)
    if not base:
        return []
    out = [("manual", "Manualer og datablade", f"{base} manual datasheet"),
           ("service", "Service og fejlfinding", f"{base} service manual troubleshooting error codes"),
           ("parts", "Reservedele og sprængskitser", f"{base} exploded view spare parts")]
    if not exact:
        out[0] = ("how", "Virkemåde", f"{ident.get('type') or base} how it works components")
    if fix and question:
        words = " ".join(re.findall(r"[\wæøåÆØÅ-]{3,}", question)[:8])
        out.insert(1, ("fault", "Den beskrevne fejl", f"{base} {words}"))
    if exact and ident.get("domain") in ("mechanical", "tools", "construction", "electrical"):
        out.append(("cad", "Tegninger og CAD-filer", f"{base} CAD STEP DXF drawing download"))
    if exact:
        out.insert(3, ("dims", "Mål og måltegninger", f"{base} dimensions installation drawing mm"))
    if ident.get("codes") and not exact:
        out.insert(0, ("code", "Stregkoden", ident["codes"][0][:60]))
    return [{"key": k, "label": lab, "query": q[:200]} for k, lab, q in out[:6]]
