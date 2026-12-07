"""4.4 Agent-virksomheden: katalog over poster, ansæt hele firmaet med ét tryk, kommandocentral og proaktiv kørsel."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.db.models import Approval, CustomAgent, Job, User
from app.db.session import get_db
from app.orchestration import learn, service
from app.services import company as C

router = APIRouter(prefix="/api/company", tags=["company"], dependencies=[Depends(require_feature("agents"))])


@router.get("/catalog")
async def catalog():
    return {"departments": C.catalog(), "groups": C.GROUPS, "autonomy": C.AUTONOMY}


class HireIn(BaseModel):
    keys: list[str] = Field(default_factory=list, max_length=60)
    autonomy: str | None = Field(default=None, pattern="^(suggest|assist|auto)$")
    name: str | None = Field(default=None, max_length=60)      # eget navn (fx "Sælger Nord") – så kan der ansættes flere af samme post


@router.post("/hire")
async def hire(body: HireIn, db: AsyncSession = Depends(get_db)):
    """Ansæt en eller flere poster fra kataloget. Direktøren bliver leder for de andre. Findes navnet, springes det over."""
    from app.api.routes.jobs import MAX_AGENTS, _sync_heartbeat
    keys = body.keys or [d.key for d in C.DEPARTMENTS]
    unknown = [k for k in keys if k not in C.BY_KEY]
    if unknown:
        raise HTTPException(400, f"Ukendt post: {', '.join(unknown)}")
    existing = {a.name.lower(): a for a in (await db.scalars(select(CustomAgent))).all()}
    if len(existing) + len(keys) > MAX_AGENTS:
        raise HTTPException(429, f"Højst {MAX_AGENTS} agenter")
    boss = next((a for a in existing.values() if (a.department or "") == "direktor"), None)
    created = []
    for k in sorted(keys, key=lambda x: 0 if x == "direktor" else 1):
        d = C.BY_KEY[k]
        name = (body.name if body.name and len(keys) == 1 else d.name).strip()
        if name.lower() in existing:
            continue
        a = CustomAgent(name=name, base_agent=d.base_agent, instructions=d.instructions, mode="best" if k in C.SMART else "",
                        icon=d.icon, role=d.role,
                        goal=d.goal, reports_to=boss.id if boss and k != "direktor" else None, budget_dkk=0.0, heartbeat=d.heartbeat,
                        department=d.key, autonomy=body.autonomy or d.autonomy, proactive=True)
        db.add(a)
        await db.flush()
        await _sync_heartbeat(db, a)
        existing[name.lower()] = a
        if k == "direktor":
            boss = a
        created.append({"id": a.id, "name": a.name, "department": k})
    if boss:      # ældre agenter uden leder kommer ind under direktøren
        for a in existing.values():
            if a.id != boss.id and a.reports_to is None:
                a.reports_to = boss.id
    await db.commit()
    return {"created": created, "count": len(created)}


@router.get("")
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Kommandocentralen: afdelinger med status, signaler, godkendelser, aktivitet og nøgletal."""
    now = datetime.now(timezone.utc)
    month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    docs = await C.load_docs(db)
    prefs = dict(user.preferences or {})
    sigs = C.signals(docs, now, frist_days=int(prefs.get("invoice_frist", 8) or 8))
    agents = []
    total_spent = 0.0
    for a in (await db.scalars(select(CustomAgent).order_by(CustomAgent.id))).all():
        d = C.BY_KEY.get(a.department or "") or C.department_of(a.role or "", a.name)
        js = (await db.scalars(select(Job).where(Job.custom_agent_id == a.id, Job.created_at >= month).order_by(Job.id.desc()))).all()
        counts: dict[str, int] = {}
        for j in js:
            counts[j.status] = counts.get(j.status, 0) + 1
        spent = await service.agent_spend_month(db, a.id)
        total_spent += spent
        busy = counts.get("running", 0) + counts.get("queued", 0)
        agents.append({"id": a.id, "name": a.name, "icon": a.icon or (d.icon if d else "🤖"), "role": a.role or "",
                       "goal": a.goal or "", "department": d.key if d else "", "group": d.group if d else "Egne",
                       "autonomy": a.autonomy or "assist", "proactive": bool(a.proactive), "reports_to": a.reports_to,
                       "mode": a.mode or "",
                       "heartbeat": a.heartbeat or "", "base_agent": a.base_agent, "budget": learn.budget_state(spent, a.budget_dkk or 0),
                       "jobs": counts, "state": "waiting" if counts.get("waiting_approval") else "busy" if busy else "idle",
                       "signals": sum(1 for s in sigs if d and C.routes_to(s, d.key, d.watches) and "*" not in d.watches),
                       "last": service.job_dict(js[0], full=False) if js else None})
    recent = (await db.scalars(select(Job).where(Job.custom_agent_id.is_not(None)).order_by(Job.id.desc()).limit(25))).all()
    names = {a["id"]: a["name"] for a in agents}
    approvals = (await db.scalars(select(Approval).where(Approval.status == "pending").order_by(Approval.id.desc()).limit(50))).all()
    today_jobs = [j for j in recent if j.created_at and j.created_at >= day]
    from app.services import teamwork as T
    since = day - timedelta(days=13)
    hist_rows = (await db.execute(select(Job.created_at, Job.status).where(Job.custom_agent_id.is_not(None), Job.created_at >= since))).all()
    history = []
    for i in range(14):
        d0 = since + timedelta(days=i)
        d1 = d0 + timedelta(days=1)
        hits = [st for ts, st in hist_rows if ts and d0 <= ts < d1]
        history.append({"date": d0.date().isoformat(), "jobs": len(hits), "done": sum(1 for st in hits if st == "succeeded")})
    hired = {a["department"] for a in agents}
    return {
        "agents": agents, "tree": learn.org_tree(agents), "signals": sigs,
        "activity": [{**service.job_dict(j, full=False), "agent_name": names.get(j.custom_agent_id, j.agent)} for j in recent],
        "approvals": [{"id": x.id, "agent": x.agent, "tool": x.tool, "summary": x.summary, "reason": x.reason, "risk": x.risk,
                       "created_at": x.created_at} for x in approvals],
        "kpi": {"agents": len(agents), "busy": sum(1 for a in agents if a["state"] == "busy"), "waiting": len(approvals),
                "jobs_today": len(today_jobs), "done_month": sum(a["jobs"].get("succeeded", 0) for a in agents),
                "spent_month_dkk": round(total_spent, 2), "signals": len(sigs),
                "auto_today": await C.auto_sent_today(db, user.id, now)},
        "vacant": [{"key": d.key, "name": d.name, "icon": d.icon, "group": d.group} for d in C.DEPARTMENTS if d.key not in hired],
        "settings": {"paused": bool(prefs.get("company_paused")), "trusted": prefs.get("company_trusted") or [],
                     "invoice_frist": int(prefs.get("invoice_frist", 8) or 8), "auto_cap": C.AUTO_DAILY_CAP},
        "last_wake": (prefs.get("company") or {}).get("at"),
        "groups": C.GROUPS,
        "board": await T.board_items(db, 30),
        "brain": await _brain(db),
        "history": history,
    }


