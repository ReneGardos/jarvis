"""Kildekontrol: verifikationsstatus og tillid pr. kilde og pr. påstand i en rapport. Rene funktioner.

Status pr. kilde:
- primary       officiel eller fagfællebedømt kilde (myndighed, register, tidsskrift)
- corroborated  mindst én anden uafhængig kilde (anden udbyder og andet domæne) omtaler det samme
- single        kun én kilde – bør bekræftes
- unverified    anonym, AI-sammenfatning eller meget lav pålidelighed (fx onion-tjenester) – aldrig fakta før bekræftelse
"""
from __future__ import annotations

import json
import re

from app.intel.sources import PRIMARY_PROVIDERS, domain
from app.memory.textsearch import jaccard, similarity

_NOT_REVIEWED = {"posted-content", "preprint", "dataset", "component", "peer-review", "report"}
LABELS = {"primary": "Primær kilde", "corroborated": "Omtalt af flere", "single": "Enkelt kilde", "unverified": "Ubekræftet"}


def _independent(a: dict, b: dict) -> bool:
    da, db = domain(a.get("url", "")), domain(b.get("url", ""))
    return a["provider"] != b["provider"] and (not da or not db or da != db)


def assess(results: list[dict], overlap: float = 0.35) -> list[dict]:
    """Sætter verification, confidence og corroborated_by på hver kilde (in place) og returnerer listen."""
    for i, r in enumerate(results):
        support: set[str] = set()       # samme artikel i to registre (also_found_in) er IKKE to kilder
        text_r = f"{r.get('title', '')} {r.get('snippet', '')[:300]}"
        for j, o in enumerate(results):
            if i != j and _independent(r, o) and jaccard(text_r, f"{o.get('title', '')} {o.get('snippet', '')[:300]}") >= overlap:
                support.add(o["provider"] + ":" + domain(o.get("url", "")))
        rel = r.get("reliability", 0.4)
        anonymous = r["category"] == "darkweb" or domain(r.get("url", "")).endswith(".onion")
        if anonymous or rel < 0.3:
            status = "unverified"
        elif r["provider"] in PRIMARY_PROVIDERS and rel >= 0.85 and r.get("kind") not in _NOT_REVIEWED:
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


_CITE = re.compile(r"\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\]")
_NUM = re.compile(r"\d+(?:[.,]\d+)*")


def cited(text: str) -> list[int]:
    """Kildenumre i en linje – både [1][2] og [1, 2]."""
    return list(dict.fromkeys(int(n) for m in _CITE.findall(text) for n in re.findall(r"\d+", m)))


def _forms(n: str) -> set[str]:
    """Samme tal i dansk og engelsk skrivemåde: 1.250 = 1,250 = 1250 og 10,0 = 10.0 = 10."""
    out = {re.sub(r"[.,]", "", n)}
    m = re.fullmatch(r"(\d+)[.,]0+", n)
    if m and len(n.split(m.group(1), 1)[1]) != 4:
        out.add(m.group(1))
    return out


def missing_numbers(claim: str, source_text: str) -> list[str]:
    """Tal i påstanden (mindst to cifre), som ikke står i de citerede kilder. Ren funktion."""
    have = {f for n in _NUM.findall(source_text) for f in _forms(n)}
    return [n for n in dict.fromkeys(_NUM.findall(_CITE.sub(" ", claim)))
            if len(re.sub(r"\D", "", n)) >= 2 and not _forms(n) & have]


def source_text(s: dict) -> str:
    return f"{s.get('title', '')} {s.get('published', '')} {s.get('snippet', '')} {s.get('content', '')}"


