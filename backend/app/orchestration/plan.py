"""Planer på serveren (rene funktioner – ingen database, intet netværk).

En plan er en forældre-opgave (agent = "plan"), hvis trin hver bliver en almindelig opgave hos en server-agent.
Forælderen gemmer trinene i job.steps som [{id, agent, task, depends, job_id, status, result, error}] og hviler i
tilstanden "waiting_steps", mens trinene kører. Disse funktioner afgør, hvad der skal ske næste gang planen skubbes:
hvilke trin er klar, hvilke må springes over, og om planen er færdig.

Trinenes status:  pending (ikke startet) · running (opgaven er i gang eller i kø) · waiting (venter på brugerens ja)
                  · device (venter på, at brugerens app udfører trinnet) · done · failed · skipped (et trin, det byggede på, fejlede)

Blandede planer: er planen startet fra appen, må et trin gå til agenten "app" – handlinger i appens egne data (kunder,
fakturaer, medarbejdere, vagter), som server-agenterne ikke kan nå. Serveren laver ikke en opgave til trinnet; appen henter
det, udfører det med sine egne værktøjer og sender resultatet tilbage. Er appen ikke åben inden for DEVICE_MAX_AGE, fejler
trinnet med en forklaring (og det, der bygger på det, springes over).
"""
from __future__ import annotations

import json
import re

from app.orchestration import states as S

PLAN_AGENT = "plan"
MAX_STEPS = 6
DEP_CHARS = 2500          # så meget af et tidligere trins resultat følger med til de trin, der bygger på det

# Server-agenter, en plan må bruge (agenter, der styrer enheder eller computer, kan ikke nås ad denne vej).
PLAN_AGENTS = ("research", "business", "finance", "marketing", "document", "planning", "sales", "legal", "construction", "assistant",
               "vision", "reasoning", "engineer")

DEVICE_AGENT = "app"
DEVICE_DESC = ("Udføres i brugerens app: opret eller ret kunder, fakturakladder, tilbud, medarbejdere og vagter i appens egne data; "
               "lav en illustration/billede i appen. (Tegninger af bygninger laver agenten construction på serveren.) "
               "Brug KUN denne til sådanne handlinger – aldrig til research, tekst eller beregninger. Giv trinnet alle mål og krav, "
               "det skal bruge (fx fra et tidligere research-trin).")
DEVICE_MAX_AGE_S = 24 * 3600
DEVICE_CLAIM_S = 10 * 60      # et trin, en enhed er i gang med, kan ikke tages af en anden i så lang tid

DONE, FAILED, SKIPPED, PENDING, RUNNING, WAITING = "done", "failed", "skipped", "pending", "running", "waiting"
DEVICE = "device"
FINAL = frozenset({DONE, FAILED, SKIPPED})


def planner_prompt(agents: dict[str, str], max_steps: int = MAX_STEPS) -> str:
    lines = "\n".join(f"- {k}: {v}" for k, v in agents.items())
    return f"""Du er JARVIS-manageren på serveren. Du planlægger – du udfører ikke selv.
Del brugerens opgave i så FÅ trin som muligt (1–{max_steps}). Hvert trin udføres af én agent:
{lines}

Regler:
- Vælg den agent, hvis område passer bedst. Et simpelt spørgsmål = ét trin med "assistant".
- Brug "depends", når et trin skal bruge resultatet af et tidligere trin. Trin uden afhængighed kan køre samtidig.
- Skriv hvert trins "task" som en klar, selvstændig instruktion med alle konkrete detaljer fra brugeren (navne, beløb, datoer).
Svar KUN med JSON: {{"goal":"kort mål","steps":[{{"id":"s1","agent":"…","task":"…","depends":[]}}]}}"""


def _json(raw: str) -> dict | None:
    text = str(raw or "")
    for m in re.finditer(r"\{", text):
        depth = 0
        for j in range(m.start(), len(text)):
            depth += {"{": 1, "}": -1}.get(text[j], 0)
            if depth == 0:
                try:
                    out = json.loads(text[m.start():j + 1])
                except ValueError:
                    break
                if isinstance(out, dict):
                    return out
                break
    return None


