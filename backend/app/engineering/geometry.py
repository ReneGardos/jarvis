"""CAD Analysis Agent: find tingens mål i dokumentationen, så appen kan tegne en måltegning og en 3D-model.

Et mål gemmes kun, når kilden handler om netop modellen, citatet står i kilden, og tallet står i citatet. Hvor delene sidder, og hvor meget de
fylder, står sjældent i en manual; det er et skøn, og det bliver vist som et skøn på tegningen. Rene funktioner.
"""
from __future__ import annotations

import re

from app.core.injection import SYSTEM_GUARD
from app.engineering import knowledge
from app.engineering.identify import load_json

DIMS = {"bredde": "width", "hoejde": "height", "højde": "height", "dybde": "depth", "diameter": "diameter", "laengde": "length", "længde": "length"}
UNIT = {"mm": 1.0, "cm": 10.0, "m": 1000.0, "in": 25.4, "inch": 25.4, "tommer": 25.4, '"': 25.4}
ZONES = ("front", "bag", "top", "bund", "venstre", "hoejre", "midt")
RULES = """Du er JARVIS CAD Analysis Agent. Find tingens YDRE MÅL i KILDERNE, så der kan tegnes en måltegning og en 3D-model.
Svar KUN med ét JSON-objekt:
{"form":"kasse|cylinder",
"maal":[{"navn":"bredde|hoejde|dybde|diameter|laengde","vaerdi":"tallet præcis som i kilden","enhed":"mm|cm|m|in","kilder":[{"n":1,"citat":"5-12 ORD ORDRET fra kilden, MED tallet"}]}],
"andre":[{"navn":"fx Indbygningsbredde, Dybde med åben låge, Vægt","vaerdi":"","enhed":"","kilder":[{"n":1,"citat":""}]}],
"dele":[{"navn":"del fra DELE-listen","form":"kasse|cylinder","plads":"front|bag|top|bund|venstre|hoejre|midt","fylder":0.2}]}
Regler: Opfind aldrig et mål. Et mål uden citat med tallet bliver ikke gemt. Brug kun kilder om netop denne model til mål. "bredde, hoejde, dybde" er tingens
ydre mål, set forfra. "cylinder" kun for ting, der er runde (motor, pumpe, tank). "plads" og "fylder" (0.1-0.5 af tingens størrelse) er dit skøn ud fra, hvordan den
slags ting er bygget; højst 10 dele."""


def messages(ident: dict, parts: list[dict], sources_text: str) -> list[dict]:
    from app.engineering.agents import subject
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + RULES},
            {"role": "user", "content": f"TING: {subject(ident)}\nDELE: {', '.join(p['name'] for p in parts[:20]) or '(ukendte)'}\nKILDER:\n{sources_text or '(ingen kilder fundet)'}"}]


def _number(v) -> float | None:
    m = re.fullmatch(r"\s*(\d{1,6}(?:[.,]\d{1,3})?)\s*", str(v if v is not None else ""))
    return float(m.group(1).replace(",", ".")) if m else None


def _measure(x: dict, sources: list[dict]) -> dict | None:
    """Et mål med bevis, eller None. Tallet skal stå i citatet, og citatet i en kilde om netop modellen (eller i brugerens eget dokument)."""
    val, unit = _number(x.get("vaerdi")), str(x.get("enhed") or "").strip().lower()
    if val is None or unit not in UNIT or not 0 < val * UNIT[unit] <= 30000:
        return None
    digits = re.sub(r"[.,]0+$", "", str(x.get("vaerdi")).strip()).replace(",", ".")
    ev = []
    for c in x.get("kilder") or []:
        n, quote = (c.get("n"), str(c.get("citat") or "")) if isinstance(c, dict) else (None, "")
        if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= len(sources):
            continue
        s = sources[n - 1]
        if not (s.get("exact_model") or s.get("origin") == "user"):
            continue
        body = f"{s.get('title', '')} {s.get('snippet', '')} {s.get('content') or ''}"
        if re.search(rf"(?<![\d.,]){re.escape(digits)}(?![\d])", quote.replace(",", ".")) and knowledge.quote_found(quote, body):
            ev.append(knowledge.source_ref(s, quote))
    if not ev:
        return None
    return {"mm": round(val * UNIT[unit], 1), "text": f"{str(x.get('vaerdi')).strip()} {unit}", "status": knowledge.status_of(ev), "evidence": ev[:3]}


def complete(geo: dict | None) -> bool:
    d = (geo or {}).get("dims", {})
    return {"width", "height", "depth"} <= set(d) if (geo or {}).get("form") != "cylinder" else "diameter" in d and bool({"length", "height"} & set(d))


def parse(text: str, sources: list[dict], parts: list[dict]) -> dict | None:
    j = load_json(text)
    if not j:
        return None
    dims: dict[str, dict] = {}
    for x in j.get("maal") or []:
        key = DIMS.get(str(x.get("navn") or "").strip().lower()) if isinstance(x, dict) else None
        got = _measure(x, sources) if key and key not in dims else None
        if got:
            dims[key] = got
    other = []
    for x in j.get("andre") or []:
        name = re.sub(r"\s+", " ", str(x.get("navn") or "")).strip()[:60] if isinstance(x, dict) else ""
        got = _measure(x, sources) if name else None
        if got:
            other.append({"name": name, **got})
    names = {p["name"].lower(): p["name"] for p in parts}
    placed, seen = [], set()
    for x in j.get("dele") or []:
        n = names.get(str(x.get("navn") or "").strip().lower()) if isinstance(x, dict) else None
        if not n or n in seen:
            continue
        seen.add(n)
        try:
            share = max(0.1, min(0.5, float(x.get("fylder"))))
        except (TypeError, ValueError):
            share = 0.2
        placed.append({"name": n, "shape": "cylinder" if x.get("form") == "cylinder" else "box", "zone": x.get("plads") if x.get("plads") in ZONES else "midt", "share": round(share, 2)})
    form = "cylinder" if j.get("form") == "cylinder" and "diameter" in dims else "box"
    geo = {"form": form, "dims": dims, "other": other[:8], "parts": placed[:10]}
    return {**geo, "complete": complete(geo)}


def keep_user(old: dict | None, new: dict) -> dict:
    """Mål, du selv har målt, bliver stående, indtil dokumentationen har et bedre."""
    for k, v in ((old or {}).get("dims") or {}).items():
        if v.get("status") == "user" and k not in new["dims"]:
            new["dims"][k] = v
    return {**new, "complete": complete(new)}


def with_user(geo: dict | None, given: dict) -> dict:
    """Dine egne mål i mm. Et mål fra dokumentationen overskrives ikke."""
    geo = {"form": "box", "dims": {}, "other": [], "parts": [], **(geo or {})}
    dims = dict(geo["dims"])
    for k, v in given.items():
        if k not in set(DIMS.values()) or v is None:
            continue
        if not 1 <= float(v) <= 30000:
            raise ValueError("Mål skal være mellem 1 og 30.000 mm")
        if dims.get(k, {}).get("status", "user") == "user":
            dims[k] = {"mm": round(float(v), 1), "text": f"{float(v):g} mm", "status": "user", "evidence": []}
    if "diameter" in dims and not {"width", "depth"} & set(dims):
        geo["form"] = "cylinder"
    geo = {**geo, "dims": dims}
    return {**geo, "complete": complete(geo)}
