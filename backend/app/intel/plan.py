"""Søgeplan: gør et spørgsmål ("Undersøg de nyeste varmepumper …") til gode søgeord – på det sprog og i den form,
den enkelte kilde forstår. En dansk sætning sendt råt til arXiv eller Wikidata giver nul resultater.

plan = {"q": originalen, "da": søgeord på dansk, "en": søgeord på engelsk, "entity": navn på person/firma/ting/sted, "sub": [...]}
Uden AI falder planen tilbage til originalens egne nøgleord. Rene funktioner undtagen make_plan.
"""
from __future__ import annotations

import json
import re

from app.core.injection import SYSTEM_GUARD
from app.memory.textsearch import normalize, similarity

# Ord, der beder Jarvis om noget, men ikke beskriver emnet
_FILLER = set("""undersøg undersøge find finde søg søge lav lave giv vis fortæl forklar sammenlign analyser analysér research
venligst gerne jarvis alt om de den det der som hvad hvilke hvilken hvilket hvem hvor hvordan hvorfor hvornår er var kan skal vil
bedste nyeste seneste aktuelle lige nu i på til for med af fra og eller en et mig os man findes finder investigate look search
please tell explain compare analyze analyse newest latest current best what which who how why when where is are was the a an of in on
for to and or with about me""".split())
ENTITY_PROVIDERS = {"wikidata", "cvr", "osm"}
LOCAL_PROVIDERS = {"web", "brave", "wikipedia", "rss", "ted"}            # søges på brugerens eget sprog
LITERAL_PROVIDERS = {"wayback", "commoncrawl"}                    # skal have adressen fra originalen
_ID = re.compile(r"\b(CVE-\d{4}-\d{4,7}|T\d{4}(?:\.\d{3})?|10\.\d{4,9}/\S+)\b", re.I)


def keywords(q: str, n: int = 10) -> str:
    """Emneordene i spørgsmålet i oprindelig rækkefølge."""
    words = [w for w in re.findall(r"[\w.+#/-]+", q) if normalize(w) not in _FILLER and len(w.strip(".-/")) > 1]
    return " ".join(w.strip(".,/-") for w in words[:n]) or q.strip()[:200]


def shorter(plan: dict) -> dict | None:
    """Mange kilder kræver ALLE ord. Gav planen næsten intet, prøves de to mest sigende (længste) ord. None = kan ikke kortes."""
    def two(t: str) -> str:
        w = t.split()
        best = sorted(range(len(w)), key=lambda i: -len(w[i]))[:2]
        return " ".join(w[i] for i in sorted(best))
    p = {**plan, "q": two(plan["da"]), "da": two(plan["da"]), "en": two(plan["en"])}
    return p if (p["da"], p["en"]) != (plan["da"], plan["en"]) else None


def basic(q: str) -> dict:
    k = keywords(q)
    return {"q": q, "da": k, "en": k, "entity": "", "sub": [], "ai": False}


def parse(text: str, q: str, n_sub: int) -> dict:
    p = basic(q)
    m = re.search(r"\{.*\}", text or "", re.S)
    try:
        j = json.loads(m.group(0)) if m else {}
    except ValueError:
        return p
    if not isinstance(j, dict):
        return p
    for k in ("da", "en", "entity"):
        v = j.get(k)
        if isinstance(v, str) and v.strip():
            p[k] = re.sub(r"\s+", " ", v).strip()[:200]
            p["ai"] = True
    for s in (j.get("sub") or [])[:n_sub] if isinstance(j.get("sub"), list) else []:
        if isinstance(s, str) and s.strip():
            s = {"da": s, "en": s}
        if isinstance(s, dict) and (s.get("da") or s.get("en")):
            da, en = str(s.get("da") or s.get("en"))[:200], str(s.get("en") or s.get("da"))[:200]
            p["sub"].append({"q": da, "da": da, "en": en, "entity": p["entity"], "sub": [], "ai": True})
    return p