def parse_plan(raw: str, allowed: list[str] | tuple[str, ...], max_steps: int = MAX_STEPS) -> tuple[str, list[dict]]:
    """Modellens svar → (mål, trin). ValueError med en forklaring, hvis planen ikke kan bruges."""
    data = _json(raw)
    if not data or not isinstance(data.get("steps"), list) or not data["steps"]:
        raise ValueError("Planen mangler en liste af trin")
    if len(data["steps"]) > max_steps:
        raise ValueError(f"Planen har for mange trin (højst {max_steps})")
    steps, seen = [], set()
    for i, s in enumerate(data["steps"]):
        s = s if isinstance(s, dict) else {}
        sid = str(s.get("id") or "").strip()[:20]
        sid = sid if sid and sid not in seen else f"s{i + 1}"
        seen.add(sid)
        agent, task = str(s.get("agent") or "").strip().lower(), str(s.get("task") or "").strip()
        if agent not in allowed:
            raise ValueError(f"Trin {sid}: agenten \"{agent}\" kan ikke bruges – vælg en af: {', '.join(allowed)}")
        if not task:
            raise ValueError(f"Trin {sid}: mangler en opgavebeskrivelse")
        earlier = {x["id"] for x in steps}
        deps = [str(d) for d in (s.get("depends") or []) if str(d) in earlier] if isinstance(s.get("depends"), list) else []
        steps.append(new_step(sid, agent, task[:4000], deps))
    goal = str(data.get("goal") or "").strip()[:200]
    return goal, steps


def new_step(sid: str, agent: str, task: str, depends: list[str] | None = None) -> dict:
    return {"id": sid, "agent": agent, "task": task, "depends": list(depends or []), "job_id": None,
            "status": PENDING, "result": "", "error": ""}


def fallback(goal: str) -> list[dict]:
    """Kunne der ikke laves en plan, løses opgaven som ét trin – den må aldrig bare dø."""
    return [new_step("s1", "assistant", goal[:4000])]


def status_of(job_status: str) -> str:
    if job_status == S.SUCCEEDED:
        return DONE
    if job_status in S.TERMINAL:
        return FAILED
    if job_status == S.WAITING_APPROVAL:
        return WAITING
    return RUNNING


def refresh(steps: list[dict], children: dict[int, dict]) -> bool:
    """Læg børne-opgavernes tilstand ind i trinene. children: {job_id: {"status","result","error"}}. → ændret?"""
    changed = False
    for s in steps:
        c = children.get(s.get("job_id")) if s.get("job_id") else None
        if not c or s["status"] in FINAL:
            continue
        st = status_of(c.get("status", ""))
        res = str(c.get("result") or "")[:6000] if st == DONE else s.get("result", "")
        err = (str(c.get("error") or c.get("status") or "")[:400]) if st == FAILED else ""
        if (st, res, err) != (s["status"], s.get("result", ""), s.get("error", "")):
            s["status"], s["result"], s["error"] = st, res, err
            changed = True
    return changed


def skip_blocked(steps: list[dict]) -> list[str]:
    """Trin, der bygger på et fejlet eller sprunget trin, springes over (også i kæde). → id'er der blev sprunget over."""
    out: list[str] = []
    by = {s["id"]: s for s in steps}
    moved = True
    while moved:
        moved = False
        for s in steps:
            if s["status"] == PENDING and any(by.get(d, {}).get("status") in (FAILED, SKIPPED) for d in s["depends"]):
                s["status"], s["error"] = SKIPPED, "sprunget over, fordi et trin, det byggede på, ikke lykkedes"
                out.append(s["id"])
                moved = True
    return out


def ready(steps: list[dict]) -> list[dict]:
    """Trin, der kan startes nu: ikke startet, og alt det bygger på er færdigt."""
    by = {s["id"]: s for s in steps}
    return [s for s in steps if s["status"] == PENDING and not s.get("job_id")
            and all(by.get(d, {}).get("status") == DONE for d in s["depends"])]


def hand_to_device(step: dict, steps: list[dict], request: str, now_iso: str) -> None:
    """Et klart app-trin venter nu på appen. Opgaveteksten (med resultater fra tidligere trin) gemmes i trinnet."""
    step["status"], step["since"], step["brief"] = DEVICE, now_iso, child_goal(step, steps, request)


