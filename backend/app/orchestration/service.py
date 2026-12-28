"""Binder job-motoren til databasen, agenterne og modellerne. Alt kører som den bruger der ejer jobbet."""
from __future__ import annotations

import logging
from dataclasses import dataclass, fields
from datetime import datetime, timezone

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.definitions import AGENTS
from app.agents.runtime import run_agent
from app.db.models import AgentSetting, Approval, CustomAgent, Job, UsageRecord
from app.db.session import SessionLocal
from app.db.tenant import tenant_of, user_session
from app.orchestration import learn
from app.orchestration import states as S
from app.orchestration.engine import JobEngine, JobRecord, RunOutput, recover
from app.orchestration.qa import review

log = logging.getLogger("jarvis.jobs")

# Hårde lofter: ingen agent må køre i ring eller længere end serveren tillader.
# Tid: et research-trin (websøgning) tager 10-15 s, så 45 s rakte kun til 2-3 trin. Serverens grænse er 300 s pr. kald.
CAP_STEPS, CAP_TIMEOUT, CAP_ATTEMPTS = 20, 240, 3
DEFAULT_TIMEOUT, DEFAULT_ATTEMPTS = 210, 2


def _default_llm_factory(db: AsyncSession, agent: str):
    from app.services.assistant import make_llm
    return make_llm(db, None, agent)[0]


# Kan udskiftes i tests (falsk model) – i drift bruges modelregistret
llm_factory = _default_llm_factory

_RECORD_FIELDS = [f.name for f in fields(JobRecord) if f.name != "id"]


def traced(llm, on_span, label: str):
    """Pakker et modelkald ind, så varighed og fejl kommer med i jobbets sporing."""
    import time

    async def call(messages, tier, json_mode):
        t0 = time.perf_counter()
        ok, err = True, None
        try:
            return await llm(messages, tier, json_mode)
        except Exception as e:
            ok, err = False, f"{type(e).__name__}: {str(e)[:200]}"
            raise
        finally:
            await on_span({"kind": "llm", "tool": label, "tier": tier, "ok": ok, "error": err,
                           "ms": round((time.perf_counter() - t0) * 1000)})
    return call


async def job_usage(db: AsyncSession, job_id: int) -> dict:
    from sqlalchemy import func
    row = (await db.execute(select(func.count(), func.coalesce(func.sum(UsageRecord.tokens_in), 0),
                                   func.coalesce(func.sum(UsageRecord.tokens_out), 0),
                                   func.coalesce(func.sum(UsageRecord.cost_dkk), 0.0))
                            .where(UsageRecord.job_id == job_id))).one()
    models = (await db.scalars(select(UsageRecord.model).where(UsageRecord.job_id == job_id).distinct())).all()
    return {"calls": row[0], "tokens_in": int(row[1]), "tokens_out": int(row[2]), "cost_dkk": round(float(row[3]), 4),
            "models": list(models)}


from app.orchestration.engine import PAUSE_MARK, is_pause  # noqa: E402,F401  (ren logik bor i engine.py)


STEER_PREFIX = "Ny instruks fra brugeren undervejs – følg den fra nu af:"


def steerable(llm, pending):
    """Pakker agentens modelkald ind, så nye instrukser fra brugeren (POST /jobs/{id}/steer) kommer med
    før næste trin. Agenten genbruger sin beskedliste, så instruksen bliver i samtalen resten af opgaven."""
    async def call(messages, tier, json_mode):
        if not json_mode:
            for text in await pending():
                messages.append({"role": "user", "content": f"{STEER_PREFIX}\n{text}"})
        return await llm(messages, tier, json_mode)
    return call


def with_instructions(goal: str, name: str = "", instructions: str = "") -> str:
    if not name or not (instructions or "").strip():
        return goal
    return f"Du er \"{name}\". Dine faste instruktioner:\n{instructions.strip()}\n\nOpgave: {goal}"


