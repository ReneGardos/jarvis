"""Repair Diagnosis Agent: mulige fejl, hvordan de skelnes, og en reparationsplan.

Fejl er delt i tre: confirmed (bekræftet), probable (sandsynlig) og possible (mulig, kræver flere tests).
AI'en kan ALDRIG selv sætte "bekræftet". Det sker kun, når brugeren har udført en kontrol, der viste fejlen.
"""
from __future__ import annotations

from app.core.injection import SYSTEM_GUARD, wrap_untrusted
from app.engineering import safety
from app.engineering.agents import _clip, subject
from app.engineering.identify import load_json
from app.engineering.knowledge import evidence_for
from app.memory.textsearch import similarity

LEVELS = {"confirmed": "Bekræftet", "probable": "Sandsynlig", "possible": "Mulig – kræver flere tests"}
DIFFICULTY = ("let", "middel", "svær", "fagmand")

DIAG_RULES = """Du er JARVIS Repair Diagnosis Agent. Find mulige årsager til symptomet. Du stiller ikke en endelig diagnose: du finder hypoteser og siger, hvordan de skelnes.
Svar KUN med ét JSON-objekt:
{"aarsager":[{"navn":"fejlen, kort","del":"komponenten","sandsynlig":0.0,"hvorfor":"hvorfor den passer på symptomet",
"skeln":"hvad der adskiller den fra de andre årsager","kontrol":["kontroltrin brugeren kan udføre, billigst og enklest først"],
"bekraeftet_naar":"hvilket resultat af kontrollen, der viser, at det er denne fejl","kilder":[{"n":1,"citat":"5-12 ORD ORDRET fra kilden"}]}],
"spoerg":["højst 3 spørgsmål, der hurtigst skiller årsagerne ad"]}
Regler: 2-6 årsager, mest sandsynlige først. "sandsynlig" er 0-1. Kontroltrin skal være ufarlige. "citat" skal stå ordret i kilden; ellers lad "kilder" være tom.
Fejlkoder må kun tolkes, når en kilde forklarer dem for denne model."""

PLAN_RULES = """Du er JARVIS Repair Diagnosis Agent. Lav en reparationsplan for ÉN fejl. Svar KUN med ét JSON-objekt:
{"problem":"","loesning":"anbefalet løsning i 1-3 sætninger","foer":["gør dette først: sluk, luk, tøm"],"trin":["ét trin pr. punkt"],
"vaerktoej":[""],"dele":[{"navn":"","delnummer":"kun hvis en kilde nævner det for denne model","n":0}],
"svaerhed":"let|middel|svær|fagmand","tid":"kun hvis en kilde angiver den – ellers tom","tid_n":0,"tjek_efter":["sådan ser du, at fejlen er væk"],"kilder":[{"n":1,"citat":"ORDRET"}]}
Regler: Opfind aldrig delnumre, momenter, mål eller tider. Følger planen ikke en fabrikantvejledning, så skriv det i "loesning"."""


def diagnose_messages(ident: dict, symptom: str, sources_text: str, known: list[str], history: list[dict]) -> list[dict]:
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""), symptom)
    dmg = "; ".join(f"{d['what']} ({d['where']})" for d in ident.get("damage", [])[:8]) or "ingen set"
    past = "\n".join(f"- «{h['symptom'][:160]}» → {h['cause']}: {h['outcome']}" for h in history[:6]) or "(ingen)"
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + DIAG_RULES + "\n" + safety.prompt_rules(risks)},
            {"role": "user", "content": f"TING: {subject(ident)}\nSYMPTOM: {symptom[:1500]}\nSynlige skader på billeder: {dmg}\nTidligere sager på samme produkt:\n{past}\n"
                                        f"GEMT VIDEN:\n{wrap_untrusted(chr(10).join(known[:40]) or '(ingen)', 'gemt viden')[0]}\n\nKILDER:\n{sources_text or '(ingen)'}"}]


def parse_diagnosis(text: str, sources: list[dict], history: list[dict], risks: list[str]) -> dict | None:
    """AI'ens forslag → årsager med et niveau, som er regnet ud fra beviser. Ren funktion."""
    j = load_json(text)
    causes = []
    for x in j.get("aarsager") or []:
        if not isinstance(x, dict) or not _clip(x.get("navn"), 160):
            continue
        why = _clip(x.get("hvorfor"), 500)
        ev = evidence_for({"text": "", "cites": [{"n": c.get("n"), "quote": _clip(c.get("citat"), 200)} for c in x.get("kilder") or [] if isinstance(c, dict)][:4]}, sources)
        solved = [h for h in history if h["outcome"] == "løst" and similarity(_clip(x["navn"], 160), h["cause"]) >= 0.6]
        try:
            p = max(0.0, min(0.95, float(x.get("sandsynlig"))))
        except (TypeError, ValueError):
            p = 0.3
        level = "probable" if p >= 0.4 and (ev or solved) else "possible"
        checks = safety.split_steps([_clip(s, 400) for s in x.get("kontrol") or [] if isinstance(s, str)], risks)
        causes.append({"name": _clip(x["navn"], 160), "component": _clip(x.get("del"), 80), "likelihood": round(p, 2), "why": why, "distinguish": _clip(x.get("skeln"), 400),
                       "checks": checks["own"][:8], "professional_checks": checks["professional"][:8], "confirmed_when": _clip(x.get("bekraeftet_naar"), 300),
                       "evidence": ev, "solved_before": len(solved), "level": level, "level_label": LEVELS[level]})
    if not causes:
        return None
    causes.sort(key=lambda c: (c["level"] != "probable", -c["likelihood"]))
    return {"causes": causes[:6], "questions": [_clip(q, 200) for q in j.get("spoerg") or [] if _clip(q, 200)][:3], "safety": safety.describe(risks)}