def claim_device(step: dict | None, device_id: str, now_ts: float) -> bool:
    """Må denne enhed udføre trinnet nu? Kun ét krav ad gangen; et krav udløber efter DEVICE_CLAIM_S."""
    if not step or step.get("status") != DEVICE:
        return False
    c = step.get("claim") or {}
    if c.get("by") and c.get("by") != device_id and now_ts - float(c.get("at") or 0) < DEVICE_CLAIM_S:
        return False
    step["claim"] = {"by": device_id[:60], "at": now_ts}
    return True


def device_result(step: dict | None, ok: bool, text: str) -> bool:
    """Appens svar på et trin. → true hvis det blev taget imod (trinnet ventede på appen)."""
    if not step or step.get("status") != DEVICE:
        return False
    step["status"] = DONE if ok else FAILED
    step["result"] = str(text or "")[:6000] if ok else ""
    step["error"] = "" if ok else (str(text or "") or "appen kunne ikke udføre trinnet")[:400]
    step.pop("claim", None)
    return True


def expire_device(steps: list[dict], now_ts: float, max_age_s: float = DEVICE_MAX_AGE_S) -> list[str]:
    """App-trin, der har ventet for længe (appen blev ikke åbnet), fejler. → id'er."""
    from datetime import datetime
    out = []
    for s in steps:
        if s["status"] != DEVICE or not s.get("since"):
            continue
        try:
            age = now_ts - datetime.fromisoformat(s["since"]).timestamp()
        except ValueError:
            continue
        if age > max_age_s:
            s["status"], s["error"] = FAILED, "appen blev ikke åbnet i tide – trinnet skal udføres i appen"
            s.pop("claim", None)
            out.append(s["id"])
    return out


def finished(steps: list[dict]) -> bool:
    return bool(steps) and all(s["status"] in FINAL for s in steps)


def outcome(steps: list[dict]) -> str:
    """succeeded (alle trin lykkedes) · partial (nogle) · failed (ingen). Trin, der er erstattet af en ny plan, tæller ikke."""
    live = [s for s in steps if not s.get("replaced")]
    done = sum(1 for s in live if s["status"] == DONE)
    return "succeeded" if live and done == len(live) else "partial" if done else "failed"


# ------------------------------------------------------------------ genplanlægning (master-prompt §2/§11)
MAX_REPLANS = 1


def replan_targets(steps: list[dict]) -> list[dict]:
    """Fejlede trin, der ikke allerede er erstattet. Trin hos appen ('app') genplanlægges ikke (appen var bare lukket)."""
    return [s for s in steps if s["status"] == FAILED and not s.get("replaced") and s.get("agent") != DEVICE_AGENT]


def replan_prompt(agents: dict[str, str], max_steps: int = 3) -> str:
    return planner_prompt(agents, max_steps) + """

GENPLANLÆGNING: Et eller flere trin i den oprindelige plan fejlede. Du får opgaven, de trin der lykkedes (med resultat) og
de trin der fejlede (med fejlen). Lav en NY plan KUN for det, der mangler – med en anden vej end den, der fejlede (en anden
agent, en anden kilde eller en enklere opgave). Gentag ikke trin, der lykkedes. Kan opgaven ikke løses ad en anden vej,
så svar med {"goal":"","steps":[]}."""


def replan_input(request: str, steps: list[dict]) -> str:
    ok = [s for s in steps if s["status"] == DONE]
    bad = replan_targets(steps)
    lines = [f"Opgave: {request[:2000]}", "", "Lykkedes:"]
    lines += [f"- [{s['id']}] {s['agent']}: {s['task'][:200]} → {str(s.get('result') or '')[:600]}" for s in ok] or ["- (intet)"]
    lines += ["", "Fejlede:"] + [f"- [{s['id']}] {s['agent']}: {s['task'][:300]} → FEJL: {str(s.get('error') or '')[:300]}" for s in bad]
    return "\n".join(lines)[:8000]


