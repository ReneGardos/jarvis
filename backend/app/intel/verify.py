"""Kildekontrol: verifikationsstatus og tillid pr. kilde og pr. påstand i en rapport. Rene funktioner.

Status pr. kilde:
- primary       officiel eller fagfællebedømt kilde (myndighed, register, tidsskrift)
- corroborated  fundet/støttet af mindst én anden uafhængig kilde (anden udbyder og andet domæne)
- single        kun én kilde – bør bekræftes
- unverified    anonym eller meget lav pålidelighed (fx onion-tjenester) – aldrig fakta før bekræftelse
"""
from __future__ import annotations

import re

from app.intel.sources import PRIMARY_PROVIDERS, domain
from app.memory.textsearch import jaccard

LABELS = {"primary": "Primær kilde", "corroborated": "Bekræftet af flere", "single": "Enkelt kilde", "unverified": "Ubekræftet"}


def _independent(a: dict, b: dict) -> bool:
    da, db = domain(a.get("url", "")), domain(b.get("url", ""))
    return a["provider"] != b["provider"] and (not da or not db or da != db)


def assess(results: list[dict], overlap: float = 0.35) -> list[dict]:
    """Sætter verification, confidence og corroborated_by på hver kilde (in place) og returnerer listen."""
    for i, r in enumerate(results):
        support = {x["provider"] for x in r.get("also_found_in", [])}
        text_r = f"{r.get('title', '')} {r.get('snippet', '')[:300]}"
        for j, o in enumerate(results):
            if i != j and _independent(r, o) and jaccard(text_r, f"{o.get('title', '')} {o.get('snippet', '')[:300]}") >= overlap:
                support.add(o["provider"] + ":" + domain(o.get("url", "")))
        rel = r.get("reliability", 0.4)
        anonymous = r["category"] == "darkweb" or domain(r.get("url", "")).endswith(".onion")
        if anonymous or rel < 0.3:
            status = "unverified"
        elif r["provider"] in PRIMARY_PROVIDERS and rel >= 0.85:
            status = "primary"
        elif support:
            status = "corroborated"
        else:
            status = "single"
        conf = min(0.98, rel + 0.08 * min(len(support), 4) + (0.05 if r.get("fetched") else 0))
        if anonymous:
            conf = min(conf, 0.3)
        r["verification"] = status
        r["verification_label"] = LABELS[status]
        r["confidence"] = round(conf, 2)
        r["corroborated_by"] = sorted(support)[:8]
    return results


_CITE = re.compile(r"\[(\d{1,3})\]")


def check_claims(report: str, sources: list[dict]) -> list[dict]:
    """Gennemgår rapportens påstande (linjer/sætninger med kildehenvisninger [n]).
    En påstand er 'verified', hvis den hviler på en primær kilde eller mindst to uafhængige kilder;
    'weak', hvis den kun har én almindelig kilde; 'unsupported', hvis den henviser til en kilde, der ikke findes,
    eller kun til ubekræftede kilder."""
    out = []
    section = ""
    for line in report.splitlines():
        s = line.strip()
        if s.startswith("#"):
            section = s.lstrip("# ").lower()
            continue
        nums = [int(n) for n in _CITE.findall(s)]
        if not nums or section.startswith(("kilder", "sources")):
            continue
        cited = [sources[n - 1] for n in nums if 1 <= n <= len(sources)]
        missing = [n for n in nums if not 1 <= n <= len(sources)]
        usable = [c for c in cited if c.get("verification") != "unverified"]
        domains = {domain(c.get("url", "")) or c["provider"] for c in usable}
        if missing or not usable:
            status = "unsupported"
        elif any(c.get("verification") == "primary" for c in usable) or len(domains) >= 2 or any(c.get("verification") == "corroborated" for c in usable):
            status = "verified"
        else:
            status = "weak"
        out.append({"text": re.sub(r"^[-*\d.)\s]+", "", s)[:400], "sources": nums, "status": status, "section": section[:60]})
    return out[:80]


def summary(results: list[dict]) -> dict:
    c = {k: 0 for k in LABELS}
    for r in results:
        c[r.get("verification", "single")] += 1
    return c