def to_record(job: Job) -> JobRecord:
    rec = JobRecord(id=job.id, goal=job.goal, agent=job.agent)
    for f in _RECORD_FIELDS:
        v = getattr(job, f)
        if v is not None or f in ("review", "started_at", "finished_at", "heartbeat_at"):
            setattr(rec, f, list(v) if isinstance(v, list) else v)
    return rec


def apply(rec: JobRecord, job: Job) -> None:
    for f in _RECORD_FIELDS:
        v = getattr(rec, f)
        setattr(job, f, list(v) if isinstance(v, list) else v)


@dataclass
class Limits:
    enabled: bool
    max_steps: int
    timeout_s: int
    max_attempts: int
    qa: bool

    def as_dict(self) -> dict:
        return dict(self.__dict__)


async def limits_for(db: AsyncSession, agent: str) -> Limits:
    d = AGENTS[agent]
    row = await db.scalar(select(AgentSetting).where(AgentSetting.agent == agent))
    return Limits(
        enabled=row.enabled if row else True,
        max_steps=min(row.max_steps or d.max_steps, CAP_STEPS) if row else min(d.max_steps, CAP_STEPS),
        timeout_s=min((row.timeout_s if row and row.timeout_s else DEFAULT_TIMEOUT), CAP_TIMEOUT),
        max_attempts=min((row.max_attempts if row and row.max_attempts else DEFAULT_ATTEMPTS), CAP_ATTEMPTS),
        qa=row.qa if row else agent != "qa",   # QA-agenten anmelder ikke sig selv
    )


async def recover_stale(db: AsyncSession) -> int:
    """Genoptag/afslut jobs hvis proces døde (fx en serverless-instans der blev lukket midt i et job)."""
    n = 0
    for job in (await db.scalars(select(Job).where(Job.status.in_(S.ACTIVE)))).all():
        rec = to_record(job)
        if recover(rec):
            apply(rec, job)
            n += 1
    if n:
        await db.commit()
    return n


async def approval_feedback(db: AsyncSession, ids: list[int]) -> str:
    if not ids:
        return ""
    rows = (await db.scalars(select(Approval).where(Approval.id.in_(ids)))).all()
    lines = [f"- #{a.id} {a.summary}: {a.status}" + (f" → {str(a.result)[:300]}" if a.result else "") for a in rows]
    return "Status for de handlinger du bad om godkendelse til:\n" + "\n".join(lines) + "\nFortsæt opgaven ud fra dette."


def delegation_limits(log: list | None) -> tuple[str, bool]:
    """(strengeste autonomi-loft, ubetroet?) fra uddelegerings-posterne i en opgaves log. Ren funktion."""
    from app.core.policy import stricter
    cap, tainted = "", False
    for x in log or []:
        if isinstance(x, dict) and ("cap" in x or x.get("tainted")):
            if "cap" in x:
                cap = stricter(cap, x["cap"]) if cap else stricter(x["cap"], x["cap"])
            tainted = tainted or bool(x.get("tainted"))
    return cap, tainted


def allowed_tools(log: list | None) -> set[str] | None:
    """De værktøjer, en færdighed har lov til at bruge (posten "tools" i opgavens log). None = ingen særlig grænse.
    Er der flere poster, gælder kun det, de alle tillader. Ren funktion."""
    out: set[str] | None = None
    for x in log or []:
        if isinstance(x, dict) and isinstance(x.get("tools"), list):
            out = set(x["tools"]) if out is None else out & set(x["tools"])
    return out