def merge_replan(steps: list[dict], new_steps: list[dict], round_no: int = 1) -> list[str]:
    """De fejlede trin og alt, der ventede på dem, markeres som erstattet; de nye trin lægges til med unikke id'er
    (r1_s1 …), og deres afhængigheder må pege på lykkede trin eller andre nye trin. → de nye id'er. Ren funktion."""
    bad = {s["id"] for s in replan_targets(steps)}
    by = {s["id"]: s for s in steps}
    moved = True
    while moved:                                       # alt, der (også i kæde) byggede på et fejlet trin
        moved = False
        for s in steps:
            if s["id"] not in bad and s["status"] in (PENDING, SKIPPED) and any(d in bad for d in s["depends"]):
                bad.add(s["id"])
                moved = True
    for sid in bad:
        st = by[sid]
        st["replaced"] = True
        if st["status"] == PENDING:
            st["status"], st["error"] = SKIPPED, "erstattet af en ny plan"
    done = {s["id"] for s in steps if s["status"] == DONE}
    ren = {ns["id"]: f"r{round_no}_{ns['id']}" for ns in new_steps}
    out = []
    for ns in new_steps:
        deps = [ren[d] if d in ren else d for d in ns.get("depends") or []]
        deps = [d for d in deps if d in done or d in ren.values()]
        step = new_step(ren[ns["id"]], ns["agent"], ns["task"], deps)
        step["replan"] = round_no
        steps.append(step)
        out.append(step["id"])
    return out


def child_goal(step: dict, steps: list[dict], request: str) -> str:
    """Opgaveteksten til et trin: trinnet selv, det samlede mål, og resultaterne af de trin, det bygger på."""
    by = {s["id"]: s for s in steps}
    deps = [by[d] for d in step["depends"] if d in by]
    parts = [step["task"], f"\nDette er ét trin i en større opgave fra brugeren: \"{request[:600]}\". Løs kun dit trin."]
    for d in deps:
        parts.append(f"\nResultat fra trin {d['id']} ({d['agent']}):\n{(d.get('result') or '')[:DEP_CHARS]}")
    return "\n".join(parts)[:8000]


def final_prompt() -> str:
    return ("Du er Jarvis. Skriv det endelige svar til brugeren på dansk ud fra trinresultaterne nedenfor. Vær konkret og kort: "
            "hvad er lavet, de vigtigste fund og tal, og hvad der IKKE kunne gøres og hvorfor. Opfind aldrig resultater, der ikke står "
            "i trinresultaterne. Ingen emojis.")


CHALLENGE_MIN_DONE = 2       # gennemgangen giver kun mening, når flere agenters resultater skal passe sammen


def challenge_prompt() -> str:
    return ("Du er en kritisk kollega, der gennemgår andre agenters arbejde, før svaret går til brugeren. Find KUN reelle problemer: "
            "tal eller fakta, der modsiger hinanden mellem trinene, påstande uden belæg i trinresultaterne, og dele af opgaven, "
            "der ikke er løst. Ingen stilkommentarer. Svar KUN med JSON: {\"issues\": [\"kort beskrivelse\", …]} – tom liste, hvis alt holder.")


def wants_challenge(steps: list[dict]) -> bool:
    return sum(1 for s in steps if s["status"] == DONE) >= CHALLENGE_MIN_DONE


def parse_challenge(raw: str) -> list[str]:
    data = _json(raw) or {}
    items = data.get("issues") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return []
    return [str(x).strip()[:300] for x in items if str(x).strip()][:5]


def with_challenge(digest_text: str, issues: list[str]) -> str:
    """Det samlede svar skal tage stilling til indvendingerne: rette, tage forbehold eller sige, hvad der mangler."""
    if not issues:
        return digest_text
    return digest_text + "\n\nIndvendinger fra gennemgangen (tag stilling til hver – ret, tag forbehold, eller sig hvad der mangler):\n" + \
        "\n".join(f"- {i}" for i in issues)


def digest(request: str, steps: list[dict]) -> str:
    lines = [f"Opgave: {request[:2000]}", ""]
    for s in steps:
        body = s.get("result") or s.get("error") or "(intet)"
        lines.append(f"[{s['id']}] {s['agent']} – {s['task'][:300]}\nStatus: {s['status']}\nResultat: {body[:3000]}\n")
    return "\n".join(lines)[:14000]


def fallback_answer(steps: list[dict]) -> str:
    """Svar uden model (fx hvis alle modeller er travle): trinresultaterne, som de er."""
    out = []
    for s in steps:
        mark = {DONE: "Færdig", FAILED: "Fejlede", SKIPPED: "Sprunget over"}.get(s["status"], s["status"])
        out.append(f"**{s['task'][:160]}** ({mark})\n{(s.get('result') or s.get('error') or '')[:1500]}")
    return "\n\n".join(out)


def issues(steps: list[dict]) -> list[str]:
    return [f"Trin {s['id']} ({s['agent']}): {s.get('error') or s['status']}" for s in steps if s["status"] != DONE]