def set_outcome(result: dict, index: int, outcome: str) -> dict:
    """Brugerens resultat af en kontrol eller reparation: 'confirmed' (kontrollen viste fejlen), 'ruled_out', 'solved' eller 'not_solved'."""
    causes = [dict(c) for c in result.get("causes", [])]
    if not 0 <= index < len(causes):
        raise IndexError("Årsagen findes ikke")
    c = causes[index]
    c["tested"] = outcome
    if outcome in ("confirmed", "solved"):
        c["level"] = "confirmed"
    elif outcome == "ruled_out":
        c["level"], c["likelihood"] = "possible", 0.0
    c["level_label"] = "Udelukket" if outcome == "ruled_out" else LEVELS[c["level"]]
    return {**result, "causes": causes}


def plan_messages(ident: dict, symptom: str, cause: dict, sources_text: str, known: list[str]) -> list[dict]:
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""), cause["name"], cause.get("component", ""))
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + PLAN_RULES + "\n" + safety.prompt_rules(risks)},
            {"role": "user", "content": f"TING: {subject(ident)}\nSYMPTOM: {symptom[:800]}\nFEJL: {cause['name']} (del: {cause.get('component') or 'ukendt'}, status: {cause['level_label']})\n"
                                        f"GEMT VIDEN:\n{wrap_untrusted(chr(10).join(known[:30]) or '(ingen)', 'gemt viden')[0]}\n\nKILDER:\n{sources_text or '(ingen)'}"}]


def parse_plan(text: str, ident: dict, symptom: str, cause: dict, sources: list[dict]) -> dict | None:
    from app.engineering.identify import code
    j = load_json(text)
    lst = lambda k, n=12: [_clip(x, 500) for x in j.get(k) or [] if isinstance(x, str) and _clip(x, 500)][:n]  # noqa: E731
    if not j or not (lst("trin") or _clip(j.get("loesning"), 800)):
        return None
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""), cause["name"], cause.get("component", ""), " ".join(lst("trin", 20)))
    steps, before = safety.split_steps(lst("trin", 20), risks), safety.split_steps(lst("foer"), risks)

    def src(n) -> dict | None:
        return sources[n - 1] if isinstance(n, int) and 1 <= n <= len(sources) else None
    parts = []
    for p in j.get("dele") or []:
        if isinstance(p, dict) and _clip(p.get("navn"), 120):
            num, s = _clip(p.get("delnummer"), 60), src(p.get("n"))
            ok = bool(num and s and len(code(num)) >= 4 and code(num) in code(f"{s.get('title', '')} {s.get('snippet', '')} {s.get('content') or ''}"))   # et delnummer uden kilde vises aldrig
            parts.append({"name": _clip(p["navn"], 120), "part_number": num if ok else "", "source": s.get("url", "") if ok else ""})
    pro = bool(steps["professional"] or before["professional"])
    diff = _clip(j.get("svaerhed"), 20).lower()
    ev = evidence_for({"text": "", "cites": [{"n": c.get("n"), "quote": _clip(c.get("citat"), 200)} for c in j.get("kilder") or [] if isinstance(c, dict)][:5]}, sources)
    return {"problem": _clip(j.get("problem"), 400) or symptom[:400], "cause": cause["name"], "cause_level": cause["level"], "cause_level_label": cause["level_label"],
            "solution": _clip(j.get("loesning"), 900), "before": before["own"], "steps": steps["own"], "professional_steps": before["professional"] + steps["professional"],
            "removed_steps": steps["removed"] + before["removed"], "tools": lst("vaerktoej"), "parts": parts[:12],
            "difficulty": "fagmand" if pro else diff if diff in DIFFICULTY else "ukendt", "time": _clip(j.get("tid"), 60) if src(j.get("tid_n")) else "",
            "verify": lst("tjek_efter", 8), "evidence": ev, "from_manufacturer": any(e["origin"] == "manufacturer" for e in ev),
            "safety": safety.describe(risks), "professional": pro}