async def make_plan(llm, q: str, n_sub: int, timeout: float) -> dict:
    if not llm:
        return basic(q)
    import asyncio
    prompt = ("Lav en søgeplan til research-spørgsmålet. Svar KUN med et JSON-objekt:\n"
              '{"da":"2-6 søgeord på dansk","en":"samme på engelsk","entity":"officielt navn på den ene person, firma, teknologi eller det sted, '
              'spørgsmålet handler om – ellers tom",'
              f'"sub":[{{"da":"delspørgsmål som søgeord","en":"samme på engelsk"}}]}}\n'
              f"sub: {'højst ' + str(n_sub) + ' forskellige vinkler, der tilsammen besvarer spørgsmålet' if n_sub else 'tom liste'}. "
              f"Bevar navne, tal og koder præcist.\n\nSpørgsmål: {q[:1500]}")
    try:
        return parse(await asyncio.wait_for(llm([{"role": "system", "content": SYSTEM_GUARD}, {"role": "user", "content": prompt}], None, True),
                                            timeout), q, n_sub)
    except Exception:  # noqa: BLE001 – uden plan søges der på originalens nøgleord
        return basic(q)


def query_for(pid: str, plan: dict) -> str:
    """Den rigtige søgetekst til den enkelte kilde."""
    if pid in LITERAL_PROVIDERS or _ID.search(plan["q"]):
        return plan["q"]
    if pid in ENTITY_PROVIDERS:
        return plan["entity"] or plan["da"]
    if pid == "web":
        return plan["q"] if len(plan["q"]) <= 200 else plan["da"]
    return plan["da"] if pid in LOCAL_PROVIDERS else plan["en"]


_DIRECT = {"snapshot", "crawl", "technique", "company", "place"}      # opslag på adresse/ID/navn: kilden har selv matchet


def relevance(r: dict, plan: dict) -> float:
    """0-1: hvor godt kilden passer til spørgsmålet (bedste af dansk/engelsk/entitet; titlen tæller ekstra)."""
    title, body = r.get("title", ""), f"{r.get('title', '')} {r.get('snippet', '')} {r.get('content', '')[:3000]}"
    best = 0.0
    for q in {plan["da"], plan["en"], r.get("found_by") or ""} - {""}:
        best = max(best, 0.65 * similarity(q, body) + 0.35 * similarity(q, title))
    if plan["entity"] and similarity(plan["entity"], title) >= 0.99:
        best = max(best, 0.7)
    if r.get("kind") in _DIRECT:
        best = max(best, 0.6)
    ids = {m.upper() for m in _ID.findall(plan["q"])}
    if ids and any(i in body.upper() for i in ids):
        best = max(best, 0.9)
    return round(min(best, 1.0), 2)


def rank(results: list[dict], plan: dict, *, minimum: float = 0.25, keep: int = 5) -> tuple[list[dict], int]:
    """Sorterer efter relevans FØR pålidelighed og fjerner det, der ikke handler om emnet (men beholder altid de bedste `keep`,
    hvis de rammer bare noget). Returnerer (kilder, antal fjernet)."""
    for r in results:
        r["relevance"] = relevance(r, plan)
        r["score"] = round(0.65 * r["relevance"] + 0.35 * r.get("confidence", 0.4), 3)
    out = sorted(results, key=lambda r: r["score"], reverse=True)
    good = [r for r in out if r["relevance"] >= minimum]
    if len(good) < keep:
        good = [r for r in out if r["relevance"] > 0][:max(keep, len(good))] or out[:keep]
    return good, len(out) - len(good)


def excerpt(text: str, plan: dict, limit: int) -> str:
    """De afsnit i en lang kilde, der handler om spørgsmålet (i oprindelig rækkefølge) – ikke bare de første tegn."""
    text = (text or "").strip()
    if len(text) <= limit:
        return text
    parts: list[str] = []
    for p in re.split(r"\n\s*\n|\n", text):
        p = p.strip()
        if len(p) >= 40:
            parts += [p[i:i + 700] for i in range(0, len(p), 700)]
    if not parts:
        return text[:limit]
    qs = [q for q in {plan["da"], plan["en"], plan["entity"]} if q]
    scored = sorted(range(len(parts)), key=lambda i: (max(similarity(q, parts[i]) for q in qs) + (0.15 if i < 3 else 0), -i), reverse=True)
    chosen, used = [], 0
    for i in scored:
        if used + len(parts[i]) + 3 > limit:
            continue
        chosen.append(i)
        used += len(parts[i]) + 3
    return "\n".join(parts[i] for i in sorted(chosen)) or text[:limit]