async def run_job(user_id: int, job_id: int, feedback: str = "") -> Job:
    """Kører et job i kø til ende (eller til det venter på godkendelse). Kontrol-sessionen gemmer tilstanden;
    hvert forsøg får sin egen arbejds-session, så en timeout midt i et databasekald ikke ødelægger jobbets tilstand."""
    from app.services.assistant import approval_requester, auditor, load_policy
    from app.tools.framework import ToolContext
    from app.tools.framework import registry as tools

    async with user_session(SessionLocal, user_id) as ctl:
        job = await ctl.get(Job, job_id)
        if job is None:
            raise LookupError("Jobbet findes ikke")
        if job.agent == "plan":                        # en plan køres af plan-motoren (orchestration/plans.py)
            from app.orchestration import plans
            return (await plans.pump(user_id, job_id))[0]
        rec = to_record(job)

        async def persist(r: JobRecord) -> None:
            apply(r, job)
            await ctl.commit()

        async def cancel_requested() -> bool:
            return bool(await ctl.scalar(select(Job.cancel_requested).where(Job.id == job_id)))

        async def pause_requested() -> bool:
            return is_pause(await ctl.scalar(select(Job.guidance).where(Job.id == job_id)))

        custom = await ctl.get(CustomAgent, job.custom_agent_id) if job.custom_agent_id else None
        custom_name, custom_instr, custom_mode = (custom.name, custom.instructions, custom.mode) if custom else ("", "", "")
        custom_autonomy = (getattr(custom, "autonomy", "") or "assist") if custom else "assist"

        async def pending_guidance() -> list[str]:
            row = (await ctl.execute(select(Job.guidance, Job.guidance_applied).where(Job.id == job_id))).one()
            items, done = list(row[0] or []), int(row[1] or 0)
            new = [str(g.get("text", "")) for g in items[done:] if g.get("text")]
            if len(items) > done:
                await ctl.execute(update(Job).where(Job.id == job_id).values(guidance_applied=len(items)))
                await ctl.commit()
                if new:
                    await on_step_note({"kind": "steer", "tool": "styring", "ok": True, "note": new[-1][:200]})
            return new

        async def on_step_note(step: dict) -> None:
            rec.steps.append({"at": datetime.now(timezone.utc).isoformat(), **step})
            await persist(rec)

        async def runner(r: JobRecord, fb: str, should_stop, on_step) -> RunOutput:
            agent = AGENTS[r.agent]
            async with user_session(SessionLocal, user_id) as work:
                work.info["job_id"] = job_id
                if custom_mode:
                    work.info["mode"] = custom_mode
                if custom:
                    work.info["custom_agent_id"] = custom.id
                    work.info["delegation_depth"] = max([int(x.get("depth") or 0) for x in (r.log or []) if isinstance(x, dict)] or [0])
                lim = await limits_for(work, r.agent)
                policy = await load_policy(work)
                cap, tainted = delegation_limits(r.log)
                from app.marketing import bind
                mk = await bind.load(work, user_id, job_id)        # hører opgaven til en virksomhed i SUCCESS MARKETING?
                if mk is None and r.agent.startswith("mk_"):
                    raise PermissionError("Marketingmedarbejderne arbejder kun i opgaver for en virksomhed i SUCCESS MARKETING")
                if custom or cap:
                    from dataclasses import replace as _replace
                    from app.core.policy import stricter
                    policy = _replace(policy, autonomy=stricter(custom_autonomy if custom else policy.autonomy, cap or "auto"))
                only = allowed_tools(r.log)
                if only is not None:                       # en færdighed: alt andet end dens egne værktøjer er lukket
                    from dataclasses import replace as _replace
                    policy = _replace(policy, disabled_tools=set(policy.disabled_tools) | {t for t in tools.tools if t not in only})
                ctx = ToolContext(actor="agent", agent=r.agent, policy=policy, db=work, tainted=tainted,
                                  request_approval=approval_requester(work), audit=auditor(work))
                memory_block = mk.context if mk else ""
                try:
                    from app.memory.service import memory_service
                    if mk is None:                                  # den personlige hukommelse går på tværs af virksomheder
                        memory_block = await memory_service.context_block(work, r.goal)
                except Exception as e:  # noqa: BLE001
                    log.info("Hukommelse utilgængelig for job %s: %s", job_id, e)
                if custom:
                    try:
                        from app.services.teamwork import context_block
                        me = await work.get(CustomAgent, custom.id)
                        memory_block = (await context_block(work, me) + "\n\n" + memory_block).strip()
                    except Exception as e:  # noqa: BLE001
                        log.info("Ingen firma-kontekst for job %s: %s", job_id, e)
                try:                                       # brugerens egne instruktioner og sprog til assistenten
                    from app.services.persona import persona_block
                    pb = await persona_block(work)
                    if pb:
                        memory_block = (pb + "\n\n" + memory_block).strip()
                except Exception as e:  # noqa: BLE001
                    log.info("Ingen assistent-identitet for job %s: %s", job_id, e)
                goal = with_instructions(r.goal, custom_name, custom_instr)
                # Plan før udførelse + tidligere løsninger (kun første gang – planen gemmes som et trin)
                plan = next((st.get("plan") for st in r.steps if st.get("kind") == "plan"), None)
                if plan is None:
                    sol = ""
                    try:
                        if learn.is_bench(r.goal) or mk:
                            raise LookupError("benchmark: ingen løsningshukommelse")
                        from app.memory.service import memory_service
                        hits = await memory_service.search(work, r.goal, limit=6, kind=learn.SOLUTION_KIND)
                        sol = learn.solutions_block([m.content for m in hits])
                    except Exception as e:  # noqa: BLE001
                        log.info("Ingen løsningshukommelse for job %s: %s", job_id, e)
                    if sol:
                        memory_block = (memory_block + "\n\n" + sol).strip()
                    names = [t for t in (getattr(agent, "tools", None) or []) if t not in policy.disabled_tools]
                    plan = await learn.make_plan(llm_factory(work, r.agent), goal, list(names), sol)
                    await on_step({"kind": "plan", "tool": "plan", "ok": bool(plan), "plan": plan})
                goal = learn.plan_task(goal, plan or [])
                task = goal if not fb else f"{goal}\n\n{fb}"
                llm = steerable(traced(llm_factory(work, r.agent), on_step, r.agent), pending_guidance)
                res = await run_agent(agent, task, [], ctx, tools, llm,
                                      memory_block, None,
                                      policy.disabled_tools, max_steps=lim.max_steps, should_stop=should_stop,
                                      on_step=on_step)
                # Gem alt hvad værktøjerne skrev (uddelegeringer, regninger, tavle …). Før blev kun det gemt, som et
                # senere audit-kald tilfældigvis committede – den sidste handling i et job kunne gå tabt.
                await work.commit()
                return RunOutput(res.text, res.steps, res.pending_approvals)

        async def reviewer(goal: str, result: str, steps: list[dict]):
            async def span(step: dict) -> None:
                rec.steps.append(step)
                await persist(rec)
            async with user_session(SessionLocal, user_id) as work:
                work.info["job_id"] = job_id
                return await review(traced(llm_factory(work, "qa"), span, "qa"), goal, result, steps)

        await JobEngine(runner, reviewer, persist, cancel_requested, pause_requested).run(rec, feedback)
        await ctl.refresh(job)
        if job.status == S.PAUSED:                        # pausen er nået: stop-flaget nulstilles, så den kan fortsættes
            job.cancel_requested = False
            await ctl.commit()
        if job.custom_agent_id:
            try:
                from app.services.teamwork import after_job
                await after_job(ctl, job)
            except Exception as e:  # noqa: BLE001 – tavle/rapport må aldrig vælte selve jobbet
                log.info("Efterbehandling af firma-job %s fejlede: %s", job_id, e)
        if any(isinstance(x, dict) and x.get("from_job") for x in (job.log or [])):
            from app.orchestration import plans           # et trin i en plan er færdigt → skub planen videre
            await plans.on_child_finished(user_id, job)
        if job.status == S.SUCCEEDED and job.result and not learn.is_bench(job.goal) and not job.agent.startswith("mk_"):
            # Husk fremgangsmåden, så lignende opgaver går hurtigere næste gang
            try:
                from app.memory.service import memory_service
                await memory_service.add(ctl, learn.SOLUTION_KIND, learn.solution_text(job.goal, job.steps or [], job.result), 0.6,
                                         tags=[learn.SOLUTION_TAG, job.agent])
                await ctl.commit()
            except Exception as e:  # noqa: BLE001
                log.info("Kunne ikke gemme løsning for job %s: %s", job_id, e)
        return job