def check_claims(report: str, sources: list[dict]) -> list[dict]:
    """Gennemgår rapportens påstande (linjer med [n]) og holder dem op mod det, der faktisk står i kilderne.

    unsupported  henviser til en kilde, der ikke findes, eller kun til ubekræftede kilder
    weak         et tal i påstanden står ikke i kilden
    verified     teksten genfindes i kilden, OG kilden er primær, omtalt af flere, eller der er mindst to uafhængige kilder
    single       teksten genfindes, men kun i én almindelig kilde
    unchecked    har en rigtig kilde, men indholdet er ikke efterprøvet (fx dansk tekst mod engelsk kilde) – se apply_judgement"""
    out = []
    section = ""
    for line in report.splitlines():
        s = line.strip()
        if s.startswith("#"):
            section = s.lstrip("# ").lower()
            continue
        nums = cited(s)
        if not nums or section.startswith(("kilder", "sources")):
            continue
        hits = [sources[n - 1] for n in nums if 1 <= n <= len(sources)]
        usable = [c for c in hits if c.get("verification") != "unverified"]
        text = re.sub(r"^(?:[-*]\s+|\d+[.)]\s+)+", "", s)
        body = " ".join(source_text(c) for c in usable)
        lost = missing_numbers(text, body)
        reason = ""
        if len(hits) < len(nums) or not usable:
            status, reason = "unsupported", "kilden findes ikke" if len(hits) < len(nums) else "kun ubekræftede kilder"
        elif lost:
            status, reason = "weak", f"tallet {', '.join(lost[:3])} står ikke i kilden"
        elif similarity(_CITE.sub(" ", text), body) >= 0.6:
            status = _strength(usable)
        else:
            status = "unchecked"
        out.append({"text": text[:400], "sources": nums, "status": status, "reason": reason, "section": section[:60]})
    return out[:80]


def _strength(usable: list[dict]) -> str:
    domains = {domain(c.get("url", "")) or c["provider"] for c in usable}
    strong = len(domains) >= 2 or any(c.get("verification") in ("primary", "corroborated") for c in usable)
    return "verified" if strong else "single"


def judge_prompt(claims: list[dict], sources: list[dict], plan: dict, budget: int = 9000) -> tuple[str, list[int]]:
    """Prompt, der beder modellen holde hver påstand op mod uddrag af dens egne kilder. Returnerer (tekst, påstandenes indeks)."""
    from app.core.injection import wrap_untrusted
    from app.intel.plan import excerpt
    idx = [i for i, c in enumerate(claims) if c["status"] in ("unchecked", "single", "verified")][:16]
    used = list(dict.fromkeys(n for i in idx for n in claims[i]["sources"] if 1 <= n <= len(sources)))
    if not idx or not used:
        return "", []
    per = max(300, min(1500, budget // len(used)))
    blocks = []
    for n in used:
        s = sources[n - 1]
        q = " ".join(claims[i]["text"] for i in idx if n in claims[i]["sources"])[:300]
        body = excerpt(s.get("content") or s.get("snippet") or "", {**plan, "da": q}, per)
        blocks.append(f"[{n}] {s['title'][:120]}\n" + wrap_untrusted(body, f"kilde {n}")[0])
    lines = "\n".join(f"{i}: {claims[i]['text'][:300]}" for i in idx)
    return ("Kontrollér hver påstand mod uddragene af de kilder, den henviser til med [n]. Kilderne må gerne være på et andet sprog.\n"
            "ja = uddraget siger det samme. delvist = kun noget af det. nej = uddraget siger det ikke eller siger noget andet. Gæt aldrig.\n"
            'Svar KUN med JSON: {"svar":{"<påstandens nummer>":"ja|delvist|nej"}}\n\n'
            f"PÅSTANDE:\n{lines}\n\nKILDER:\n" + "\n\n".join(blocks)), idx


def apply_judgement(claims: list[dict], sources: list[dict], text: str, idx: list[int]) -> int:
    """Lægger modellens dom oven på de faste regler. Den kan aldrig redde en påstand med forkert tal eller manglende kilde."""
    m = re.search(r"\{.*\}", text or "", re.S)
    try:
        ans = json.loads(m.group(0)).get("svar", {}) if m else {}
    except (ValueError, AttributeError):
        return 0
    if not isinstance(ans, dict):
        return 0
    n = 0
    for i in idx:
        v = str(ans.get(str(i), "")).lower().strip()
        c = claims[i]
        if v == "ja":
            c["status"] = _strength([sources[k - 1] for k in c["sources"] if 1 <= k <= len(sources) and sources[k - 1].get("verification") != "unverified"])
        elif v == "delvist":
            c["status"], c["reason"] = "weak", "kilden støtter kun en del af det"
        elif v == "nej":
            c["status"], c["reason"] = "unsupported", "kilden siger det ikke"
        else:
            continue
        c["checked"] = True
        n += 1
    return n


def summary(results: list[dict]) -> dict:
    c = {k: 0 for k in LABELS}
    for r in results:
        c[r.get("verification", "single")] += 1
    return c