class SettingsIn(BaseModel):
    paused: bool | None = None
    trusted: list[str] | None = Field(default=None, max_length=300)
    invoice_frist: int | None = Field(default=None, ge=1, le=90)


@router.put("/settings")
async def settings(body: SettingsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, user.id)
    prefs = dict(u.preferences or {})
    if body.paused is not None:
        prefs["company_paused"] = body.paused
    if body.trusted is not None:
        prefs["company_trusted"] = sorted({str(x).strip().lower()[:200] for x in body.trusted if str(x).strip()})
    if body.invoice_frist is not None:
        prefs["invoice_frist"] = body.invoice_frist
    u.preferences = prefs
    await db.commit()
    return {"ok": True, "paused": bool(prefs.get("company_paused")), "trusted": prefs.get("company_trusted") or []}


@router.post("/wake")
async def wake(user: User = Depends(current_user)):
    """Kør den proaktive runde nu (ellers sker det hvert hjerteslag). Opgaverne køres derefter én ad gangen."""
    r = await C.wake_user(user.id, datetime.now(timezone.utc))
    return r


@router.post("/run-next")
async def run_next(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Kør den ældste opgave i agent-firmaets kø med det samme (i stedet for at vente på næste hjerteslag)."""
    j = await db.scalar(select(Job).where(Job.status == "queued", Job.custom_agent_id.is_not(None)).order_by(Job.id).limit(1))
    if not j:
        return {"ran": None}
    done = await service.run_job(user.id, j.id)
    return {"ran": done.id, "status": done.status}


class BoardIn(BaseModel):
    text: str = Field(min_length=1, max_length=1200)
    kind: str = Field(default="decision", pattern="^(decision|note|question)$")


@router.post("/board")
async def board_post(body: BoardIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """René skriver på tavlen (fx en beslutning) – agenterne læser den ved næste tjek-ind."""
    from app.services import teamwork as T
    item = await T.post(db, "René", body.text, body.kind, None, "🧑")
    await db.commit()
    return item


@router.get("/agents/{agent_id}")
async def agent_detail(agent_id: int, db: AsyncSession = Depends(get_db)):
    """Én agent: profil, de seneste opgaver med trin og resultater, og dens indlæg på tavlen."""
    from app.services import teamwork as T
    a = await db.get(CustomAgent, agent_id)
    if a is None:
        raise HTTPException(404, "Findes ikke")
    js = (await db.scalars(select(Job).where(Job.custom_agent_id == agent_id).order_by(Job.id.desc()).limit(15))).all()
    d = C.BY_KEY.get(a.department or "") or C.department_of(a.role or "", a.name)
    return {"id": a.id, "name": a.name, "icon": a.icon or (d.icon if d else "🤖"), "role": a.role, "goal": a.goal,
            "instructions": a.instructions, "department": d.key if d else "", "autonomy": a.autonomy, "proactive": a.proactive,
            "heartbeat": a.heartbeat, "base_agent": a.base_agent,
            "jobs": [service.job_dict(j, full=True) for j in js],
            "board": [b for b in await T.board_items(db, 100) if b.get("agent") == a.name][:15]}


async def _brain(db) -> dict:
    """Hvilken model tænker de "kloge" agenter med lige nu? (stærkeste tilgængelige cloudmodel)"""
    from app.llm.registry import registry
    try:
        specs = await registry.specs(db)
        avail = await registry.available(specs)
    except Exception:  # noqa: BLE001
        return {"model": "", "claude": False}
    cloud = sorted([s for s in specs if not s.is_local and f"{s.provider}:{s.model}" in avail],
                   key=lambda s: s.cost_in + s.cost_out, reverse=True)
    top = cloud[0] if cloud else None
    name = ("Claude Sonnet" if top and top.provider == "anthropic" else
            (top.model.split("/")[-1] if top else ""))
    return {"model": name, "claude": bool(top and top.provider == "anthropic")}
