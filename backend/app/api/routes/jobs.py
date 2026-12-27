"""Persistente agent-opgaver (trin 4) og agent-registret med grænser og rigtige metrikker."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.definitions import AGENTS
from app.api.deps import current_user, require_feature
from app.db.models import AgentSetting, Approval, Assistant, CustomAgent, Job, User
from app.llm.router import MODES, normalize_mode
from app.db.session import get_db
from app.orchestration import service
from app.orchestration import states as S
from app.orchestration.engine import reset_for_retry
from app.services.assistant import load_policy

router = APIRouter(prefix="/api", tags=["jobs"], dependencies=[Depends(require_feature("agents"))])
MAX_AGENTS = 500          # "uden grænser" i praksis – loftet beskytter kun mod løbske løkker


class JobIn(BaseModel):
    goal: str = Field(min_length=1, max_length=8000)
    agent: str = ""
    custom_agent_id: int | None = None
    run: bool = True
    qa: bool | None = None


async def _check_agent(db: AsyncSession, agent: str) -> service.Limits:
    if agent == "plan":                                  # en plan bruger de server-agenter, brugeren har slået til
        return service.Limits(True, 0, 240, 2, False)
    if agent not in AGENTS:
        raise HTTPException(400, f"Ukendt agent: {agent}")
    if agent in (await load_policy(db)).disabled_agents:
        raise HTTPException(403, "Agenten er slået fra af administratoren")
    lim = await service.limits_for(db, agent)
    if not lim.enabled:
        raise HTTPException(403, "Du har slået agenten fra")
    return lim


async def _get(db: AsyncSession, jid: int) -> Job:
    j = await db.get(Job, jid)
    if not j:
        raise HTTPException(404, "Opgaven findes ikke")
    return j


@router.post("/jobs")
async def create_job(body: JobIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    agent = body.agent
    if body.custom_agent_id is not None:
        ca = await db.get(CustomAgent, body.custom_agent_id)
        if not ca:
            raise HTTPException(404, "Agenten findes ikke")
        agent = ca.base_agent
        try:
            await service.check_budget(db, ca.id)
        except service.BudgetExceeded as e:
            raise HTTPException(402, str(e)) from e
    if not agent:
        raise HTTPException(400, "Vælg en agent")
    lim = await _check_agent(db, agent)
    j = Job(goal=body.goal.strip(), agent=agent, timeout_s=lim.timeout_s, max_attempts=lim.max_attempts,
            qa=lim.qa if body.qa is None else body.qa, steps=[], log=[], pending_approvals=[],
            custom_agent_id=body.custom_agent_id, guidance=[], guidance_applied=0)
    db.add(j)
    await db.commit()
    if not body.run:
        return service.job_dict(j)
    return service.job_dict(await service.run_job(user.id, j.id))


@router.get("/jobs")
async def list_jobs(status: str | None = None, custom_agent_id: int | None = None, team: bool = False,
                    db: AsyncSession = Depends(get_db)):
    await service.recover_stale(db)
    stmt = select(Job).order_by(Job.id.desc()).limit(100)
    if status:
        stmt = stmt.where(Job.status == status)
    if custom_agent_id is not None:
        stmt = stmt.where(Job.custom_agent_id == custom_agent_id)
    elif team:
        stmt = stmt.where(Job.custom_agent_id.is_not(None))
    return [service.job_dict(j, full=False) for j in (await db.scalars(stmt)).all()]


@router.get("/jobs/live")
async def live_jobs(v: str = "", db: AsyncSession = Depends(get_db)):
    """Live-overblik: åbne opgaver, de senest afsluttede, model og hvem der gav opgaven videre.

    v = den version, appen allerede har. Er intet ændret, svares der kun {"unchanged": true} – så appen kan spørge ofte.
    Kun brugerens egne jobs (dataisolationen i sessionen gælder som for alle andre job-kald).
    """
    from app.db.models import UsageRecord
    from app.orchestration import live
    await service.recover_stale(db)
    rows = (await db.scalars(select(Job).order_by(Job.id.desc()).limit(100))).all()
    open_ids = [j.id for j in rows if j.status in live.OPEN]
    models: dict[int, str] = {}
    if open_ids:
        used = await db.execute(select(UsageRecord.job_id, UsageRecord.provider, UsageRecord.model)
                                .where(UsageRecord.job_id.in_(open_ids)).order_by(UsageRecord.id.desc()).limit(400))
        for jid, provider, model in used.all():
            models.setdefault(jid, f"{provider}:{model}")          # nyeste kald pr. opgave
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import func
    usage: dict[int, dict] = {}
    if open_ids:
        per = await db.execute(select(UsageRecord.job_id, func.count(),
                                      func.coalesce(func.sum(UsageRecord.tokens_in + UsageRecord.tokens_out), 0))
                               .where(UsageRecord.job_id.in_(open_ids)).group_by(UsageRecord.job_id))
        usage = {jid: {"calls": n, "tokens": int(tok)} for jid, n, tok in per.all()}
    # Forbrug pr. model det seneste døgn (alle modelkald på serveren – agenter, research, baggrundsjob)
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    day = await db.execute(select(UsageRecord.provider, UsageRecord.model, func.count(),
                                  func.coalesce(func.sum(UsageRecord.tokens_in), 0), func.coalesce(func.sum(UsageRecord.tokens_out), 0))
                           .where(UsageRecord.ts >= since).group_by(UsageRecord.provider, UsageRecord.model))
    names = {a.id: a.name for a in (await db.scalars(select(CustomAgent))).all()}
    from app.services.teamwork import board_items
    try:
        board = await board_items(db, 10)
    except Exception:  # noqa: BLE001 – tavlen er en bonus
        board = []
    # Startede/afsluttede tider for kort og nøgletal (uden trin og log – listen her er let)
    snap = live.snapshot(rows, names=names, models=models, usage=usage, day=live.usage_rows(day.all()), board=board,
                         now=datetime.now(timezone.utc))
    if v and v == snap["version"]:
        return {"unchanged": True, "version": v}
    return snap


class PlanIn(BaseModel):
    goal: str = Field(min_length=5, max_length=8000)
    device: bool = False          # startet fra appen: trin i appens egne data må gå til appen (blandet plan)


class DeviceStepIn(BaseModel):
    step: str = Field(min_length=1, max_length=20)
    device: str = Field(min_length=1, max_length=60)   # enhedens eget id, så to enheder ikke udfører samme trin
    claim: bool = False
    ok: bool = False
    result: str = Field("", max_length=20000)


@router.post("/plans")
async def create_plan(body: PlanIn, db: AsyncSession = Depends(get_db)):
    """En opgave med flere trin, som serveren planlægger og fører igennem – også når appen er lukket.
    Selve arbejdet sker, når planen skubbes: POST /api/jobs/{id}/advance (appen) eller hjerteslaget."""
    from app.orchestration import plans
    j = plans.new_plan(body.goal, device=body.device)
    db.add(j)
    await db.commit()
    return service.job_dict(j)


@router.post("/jobs/{jid}/advance")
async def advance_plan(jid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Skub en plan: planlæg, start de trin der er klar, kør højst ét af dem, og skriv svaret når alt er færdigt.
    Appen kalder det igen og igen, mens den er åben. → {"job": …, "ran": id på kørt trin eller null}"""
    from app.orchestration import plans
    j = await _get(db, jid)
    if not plans.is_plan(j):
        raise HTTPException(400, "Opgaven er ikke en plan")
    await db.commit()                                    # slip læsningen, før plan-motoren låser rækken
    job, ran = await plans.pump(user.id, jid)
    return {"job": service.job_dict(job), "ran": ran}


