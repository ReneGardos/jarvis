"""Universal Learning Engine – reglerne: hvad er en oplysning værd, og hvornår må ny viden erstatte gammel? Rene funktioner.

Hver oplysning har beviser. Status følger af beviserne, ikke af hvor sikker AI'en lyder. En oplysning erstattes kun af noget, der
er bedre dokumenteret; ellers gemmes begge, og uenigheden vises.
"""
from __future__ import annotations

import re

from app.intel.verify import missing_numbers
from app.memory.textsearch import is_duplicate, normalize

STATUS = {
    "verified": ("Efterprøvet", 5, 0.95),
    "manufacturer": ("Fra fabrikanten", 4, 0.88),
    "corroborated": ("Flere uafhængige kilder", 3, 0.78),
    "user": ("Oplyst af dig", 2, 0.60),
    "single": ("Én kilde", 2, 0.50),
    "hypothesis": ("AI-antagelse", 1, 0.25),
    "outdated": ("Forældet", 0, 0.10),
}
KINDS = {
    "function": "Funktion", "principle": "Virkemåde", "material": "Materiale", "part_number": "Delnummer", "spec": "Specifikation",
    "connection": "Forbindelse", "failure": "Typisk fejl", "effect": "Virkning på resten", "diagnostic": "Kontrol", "repair": "Reparation",
    "replacement": "Reservedel", "note": "Notat",
}
SINGLE = {"function", "principle", "part_number", "spec"}      # én værdi pr. navn; resten er lister


def rank(status: str) -> int:
    return STATUS.get(status, STATUS["hypothesis"])[1]


def quote_found(quote: str, text: str) -> bool:
    """Står citatet i kilden? Tåler tegnsætning, linjeskift og små udeladelser, men ikke omskrivning."""
    q, t = normalize(quote), normalize(text)
    if len(q) < 8:
        return False
    if q in t:
        return True
    w = q.split()
    return len(w) >= 6 and any(" ".join(w[i:i + 5]) in t for i in range(len(w) - 4)) and sum(x in t for x in w) / len(w) >= 0.9


def evidence_for(fact: dict, sources: list[dict]) -> list[dict]:
    """Beviset for en AI-udtrukket oplysning: kilden skal findes, citatet skal stå i den, og tallene skal passe med citatet eller kilden."""
    out = []
    for c in fact.get("cites", []):
        n = c.get("n")
        if not isinstance(n, int) or not 1 <= n <= len(sources):
            continue
        s = sources[n - 1]
        body = f"{s.get('title', '')} {s.get('snippet', '')} {s.get('content') or ''}"
        if not quote_found(c.get("quote", ""), body) or missing_numbers(fact.get("text", ""), body):
            continue
        out.append(source_ref(s, c["quote"]))
    return out


def source_ref(s: dict, quote: str = "") -> dict:
    """Det, der gemmes om en kilde sammen med oplysningen (overlever, at selve dokumentet slettes)."""
    return {"doc_id": s.get("doc_id"), "file_id": s.get("file_id"), "url": s.get("url", ""), "title": s.get("title", "")[:200], "origin": s.get("origin", "independent"),
            "doc_type": s.get("doc_type", ""), "site": s.get("site", ""), "published": s.get("published", ""), "doc_version": s.get("doc_version", ""),
            "retrieved_at": s.get("retrieved_at", ""), "quote": quote[:200]}


def status_of(evidence: list[dict], judged: bool | None = None) -> str:
    """judged: True = Verification Agent har bekræftet, False = afvist, None = ikke efterprøvet."""
    if judged is False or not evidence:
        return "hypothesis"
    sites = {e.get("site") or e.get("title") for e in evidence if e.get("origin") != "user"}
    maker = any(e.get("origin") == "manufacturer" for e in evidence)
    if maker and len(sites) >= 2 and judged:
        return "verified"
    if maker:
        return "manufacturer"
    if len(sites) >= 2:
        return "corroborated"
    return "single" if sites else "user"


def confidence(status: str, judged: bool | None = None) -> float:
    base = STATUS.get(status, STATUS["hypothesis"])[2]
    return round(base - (0.1 if judged is None and status in ("manufacturer", "corroborated", "single") else 0), 2)


def same(a: dict, b: dict) -> bool:
    if a["kind"] != b["kind"] or normalize(a.get("name", "")) != normalize(b.get("name", "")) and a["kind"] in SINGLE:
        return False
    ta, tb = a["text"], b["text"]
    if set(re.findall(r"\d+", ta)) != set(re.findall(r"\d+", tb)):       # 230 V og 400 V er ikke "næsten det samme"
        return False
    return is_duplicate(ta, tb) or normalize(ta) == normalize(tb)


def _sources_union(a: list[dict], b: list[dict]) -> list[dict]:
    seen, out = set(), []
    for e in [*a, *b]:
        k = e.get("url") or f"{e.get('file_id')}:{e.get('title')}"
        if k not in seen:
            seen.add(k)
            out.append(e)
    return out[:12]


def merge(old: list[dict], new: dict) -> dict:
    """Hvad skal der ske med en ny oplysning? Returnerer {"action", "target", ...}:
    insert     ny viden
    reinforce  det vidste vi – flere beviser lægges til, og status kan stige
    supersede  den nye er bedre dokumenteret (eller lige så god og nyere) – den gamle bliver "forældet" og gemmes i historikken
    conflict   den nye siger noget andet, men er ikke bedre dokumenteret – begge beholdes, og uenigheden vises
    """
    live = [o for o in old if o["status"] != "outdated"]
    for o in live:
        if same(o, new):
            ev = _sources_union(o.get("evidence", []), new.get("evidence", []))
            cand = status_of(ev, True if "verified" in (o["status"], new["status"]) else new.get("judged"))
            best = max((o["status"], new["status"], cand), key=rank)
            return {"action": "reinforce", "target": o, "status": best, "evidence": ev, "confidence": max(o["confidence"], new["confidence"], confidence(best, new.get("judged")))}
    if new["kind"] in SINGLE:
        for o in live:
            if o["kind"] == new["kind"] and normalize(o.get("name", "")) == normalize(new.get("name", "")):
                if o["status"] == "verified" and new["status"] != "verified":
                    return {"action": "conflict", "target": o}
                if rank(new["status"]) > rank(o["status"]) or (rank(new["status"]) == rank(o["status"]) > 1 and newest(new) > newest(o) > ""):
                    return {"action": "supersede", "target": o}
                if new["status"] == "hypothesis":
                    return {"action": "ignore", "target": o}
                return {"action": "conflict", "target": o}
    return {"action": "insert", "target": None}


def newest(f: dict) -> str:
    return max((str(e.get("published") or "") for e in f.get("evidence", [])), default="")


def fact_line(f: dict, component: str = "") -> str:
    """Én oplysning som tekst til søgning og til AI'en – altid med status, så en antagelse aldrig ligner fakta."""
    return f"{component + ': ' if component else ''}{KINDS.get(f['kind'], f['kind'])}{' – ' + f['name'] if f.get('name') else ''}: {f['text']} [{STATUS.get(f['status'], ('?',))[0]}]"