async def agent_spend_month(db: AsyncSession, custom_agent_id: int) -> float:
    """Hvad har en af brugerens egne agenter brugt i denne måned (kr)?"""
    from sqlalchemy import func
    start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    ids = select(Job.id).where(Job.custom_agent_id == custom_agent_id, Job.created_at >= start)
    return float(await db.scalar(select(func.coalesce(func.sum(UsageRecord.cost_dkk), 0.0)).where(UsageRecord.job_id.in_(ids))) or 0.0)


async def check_budget(db: AsyncSession, custom_agent_id: int | None) -> None:
    """Paperclip-mønstret: en agent med månedsbudget stopper, når budgettet er brugt."""
    if not custom_agent_id:
        return
    ca = await db.get(CustomAgent, custom_agent_id)
    if ca and (ca.budget_dkk or 0) > 0:
        spent = await agent_spend_month(db, custom_agent_id)
        if spent >= ca.budget_dkk:
            raise BudgetExceeded(f"{ca.name} har brugt sit månedsbudget ({spent:.2f} af {ca.budget_dkk:.0f} kr)")


class BudgetExceeded(Exception):
    pass


def job_dict(j: Job, full: bool = True) -> dict:
    d = {"id": j.id, "goal": j.goal, "agent": j.agent, "status": j.status, "attempts": j.attempts,
         "max_attempts": j.max_attempts, "result": j.result, "error": j.error, "review": j.review,
         "pending_approvals": j.pending_approvals or [], "cancel_requested": j.cancel_requested,
         "created_at": j.created_at, "started_at": j.started_at, "finished_at": j.finished_at,
         "terminal": j.status in S.TERMINAL, "custom_agent_id": j.custom_agent_id,
         "guidance": j.guidance or []}
    if full:
        d.update(steps=j.steps or [], log=j.log or [], timeout_s=j.timeout_s, qa=j.qa)
    return d