@router.post("/plans/{jid}/device-step")
async def plan_device_step(jid: int, body: DeviceStepIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Appen udfører et trin i en blandet plan: først claim=true (gør krav på det), så resultatet (ok + result).
    409, hvis trinnet ikke venter på appen (fx allerede udført af en anden enhed, eller planen er stoppet)."""
    from app.orchestration import plans
    j = await _get(db, jid)
    if not plans.is_plan(j):
        raise HTTPException(400, "Opgaven er ikke en plan")
    await db.commit()
    job, accepted = await plans.device_step(user.id, jid, body.step, body.device, claim=body.claim, ok=body.ok, text=body.result)
    if not accepted:
        raise HTTPException(409, "Trinnet venter ikke på appen")
    return {"job": service.job_dict(job)}


class AssignIn(BaseModel):
    custom_agent_id: int


@router.post("/jobs/{jid}/assign")
async def assign_job(jid: int, body: AssignIn, db: AsyncSession = Depends(get_db)):
    """Flyt en opgave i kø til en anden af dine agenter (træk og slip på opgavetavlen)."""
    j = await _get(db, jid)
    if j.status != "queued":
        raise HTTPException(409, "Kun opgaver i kø kan flyttes")
    ca = await db.get(CustomAgent, body.custom_agent_id)
    if not ca:
        raise HTTPException(404, "Agenten findes ikke")
    try:
        await service.check_budget(db, ca.id)
    except service.BudgetExceeded as e:
        raise HTTPException(402, str(e)) from e
    j.custom_agent_id, j.agent = ca.id, ca.base_agent
    from datetime import datetime, timezone
    j.log = [*(j.log or []), {"at": datetime.now(timezone.utc).isoformat(), "from": "queued", "to": "queued", "note": f"flyttet til {ca.name}"}]
    await db.commit()
    return service.job_dict(j, full=False)


@router.get("/jobs/{jid}")
async def get_job(jid: int, db: AsyncSession = Depends(get_db)):
    await service.recover_stale(db)
    j = await _get(db, jid)
    return {**service.job_dict(j), "usage": await service.job_usage(db, jid)}


@router.post("/jobs/{jid}/cancel")
async def cancel_job(jid: int, db: AsyncSession = Depends(get_db)):
    j = await _get(db, jid)
    if j.status in S.TERMINAL:
        raise HTTPException(409, "Opgaven er allerede afsluttet")
    if j.agent == "plan" and j.status in (S.QUEUED, S.WAITING_STEPS):   # en plan stoppes med alle sine trin
        from app.orchestration import plans
        j.cancel_requested = True
        await db.commit()
        return service.job_dict(await plans.advance(service.current_user_id(db), jid))
    if j.status in (S.QUEUED, S.WAITING_APPROVAL):   # ingen proces arbejder på den – afslut med det samme
        rec = service.to_record(j)
        S.check_transition(rec.status, S.CANCELLED)
        rec.log.append({"from": rec.status, "to": S.CANCELLED, "note": "annulleret af brugeren"})
        rec.status = S.CANCELLED
        service.apply(rec, j)
    j.cancel_requested = True                          # en kørende proces ser flaget før næste trin
    await db.commit()
    return service.job_dict(j)


class SteerIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@router.post("/jobs/{jid}/steer")
async def steer_job(jid: int, body: SteerIn, db: AsyncSession = Depends(get_db)):
    """Giv en kørende (eller ventende) opgave en ny instruks. Agenten får den før sit næste trin."""
    j = await _get(db, jid)
    if j.status in S.TERMINAL:
        raise HTTPException(409, "Opgaven er afsluttet – start en ny i stedet")
    from datetime import datetime, timezone
    items = list(j.guidance or [])
    if len(items) >= 20:
        raise HTTPException(429, "Højst 20 instrukser pr. opgave")
    items.append({"at": datetime.now(timezone.utc).isoformat(), "text": body.text.strip()})
    j.guidance = items
    await db.commit()
    return {**service.job_dict(j), "pending_guidance": len(items) - (j.guidance_applied or 0)}


@router.post("/jobs/{jid}/retry")
async def retry_job(jid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    j = await _get(db, jid)
    await _check_agent(db, j.agent)
    rec = service.to_record(j)
    try:
        reset_for_retry(rec)
    except S.InvalidTransition as e:
        raise HTTPException(409, str(e)) from None
    service.apply(rec, j)
    j.cancel_requested, j.steps, j.result, j.pending_approvals = False, [], "", []
    await db.commit()
    return service.job_dict(await service.run_job(user.id, j.id))


@router.post("/jobs/{jid}/run")
async def run_queued(jid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Starter et job der står i kø (fx oprettet med run=false eller genoptaget efter en afbrydelse)."""
    await service.recover_stale(db)
    j = await _get(db, jid)
    if j.status != S.QUEUED:
        raise HTTPException(409, f"Kun opgaver i kø kan startes (status: {j.status})")
    await _check_agent(db, j.agent)
    return service.job_dict(await service.run_job(user.id, j.id))


@router.post("/jobs/{jid}/pause")
async def pause_job(jid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Sæt en opgave på pause. I kø eller en plan → med det samme. Arbejder den → efter det aktuelle trin."""
    from datetime import datetime, timezone
    j = await _get(db, jid)
    if j.status not in S.PAUSABLE:
        raise HTTPException(409, "Kun opgaver i gang eller i kø kan sættes på pause")
    j.guidance = [*(j.guidance or []), {"at": datetime.now(timezone.utc).isoformat(), service.PAUSE_MARK: True}]
    if j.agent == "plan" and j.status not in (S.QUEUED, S.WAITING_STEPS):
        raise HTTPException(409, "Planen planlægger eller samler svaret lige nu – prøv igen om et øjeblik")
    if j.agent == "plan":
        await db.commit()
        from app.orchestration import plans
        return service.job_dict(await plans.pause(user.id, jid))
    if j.status == S.QUEUED:                             # ingen proces arbejder på den
        rec = service.to_record(j)
        S.check_transition(rec.status, S.PAUSED)
        rec.log.append({"from": rec.status, "to": S.PAUSED, "note": "sat på pause af brugeren"})
        rec.status = S.PAUSED
        service.apply(rec, j)
    else:
        j.cancel_requested = True                         # den kørende proces ser flaget før næste trin og pauser
    await db.commit()
    return service.job_dict(j)


@router.post("/jobs/{jid}/continue")
async def continue_job(jid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Fortsæt en opgave, der er sat på pause. Det, der allerede er gjort, bevares."""
    from datetime import datetime, timezone
    j = await _get(db, jid)
    if j.status != S.PAUSED:
        raise HTTPException(409, "Opgaven er ikke sat på pause")
    await _check_agent(db, j.agent)
    rec = service.to_record(j)
    S.check_transition(rec.status, S.QUEUED)
    rec.log.append({"from": rec.status, "to": S.QUEUED, "note": "fortsat af brugeren"})
    rec.status, rec.attempts, rec.finished_at = S.QUEUED, 0, None
    service.apply(rec, j)
    j.cancel_requested = False
    j.guidance = [*(j.guidance or []), {"at": datetime.now(timezone.utc).isoformat(), service.PAUSE_MARK: False}]
    await db.commit()
    if j.agent == "plan":                                 # planen fortsætter, hvor den slap (dens trin er bevaret)
        return service.job_dict(await plans_resume(user.id, jid))
    return service.job_dict(await service.run_job(user.id, j.id))


async def plans_resume(user_id: int, jid: int):
    from app.orchestration import plans
    return await plans.advance(user_id, jid)


@router.post("/jobs/{jid}/resume")
async def resume_after_approval(jid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Fortsætter et job, når alle de handlinger det ventede på, er godkendt eller afvist."""
    j = await _get(db, jid)
    if j.status != S.WAITING_APPROVAL:
        raise HTTPException(409, "Opgaven venter ikke på godkendelse")
    ids = list(j.pending_approvals or [])
    rows = (await db.scalars(select(Approval).where(Approval.id.in_(ids)))).all() if ids else []
    if any(a.status == "pending" for a in rows):
        raise HTTPException(409, "Der er stadig handlinger der venter på din beslutning")
    feedback = await service.approval_feedback(db, ids)
    rec = service.to_record(j)
    S.check_transition(rec.status, S.QUEUED)
    rec.log.append({"from": rec.status, "to": S.QUEUED, "note": "godkendelser behandlet"})
    rec.status, rec.pending_approvals = S.QUEUED, []
    service.apply(rec, j)
    await db.commit()
    return service.job_dict(await service.run_job(user.id, j.id, feedback))


# ------------------------------------------------------------------ agent-registret
class AgentSettingIn(BaseModel):
    enabled: bool | None = None
    max_steps: int | None = Field(default=None, ge=1, le=service.CAP_STEPS)
    timeout_s: int | None = Field(default=None, ge=5, le=service.CAP_TIMEOUT)
    max_attempts: int | None = Field(default=None, ge=1, le=service.CAP_ATTEMPTS)
    qa: bool | None = None


@router.get("/agent-registry")
async def agent_registry(db: AsyncSession = Depends(get_db)):
    policy = await load_policy(db)
    stats = await service.metrics(db)
    out = []
    for a in AGENTS.values():
        lim = await service.limits_for(db, a.key)
        out.append({"key": a.key, "name": a.name, "description": a.description, "icon": a.icon, "tools": a.tools,
                    "tier": a.tier, "platform_enabled": a.key not in policy.disabled_agents, "limits": lim.as_dict(),
                    "caps": {"max_steps": service.CAP_STEPS, "timeout_s": service.CAP_TIMEOUT,
                             "max_attempts": service.CAP_ATTEMPTS},
                    "metrics": stats.get(a.key)})
    return out


@router.put("/agent-registry/{key}")
async def update_agent_setting(key: str, body: AgentSettingIn, db: AsyncSession = Depends(get_db)):
    if key not in AGENTS:
        raise HTTPException(404, "Ukendt agent")
    row = await db.scalar(select(AgentSetting).where(AgentSetting.agent == key))
    if not row:
        row = AgentSetting(agent=key)
        db.add(row)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(row, k, v)
    await db.commit()
    return (await service.limits_for(db, key)).as_dict()


# ------------------------------------------------------------------ navngivne agenter og tilstande
class CustomAgentIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    base_agent: str
    instructions: str = Field(default="", max_length=6000)
    mode: str = ""
    icon: str = Field(default="", max_length=16)
    # agent-firma (paperclip-mønstret)
    role: str = Field(default="", max_length=80)
    goal: str = Field(default="", max_length=2000)
    reports_to: int | None = None
    budget_dkk: float = Field(default=0, ge=0, le=100000)
    heartbeat: str = Field(default="", max_length=60)
    # 4.4 agent-virksomhed
    department: str = Field(default="", max_length=40)
    autonomy: str = Field(default="assist", pattern="^(suggest|assist|auto)$")
    proactive: bool = True


def _ca(a: CustomAgent) -> dict:
    return {"id": a.id, "name": a.name, "base_agent": a.base_agent, "instructions": a.instructions, "mode": a.mode,
            "icon": a.icon, "created_at": a.created_at, "role": a.role or "", "goal": a.goal or "", "reports_to": a.reports_to,
            "budget_dkk": a.budget_dkk or 0, "heartbeat": a.heartbeat or "", "department": a.department or "",
            "autonomy": a.autonomy or "assist", "proactive": bool(a.proactive) if a.proactive is not None else True}


def _check_custom(body: CustomAgentIn) -> None:
    if body.base_agent not in AGENTS:
        raise HTTPException(400, f"Ukendt agent: {body.base_agent}")
    if body.mode and body.mode not in MODES:
        raise HTTPException(400, "Ukendt tilstand")
    if body.heartbeat:
        from app.services.automation import validate_cron
        try:
            validate_cron(body.heartbeat)
        except ValueError as e:
            raise HTTPException(400, f"Tjek-ind: {e}") from e


async def _sync_heartbeat(db: AsyncSession, a: CustomAgent) -> None:
    """Fast tjek-ind = en rutine der kører agenten med dens mål. Fjernes når tjek-ind slås fra."""
    from app.db.models import Automation
    rows = [x for x in (await db.scalars(select(Automation).where(Automation.kind == "agent_job"))).all()
            if (x.config or {}).get("team_member") == a.id]
    if not a.heartbeat:
        for x in rows:
            await db.delete(x)
        return
    goal = (f"Tjek-ind som {a.role or a.name}. Dit mål: {a.goal or a.instructions[:300]}\n"
            "Se på hvad der er sket siden sidst, gør det vigtigste næste skridt, og skriv kort hvad du gjorde og hvad du foreslår.")
    cfg = {"team_member": a.id, "custom_agent_id": a.id, "goal": goal}
    if rows:
        rows[0].cron, rows[0].config, rows[0].name, rows[0].enabled = a.heartbeat, cfg, f"Tjek-ind: {a.name}", True
        for x in rows[1:]:
            await db.delete(x)
    else:
        db.add(Automation(name=f"Tjek-ind: {a.name}", kind="agent_job", cron=a.heartbeat, config=cfg, enabled=True))


@router.get("/custom-agents")
async def list_custom_agents(db: AsyncSession = Depends(get_db)):
    return [_ca(a) for a in (await db.scalars(select(CustomAgent).order_by(CustomAgent.name))).all()]


@router.post("/custom-agents")
async def create_custom_agent(body: CustomAgentIn, db: AsyncSession = Depends(get_db)):
    _check_custom(body)
    if await db.scalar(select(CustomAgent).where(CustomAgent.name == body.name.strip())):
        raise HTTPException(409, "Du har allerede en agent med det navn")
    if len((await db.scalars(select(CustomAgent.id))).all()) >= MAX_AGENTS:
        raise HTTPException(429, f"Højst {MAX_AGENTS} egne agenter")
    if body.reports_to is not None and not await db.get(CustomAgent, body.reports_to):
        raise HTTPException(400, "Lederen findes ikke")
    a = CustomAgent(**{**body.model_dump(), "name": body.name.strip()})
    db.add(a)
    await db.flush()
    await _sync_heartbeat(db, a)
    await db.commit()
    return _ca(a)


@router.put("/custom-agents/{aid}")
async def update_custom_agent(aid: int, body: CustomAgentIn, db: AsyncSession = Depends(get_db)):
    _check_custom(body)
    a = await db.get(CustomAgent, aid)
    if not a:
        raise HTTPException(404, "Agenten findes ikke")
    if body.reports_to is not None and (body.reports_to == aid or not await db.get(CustomAgent, body.reports_to)):
        raise HTTPException(400, "Ugyldig leder")
    for k, v in body.model_dump().items():
        setattr(a, k, v.strip() if k == "name" else v)
    await _sync_heartbeat(db, a)
    await db.commit()
    return _ca(a)


@router.delete("/custom-agents/{aid}")
async def delete_custom_agent(aid: int, db: AsyncSession = Depends(get_db)):
    a = await db.get(CustomAgent, aid)
    if a:
        a.heartbeat = ""
        await _sync_heartbeat(db, a)
        for sub in (await db.scalars(select(CustomAgent).where(CustomAgent.reports_to == aid))).all():
            sub.reports_to = a.reports_to                 # medarbejderne rykker op til næste leder
        await db.delete(a)
        await db.commit()
    return {"ok": True}


@router.get("/team")
async def team(db: AsyncSession = Depends(get_db)):
    """Agent-firmaet: organisationsdiagram, nøgletal pr. agent (denne måned), opgavetavle og aktivitet."""
    from datetime import datetime, timezone
    from app.orchestration import learn
    await service.recover_stale(db)
    start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    agents = (await db.scalars(select(CustomAgent).order_by(CustomAgent.name))).all()
    names = {a.id: a.name for a in agents}
    month = (await db.scalars(select(Job).where(Job.custom_agent_id.is_not(None), Job.created_at >= start))).all()
    members = []
    for a in agents:
        jobs = sorted((j for j in month if j.custom_agent_id == a.id), key=lambda j: j.id, reverse=True)
        counts: dict[str, int] = {}
        for j in jobs:
            counts[j.status] = counts.get(j.status, 0) + 1
        spent = await service.agent_spend_month(db, a.id)
        members.append({**_ca(a), "budget": learn.budget_state(spent, a.budget_dkk or 0), "jobs": counts,
                        "stats": learn.member_stats(jobs), "last": service.job_dict(jobs[0], full=False) if jobs else None})
    board = (await db.scalars(select(Job).where(Job.custom_agent_id.is_not(None)).order_by(Job.id.desc()).limit(60))).all()
    return {"members": members, "tree": learn.org_tree(members),
            "board": [{**service.job_dict(j, full=False), "member": names.get(j.custom_agent_id, "")} for j in board],
            "activity": learn.activity([(names.get(j.custom_agent_id, ""), j.id, j.goal, j.log or []) for j in board])[:25],
            "totals": learn.team_totals(members)}


class ModeIn(BaseModel):
    mode: str


@router.get("/mode")
async def get_mode(db: AsyncSession = Depends(get_db)):
    a = await db.scalar(select(Assistant).limit(1))
    return {"mode": normalize_mode((a.model_prefs or {}).get("mode") if a else None), "modes": MODES}


@router.put("/mode")
async def set_mode(body: ModeIn, db: AsyncSession = Depends(get_db)):
    if body.mode not in MODES:
        raise HTTPException(400, "Ukendt tilstand")
    a = await db.scalar(select(Assistant).limit(1))
    if not a:
        a = Assistant()
        db.add(a)
    a.model_prefs = {**(a.model_prefs or {}), "mode": body.mode}
    await db.commit()
    return {"mode": body.mode, "modes": MODES}


# ------------------------------------------------------------------ GitHub-spejder
@router.get("/scout")
async def scout_now(topics: str = "", min_stars: int = 200, db: AsyncSession = Depends(get_db)):
    """Forslag til projekter der kan gøre Jarvis bedre. Cache 6 timer, så det er gratis at åbne igen."""
    from app.services import scout
    from app.services.automation import _github_token
    tl = [t for t in topics.split(",") if t.strip()] or None
    items = await scout.search(tl, token=await _github_token(db), min_stars=max(10, min(min_stars, 100000)), limit=20)
    return {"topics": tl or scout.DEFAULT_TOPICS, "items": items}



# ------------------------------------------------------------------ websøgning til chatten
@router.get("/search")
async def web_search(q: str, lang: str = "da"):
    """Søg på nettet med kilder (SearXNG/Brave hvis sat op, ellers Groq Compound med Groq-nøglen)."""
    from app.tools import web
    q = q.strip()[:500]
    if len(q) < 2:
        raise HTTPException(400, "Skriv hvad der skal søges efter")
    try:
        return await web.groq_search(q, lang)
    except Exception as e:  # noqa: BLE001
        try:
            hits = await web.search(q, 8, lang)
            return {"answer": "", "sources": hits}
        except Exception:  # noqa: BLE001
            raise HTTPException(502, f"Søgningen virkede ikke lige nu: {str(e)[:200]}") from None


@router.get("/search/page")
async def read_page(url: str):
    """Læs teksten på én offentlig side (eller PDF), så mål og data kan findes i selve kilden. Interne adresser afvises af web.fetch."""
    from app.tools import web
    url = url.strip()
    if len(url) > 2000 or not url.lower().startswith(("https://", "http://")):
        raise HTTPException(400, "Adressen er ugyldig")
    try:
        p = await web.fetch(url, 60000, "never")
    except Exception as e:  # noqa: BLE001 – en side, der ikke kan læses, må ikke stoppe opslaget
        raise HTTPException(502, f"Siden kunne ikke læses: {str(e)[:160]}") from None
    return {"url": p["url"], "title": p["title"], "text": p["text"]}
