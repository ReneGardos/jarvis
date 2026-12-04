"""Persistente agent-opgaver (trin 4) og agent-registret med grænser og rigtige metrikker."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.definitions import AGENTS
from app.api.deps import current_user
from app.db.models import AgentSetting, Approval, Job, User
from app.db.session import get_db
from app.orchestration import service
from app.orchestration import states as S
from app.orchestration.engine import reset_for_retry
from app.services.assistant import load_policy

router = APIRouter(prefix="/api", tags=["jobs"], dependencies=[Depends(current_user)])


class JobIn(BaseModel):
    goal: str = Field(min_length=1, max_length=8000)
    agent: str
    run: bool = True
    qa: bool | None = None


async def _check_agent(db: AsyncSession, agent: str) -> service.Limits:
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
    lim = await _check_agent(db, body.agent)
    j = Job(goal=body.goal.strip(), agent=body.agent, timeout_s=lim.timeout_s, max_attempts=lim.max_attempts,
            qa=lim.qa if body.qa is None else body.qa, steps=[], log=[], pending_approvals=[])
    db.add(j)
    await db.commit()
    if not body.run:
        return service.job_dict(j)
    return service.job_dict(await service.run_job(user.id, j.id))


@router.get("/jobs")
async def list_jobs(status: str | None = None, db: AsyncSession = Depends(get_db)):
    await service.recover_stale(db)
    stmt = select(Job).order_by(Job.id.desc()).limit(100)
    if status:
        stmt = stmt.where(Job.status == status)
    return [service.job_dict(j, full=False) for j in (await db.scalars(stmt)).all()]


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
    if j.status in (S.QUEUED, S.WAITING_APPROVAL):   # ingen proces arbejder på den – afslut med det samme
        rec = service.to_record(j)
        S.check_transition(rec.status, S.CANCELLED)
        rec.log.append({"from": rec.status, "to": S.CANCELLED, "note": "annulleret af brugeren"})
        rec.status = S.CANCELLED
        service.apply(rec, j)
    j.cancel_requested = True                          # en kørende proces ser flaget før næste trin
    await db.commit()
    return service.job_dict(j)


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
