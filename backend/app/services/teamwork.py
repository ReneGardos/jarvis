"""Samarbejde i agent-firmaet: fælles tavle, kolleger der spørger hinanden, og resultater der går retur.

Mønstre:
* Anthropic "orchestrator-workers" / Claude-subagenter: en agent kan spørge flere kolleger på én gang (team_ask),
  de arbejder parallelt i hver sin session og svarer tilbage, og den spørgende agent samler svarene.
* paperclip "goal ancestry": når en uddelegeret opgave er færdig, får den der uddelegerede rapporten og arbejder videre.
* Blackboard: alle afdelinger skriver resultater og beslutninger på en fælles tavle, som de selv (og René) kan læse.
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone

from sqlalchemy import select

log = logging.getLogger("jarvis.teamwork")

BOARD = "company.board"
BOARD_MAX = 300
MAX_DEPTH = 3            # direktør → afdeling → kollega; længere kæder stoppes (løkkeværn)
ASK_MAX = 4              # højst så mange kolleger pr. team_ask
ASK_STEPS = 4
ASK_TIMEOUT_S = 40

METHOD = (
    "Arbejdsmetode (følg den hver gang):\n"
    "1. Forstå målet og se hvad der allerede er sket (board_read, dine værktøjer). Gæt aldrig.\n"
    "2. Hent fakta med værktøjer, før du konkluderer. Regn tal efter.\n"
    "3. Gør arbejdet færdigt, når du har lov – ikke kun forslag. Kræver noget godkendelse, så forbered det helt, så René "
    "bare skal sige ja.\n"
    "4. Ved en kollega mere? Brug team_ask (flere ad gangen er fint). Skal en anden afdeling tage over, så brug team_delegate.\n"
    "5. Tjek dit resultat mod målet, før du svarer.\n"
    "6. Dit svar kommer selv på tavlen, når du er færdig. Brug kun board_post til en beslutning eller et spørgsmål undervejs, "
    "aldrig til at gentage dit resultat.\n"
    "7. Svar kort på almindeligt dansk. Begynd med det vigtigste. Ingen hilsen, ingen indledning om hvad du har gjort, og ingen "
    "værktøjsnavne eller koder."
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


async def board_items(db, n: int = 20) -> list[dict]:
    from app.db.models import SyncDoc
    d = await db.scalar(select(SyncDoc).where(SyncDoc.collection == BOARD))
    return list((d.data if d else []) or [])[:n]


async def post(db, agent: str, text: str, kind: str = "note", job_id: int | None = None, icon: str = "") -> dict:
    """Skriv på tavlen (nyeste først). Gemmes som synkroniseret samling, så appen viser den."""
    import json

    from app.db.models import SyncDoc
    item = {"id": "p" + uuid.uuid4().hex[:10], "at": _now(), "agent": str(agent)[:60], "icon": str(icon)[:8],
            "kind": kind if kind in ("result", "decision", "question", "note", "problem") else "note",
            "text": str(text).strip()[:1200], **({"job": job_id} if job_id else {})}
    if not item["text"]:
        return {"error": "Tom besked"}
    d = await db.scalar(select(SyncDoc).where(SyncDoc.collection == BOARD).with_for_update())
    if d is None:
        d = SyncDoc(collection=BOARD, rev=0, data=[], bytes=0)
        db.add(d)
    data = [item, *list(d.data or [])][:BOARD_MAX]
    d.data, d.rev = data, (d.rev or 0) + 1
    d.bytes = len(json.dumps(data, ensure_ascii=False, default=str).encode())
    await db.flush()
    return item


async def context_block(db, me) -> str:
    """Hvem er jeg, hvem er mine kolleger, og hvad står der på tavlen? Gives til alle firma-agenter."""
    from app.db.models import CustomAgent
    from app.services import company as C
    rows = (await db.scalars(select(CustomAgent).order_by(CustomAgent.id))).all()
    boss = next((r for r in rows if r.id == me.reports_to), None)
    def label(r) -> str:
        d = C.BY_KEY.get(r.department or "") or C.department_of(r.role or "", r.name)
        return d.name if d else (r.role or "egen post")
    team = ", ".join(f"{r.name} ({label(r)})" for r in rows if r.id != me.id)[:1500]
    board = await board_items(db, 8)
    lines = "\n".join(f"- {b['at'][:16].replace('T', ' ')} {b['agent']} [{b['kind']}]: {b['text'][:220]}" for b in board)
    return (f"Du er {me.name} i brugerens agent-firma (rolle: {me.role or '-'}; mål: {(me.goal or '')[:300]}).\n"
            f"Din leder: {boss.name if boss else 'René (ejeren)'}. Kolleger: {team or 'ingen endnu'}.\n"
            + (f"Seneste på tavlen:\n{lines}\n" if lines else "") + METHOD)


async def after_job(ctl, job) -> None:
    """Når en firma-agent er færdig: skriv på tavlen, og send rapporten tilbage til den der uddelegerede."""
    from app.db.models import CustomAgent, Job
    from app.orchestration import service as jobs
    from app.orchestration import states as S
    if not job.custom_agent_id or job.status not in S.TERMINAL:
        return
    me = await ctl.get(CustomAgent, job.custom_agent_id)
    if me is None:
        return
    ok = job.status == S.SUCCEEDED
    text = (job.result or job.error or "").strip()
    if ok and text:
        await post(ctl, me.name, text[:900], "result", job.id, me.icon or "")
    elif not ok:
        await post(ctl, me.name, f"Kunne ikke løse opgaven: {(job.error or job.status)[:300]}", "problem", job.id, me.icon or "")
    origin = next((x for x in (job.log or []) if isinstance(x, dict) and x.get("from_agent")), None)
    if origin and ok:
        boss = await ctl.get(CustomAgent, int(origin["from_agent"]))
        depth = int(origin.get("depth") or 1)
        if boss and depth < MAX_DEPTH:
            lim = await jobs.limits_for(ctl, boss.base_agent)
            ctl.add(Job(goal=(f"Rapport fra {me.name} på opgaven du gav: \"{job.goal[:300]}\"\n\nResultat:\n{text[:3000]}\n\n"
                              "Brug resultatet: gør næste skridt mod dit mål, eller afslut med en kort konklusion til René.")[:8000],
                        agent=boss.base_agent, timeout_s=lim.timeout_s, max_attempts=lim.max_attempts, qa=False, steps=[],
                        log=[{"to": "queued", "note": f"uddelegeret af Jarvis (rapport fra {me.name})", "depth": depth, "from_job": job.id}],
                        pending_approvals=[], custom_agent_id=boss.id, guidance=[], guidance_applied=0))
    await ctl.commit()


async def ask(ctx, questions: list[dict]) -> list[dict]:
    """Kør op til ASK_MAX kolleger parallelt – hver i sin egen session (en AsyncSession må ikke deles mellem opgaver)."""
    from dataclasses import replace

    from app.agents.definitions import AGENTS
    from app.agents.runtime import run_agent
    from app.db.models import CustomAgent
    from app.db.session import SessionLocal
    from app.db.tenant import tenant_of, user_session
    from app.orchestration import service as jobs
    from app.services.assistant import approval_requester, auditor
    from app.tools.framework import ToolContext
    from app.tools.framework import registry as tools
    uid = tenant_of(ctx.db)
    members = (await ctx.db.scalars(select(CustomAgent))).all()

    def find(q: str):
        n = str(q or "").strip().lower()
        return (next((m for m in members if m.name.lower() == n or (m.department or "") == n), None)
                or next((m for m in members if n and (n in m.name.lower() or n in (m.role or "").lower())), None))

    async def one(q: dict) -> dict:
        m = find(q.get("agent"))
        task = str(q.get("opgave") or q.get("spørgsmål") or "").strip()
        if not m:
            return {"agent": q.get("agent"), "error": "Findes ikke i firmaet", "team": [x.name for x in members][:30]}
        if not task:
            return {"agent": m.name, "error": "Tomt spørgsmål"}
        if m.base_agent not in AGENTS:
            return {"agent": m.name, "error": "Ukendt agent-type"}
        try:
            await jobs.check_budget(ctx.db, m.id)
        except jobs.BudgetExceeded as e:
            return {"agent": m.name, "error": str(e)}
        try:
            async with user_session(SessionLocal, uid) as work:
                work.info.update({k: v for k, v in ctx.db.info.items() if k in ("job_id",)})
                work.info["custom_agent_id"], work.info["delegation_depth"] = m.id, MAX_DEPTH   # ingen videre kæder
                if m.mode:
                    work.info["mode"] = m.mode                                                # kloge poster → stærkeste model
                # Kollegaen arbejder højst med kalderens frihed, og har kalderen læst ubetroet indhold (mail, web), gælder
                # det også kollegaen – ellers kunne en indsprøjtet ordre "vaskes" gennem en kollega uden godkendelse.
                from app.core.policy import stricter
                sub = ToolContext(actor="agent", agent=m.base_agent, tainted=ctx.tainted,
                                  policy=replace(ctx.policy, autonomy=stricter(ctx.policy.autonomy, m.autonomy)),
                                  db=work, request_approval=approval_requester(work), audit=auditor(work))
                goal = jobs.with_instructions(task, m.name, m.instructions)
                block = await context_block(work, m)
                res = await asyncio.wait_for(
                    run_agent(AGENTS[m.base_agent], f"{goal}\n\nDu er spurgt af {ctx.agent or 'en kollega'}. Svar konkret og kort.", [],
                              sub, tools, jobs.llm_factory(work, m.base_agent), block, None,
                              set(ctx.policy.disabled_tools) | {"team_ask", "team_delegate"}, max_steps=ASK_STEPS),
                    ASK_TIMEOUT_S)
                await work.commit()
                if sub.tainted:
                    ctx.tainted = True        # svaret bygger på ubetroet indhold → kalderens skrivninger kræver godkendelse
                return {"agent": m.name, "svar": res.text[:4000], "værktøjer": [s["tool"] for s in res.steps][:10],
                        **({"venter_på_godkendelse": res.pending_approvals} if res.pending_approvals else {})}
        except asyncio.TimeoutError:
            return {"agent": m.name, "error": f"Svarede ikke inden for {ASK_TIMEOUT_S} s"}
        except Exception as e:  # noqa: BLE001
            log.warning("team_ask til %s fejlede: %s", m.name, e)
            return {"agent": m.name, "error": f"{type(e).__name__}: {str(e)[:200]}"}

    return list(await asyncio.gather(*(one(q) for q in questions[:ASK_MAX])))