async def metrics(db: AsyncSession) -> dict[str, dict]:
    """Rigtige tal fra brugerens egne jobs (seneste 1000). Ingen jobs → ingen tal."""
    rows = (await db.scalars(select(Job).order_by(Job.id.desc()).limit(1000))).all()
    out: dict[str, dict] = {}
    for j in rows:
        m = out.setdefault(j.agent, {"jobs": 0, "succeeded": 0, "failed": 0, "running": 0, "_dur": [], "_att": []})
        m["jobs"] += 1
        if j.status == S.SUCCEEDED:
            m["succeeded"] += 1
        elif j.status in S.TERMINAL:
            m["failed"] += 1
        else:
            m["running"] += 1
        if j.started_at and j.finished_at:
            m["_dur"].append((j.finished_at - j.started_at).total_seconds())
        m["_att"].append(j.attempts)
    from sqlalchemy import func
    costs = dict((await db.execute(select(Job.agent, func.coalesce(func.sum(UsageRecord.cost_dkk), 0.0))
                                   .join(UsageRecord, UsageRecord.job_id == Job.id).group_by(Job.agent))).all())
    for agent, m in out.items():
        dur, att = sorted(m.pop("_dur")), m.pop("_att")
        done = m["succeeded"] + m["failed"]
        m["success_rate"] = round(m["succeeded"] / done, 3) if done else None
        m["avg_seconds"] = round(sum(dur) / len(dur), 1) if dur else None
        m["p95_seconds"] = round(dur[min(len(dur) - 1, int(0.95 * len(dur)))], 1) if dur else None
        m["avg_attempts"] = round(sum(att) / len(att), 2) if att else None
        m["cost_dkk"] = round(float(costs.get(agent, 0.0)), 4)
    return out


def current_user_id(db: AsyncSession) -> int:
    uid = tenant_of(db)
    if uid is None:
        raise PermissionError("Ingen bruger")
    return uid
