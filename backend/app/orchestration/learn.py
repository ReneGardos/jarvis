"""Agenter der lærer og planlægger.

- Løsningshukommelse (mønster fra agent-zero): når en opgave lykkes, gemmes en kort beskrivelse af fremgangsmåden.
  Næste gang en lignende opgave starter, får agenten de bedste tidligere løsninger med.
- Plan før udførelse (mønster fra AFlow/MetaGPT): agenten laver først en kort trinplan, som vises som missionsliste
  og gives med til udførelsen. Kontrol og reparationsrunder sker bagefter i JobEngine (QA).
Ingen kode er kopieret fra projekterne – kun ideerne.
"""
from __future__ import annotations

import json
import re

SOLUTION_KIND = "plan"            # gemmes som hukommelsestype "plan" med tagget "løsning" (gyldig type i scoring.KINDS)
SOLUTION_TAG = "løsning"


def tools_used(steps: list[dict]) -> list[str]:
    """Værktøjer i den rækkefølge de blev brugt, uden gentagelser i træk og uden LLM-kald."""
    out: list[str] = []
    for s in steps or []:
        if s.get("kind") in ("llm", "plan", "steer") or not s.get("tool") or s.get("ok") is False:
            continue
        if not out or out[-1] != s["tool"]:
            out.append(str(s["tool"]))
    return out[:12]


BENCH_PREFIX = "[Benchmark] "


def is_bench(goal: str) -> bool:
    """Benchmark-opgaver kører i et "rent rum": de læser og gemmer ingen løsningshukommelse (ellers ville en tidligere
    kørsels svar hjælpe den næste, og målingen ville være snyd)."""
    return str(goal or "").startswith(BENCH_PREFIX)


def solution_text(goal: str, steps: list[dict], result: str) -> str:
    tools = tools_used(steps)
    how = " → ".join(tools) if tools else "svaret direkte uden værktøjer"
    res = re.sub(r"\s+", " ", result or "").strip()
    g = re.sub(r"\s+", " ", goal or "").strip()
    return f"Løsning på: {g[:180]} | Fremgang: {how} | Resultat: {res[:200]}"[:500]


def solutions_block(contents: list[str]) -> str:
    items = [c for c in contents if c.startswith("Løsning på:")][:3]
    if not items:
        return ""
    return "Sådan blev lignende opgaver løst før (brug det, hvis det passer):\n" + "\n".join(f"- {c}" for c in items)


PLAN_PROMPT = """Du planlægger en opgave for en AI-agent. Lav en kort plan på 2-6 konkrete trin på dansk.
Brug kun værktøjer fra listen, når der er brug for dem. Svar KUN med JSON: {"trin": ["…", "…"]}
Værktøjer: {tools}
{solutions}"""


def parse_plan(text: str) -> list[str]:
    """Tolerant: JSON {"trin": [...]} eller en nummereret liste."""
    t = (text or "").strip()
    m = re.search(r"\{[\s\S]*\}", t)
    if m:
        try:
            data = json.loads(m.group(0))
            steps = data.get("trin") or data.get("steps") or []
            steps = [str(x).strip() for x in steps if str(x).strip()]
            if steps:
                return [s[:200] for s in steps[:6]]
        except (json.JSONDecodeError, AttributeError):
            pass
    lines = [re.sub(r"^\s*(\d+[.)]|[-*•])\s*", "", ln).strip() for ln in t.splitlines()]
    return [ln[:200] for ln in lines if len(ln) > 3][:6]


def plan_task(goal: str, plan: list[str]) -> str:
    if not plan:
        return goal
    return goal + "\n\nDin plan (følg den, men tilpas hvis noget viser sig anderledes):\n" + "\n".join(f"{i}. {s}" for i, s in enumerate(plan, 1))


async def make_plan(llm, goal: str, tool_names: list[str], solutions: str = "") -> list[str]:
    msgs = [{"role": "system", "content": PLAN_PROMPT.replace("{tools}", ", ".join(tool_names[:40]) or "(ingen)").replace("{solutions}", solutions)},
            {"role": "user", "content": goal[:3000]}]
    try:
        out = await llm(msgs, "cheap", True)
    except Exception:  # noqa: BLE001 – planen er en hjælp; uden den kører agenten som før
        return []
    text = out if isinstance(out, str) else (getattr(out, "text", "") or getattr(out, "content", "") or str(out))
    return parse_plan(text)


# ---------------- Agent-firma (paperclip-mønstret) ----------------
def org_tree(members: list[dict]) -> list[dict]:
    """Flad liste → træ efter reports_to. Løkker og ukendte ledere placeres øverst. Ren funktion."""
    by_id = {m["id"]: {**m, "team": []} for m in members}
    roots = []
    for m in by_id.values():
        boss = m.get("reports_to")
        # undgå løkker: gå op ad kæden
        seen, cur, loop = {m["id"]}, boss, False
        while cur is not None and cur in by_id:
            if cur in seen:
                loop = True
                break
            seen.add(cur)
            cur = by_id[cur].get("reports_to")
        if boss in by_id and not loop:
            by_id[boss]["team"].append(m)
        else:
            roots.append(m)
    return roots


def budget_state(spent: float, budget: float) -> dict:
    if not budget or budget <= 0:
        return {"budget_dkk": 0, "spent_dkk": round(spent, 2), "pct": None, "stop": False}
    pct = round(spent / budget * 100, 1)
    return {"budget_dkk": budget, "spent_dkk": round(spent, 2), "pct": pct, "stop": spent >= budget}


def member_stats(jobs: list) -> dict:
    """Nøgletal for én agent ud fra dens opgaver (objekter med status, started_at, finished_at). Ren funktion."""
    done = [j for j in jobs if j.status == "succeeded"]
    ended = [j for j in jobs if j.status in ("succeeded", "failed", "review_failed", "timed_out", "cancelled")]
    durs = [(j.finished_at - j.started_at).total_seconds() for j in ended if j.started_at and j.finished_at]
    return {"total": len(jobs), "done": len(done),
            "success_rate": round(len(done) / len(ended), 2) if ended else None,
            "avg_seconds": round(sum(durs) / len(durs)) if durs else None,
            "active": sum(1 for j in jobs if j.status in ("queued", "running", "reviewing", "waiting_approval")),
            "waiting": sum(1 for j in jobs if j.status == "waiting_approval")}


def activity(rows: list[tuple]) -> list[dict]:
    """Seneste hændelser på tværs af teamet: (agentnavn, job-id, mål, log) → nyeste først. Ren funktion."""
    out = []
    for name, jid, goal, log in rows:
        for e in log or []:
            out.append({"member": name, "job": jid, "goal": (goal or "")[:100], "to": e.get("to"), "note": e.get("note", ""), "at": e.get("at")})
    return sorted(out, key=lambda e: (e["at"] or "", e["job"]), reverse=True)


def team_totals(members: list[dict]) -> dict:
    t = {"agents": len(members), "active": 0, "waiting": 0, "done": 0, "spent_dkk": 0.0}
    for m in members:
        s = m.get("stats") or {}
        t["active"] += s.get("active", 0); t["waiting"] += s.get("waiting", 0); t["done"] += s.get("done", 0)
        t["spent_dkk"] = round(t["spent_dkk"] + (m.get("budget") or {}).get("spent_dkk", 0), 2)
    return t
