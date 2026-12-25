"""Koblingen mellem JARVIS' opgavemotor og virksomhederne. Motoren (orchestration/) kalder ind her få steder:

* `load`      – hører opgaven til en virksomhed? Så låses arbejdssessionen til den, og nødstoppet tjekkes.
* `plan_setup`– direktørens agenter og instruktion, når en plan hører til en virksomhed.
* `child`     – et trin arver planens virksomhed og kampagne. Modellen har ingen indflydelse på det (SM-2).
"""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select

from app.marketing import core
from app.marketing import policy as POL
from app.marketing.agents import PLANNABLE
from app.marketing.models import MkBusiness, MkCampaign, MkTask
from app.marketing.scope import ALL, business_session, set_business

MAX_STEPS = 10


@dataclass
class Binding:
    business_id: int
    campaign_id: int | None
    context: str
    level: int


async def _task(db, job_id: int) -> MkTask | None:
    set_business(db, ALL)
    try:
        return await db.scalar(select(MkTask).where(MkTask.job_id == job_id))
    finally:
        set_business(db, None)


async def load(db, user_id: int, job_id: int) -> Binding | None:
    t = await _task(db, job_id)
    if t is None:
        return None
    set_business(db, t.business_id)
    b = await POL.ensure_running(db, user_id, t.business_id)
    camp = await db.get(MkCampaign, t.campaign_id) if t.campaign_id else None
    db.info["mk_campaign"], db.info["mk_job"] = t.campaign_id, job_id
    return Binding(b.id, t.campaign_id, await core.context(db, b, camp), b.level)


def marker(job) -> dict | None:
    return (job.review or {}).get("mk") if job is not None else None


async def plan_setup(db, job, agents_for) -> tuple[dict[str, str], str] | None:
    """→ ({agent: beskrivelse}, ekstra instruktion) for en marketingplan, ellers None."""
    m = marker(job)
    if not m:
        return None
    set_business(db, m["business_id"])
    b = await POL.ensure_running(db, job.user_id, m["business_id"])
    camp = await db.get(MkCampaign, m["campaign_id"]) if m.get("campaign_id") else None
    agents = await agents_for(PLANNABLE)
    return agents, (
        "Du er AI Marketing Director i SUCCESS MARKETING. Vælg de specialister, opgaven kræver, og lad uafhængige trin køre samtidig. "
        "Når der laves tekster eller opslag, der skal ud af huset, skal et trin med mk_brand gennemgå dem bagefter. Lav aldrig et trin om en anden "
        "virksomhed. Et enkelt spørgsmål er ét trin.\n\n" + await core.context(db, b, camp))


async def _web_based(db, parent, step: dict) -> bool:
    from app.db.models import Job
    from app.tools.builtin import registry
    ids = [s["job_id"] for s in parent.steps or [] if s["id"] in (step.get("depends") or []) and s.get("job_id")]
    for j in (await db.scalars(select(Job).where(Job.id.in_(ids or [0])))).all():
        if any(isinstance(x, dict) and x.get("tainted") for x in j.log or []):
            return True
        if any((t := registry.tools.get(s.get("tool", ""))) and t.taints and s.get("ok") for s in j.steps or []):
            return True
    return False


async def child(db, parent, job, step: dict) -> None:
    m = marker(parent)
    if not m:
        return
    if await _web_based(db, parent, step):               # "bygger på nettet" følger med til de trin, der bruger resultatet
        job.log = [*(job.log or []), {"at": core.now().isoformat(), "tainted": True, "note": "bygger på materiale fra nettet"}]
    set_business(db, m["business_id"])
    db.add(MkTask(job_id=job.id, parent_job_id=parent.id, campaign_id=m.get("campaign_id"), agent=job.agent, title=step["task"][:300]))
    await db.flush()


async def stopped(user_id: int, job) -> bool:
    from app.db.session import SessionLocal
    m = marker(job)
    async with business_session(SessionLocal, user_id, m["business_id"]) as db:
        try:
            await POL.ensure_running(db, user_id, m["business_id"])
        except (POL.Stopped, LookupError):
            return True
    return False


async def finished(user_id: int, job) -> None:
    """En marketingplan er slut: opdatér kampagnen, dagsplanens punkt og giv besked."""
    m = marker(job)
    if not m:
        return
    from app.db.session import SessionLocal
    from app.marketing import campaigns, director, schedule
    from app.services.notify import notify
    async with business_session(SessionLocal, user_id, m["business_id"]) as db:
        b = await db.get(MkBusiness, m["business_id"])
        if m.get("campaign_id"):
            await campaigns.on_plan_finished(db, m["campaign_id"], job)
        await schedule.on_plan_finished(db, job)
        await db.commit()
        try:
            again = await director.corrections(db, user_id, job)
        except POL.Stopped:
            again = None
        if again is None and not m.get("quiet") and job.status != "cancelled":      # ved rettelser kommer beskeden, når de er lavet
            ok = job.status == "succeeded"
            await notify(db, f"SUCCESS MARKETING: {b.name if b else ''}", (job.result if ok else f"Opgaven lykkedes ikke: {job.error}")[:600],
                         level="info" if ok else "warning", link="/marketing")
