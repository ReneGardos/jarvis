"""SUCCESS MARKETING: appens adgang til bureauet. Regler og logik bor i app/marketing/ – ruterne binder sessionen til ÉN virksomhed."""
from __future__ import annotations

import html
from datetime import date, datetime
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.definitions import AGENTS
from app.api.deps import current_user, require_feature
from app.core.config import get_settings
from app.db.models import AuditLog, GoogleProperty, Job, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import system_session
from app.infra import runtime as R
from app.marketing import accounts as A
from app.marketing import ads, analytics, approvals, campaigns, content, core, crm, director, inbox, login, mailing, media, schedule, seo
from app.marketing import policy as POL
from app.marketing.agents import DEPARTMENTS, TEAM, department
from app.marketing.models import (MkAccount, MkActivity, MkAd, MkAsset, MkBusiness, MkCampaign, MkComment, MkCompany, MkCompetitor, MkContact, MkContent, MkDeal,
                                  MkKeyword, MkMailing, MkNote, MkRun, MkSeoIssue, MkSubscriber, MkTask)
from app.marketing.scope import ALL, set_business
from app.services.audit import audit

router = APIRouter(prefix="/api/marketing", tags=["marketing"], dependencies=[Depends(require_feature("firma"))])
public = APIRouter(prefix="/api/marketing/public", tags=["marketing-public"])


class _Friendly:
    """Forventede fejl → en tydelig besked. Uventede fejl går videre til den fælles fejlhåndtering."""
    def __enter__(self):
        return self

    def __exit__(self, t, e, tb):
        if e is None or isinstance(e, HTTPException):
            return False
        if isinstance(e, IntegrityError):
            raise HTTPException(409, "Det findes allerede") from e
        if isinstance(e, LookupError):
            raise HTTPException(404, str(e).strip("'\"") or "Findes ikke") from e
        if isinstance(e, POL.Stopped):
            raise HTTPException(423, str(e)) from e
        if isinstance(e, PermissionError):
            raise HTTPException(403, str(e)) from e
        if isinstance(e, (ValueError, R.TaskError)):
            raise HTTPException(400, getattr(e, "user_message", "") or str(e)) from e
        if isinstance(e, RuntimeError):
            raise HTTPException(502, str(e)) from e
        return False


ok = _Friendly()


class Biz:
    """Den valgte virksomhed + en session, der kun kan se dens data."""
    def __init__(self, db: AsyncSession, user: User, b: MkBusiness):
        self.db, self.user, self.b = db, user, b


async def biz(bid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)) -> Biz:
    b = await db.get(MkBusiness, bid)
    if b is None:
        raise HTTPException(404, "Virksomheden findes ikke")
    set_business(db, b.id)
    return Biz(db, user, b)


async def _row(x: Biz, cls, rid: int):
    row = await x.db.get(cls, rid)
    if row is None:
        raise HTTPException(404, "Findes ikke")
    return row


def _dict(o, *keys) -> dict:
    return {k: getattr(o, k) for k in keys}


# ------------------------------------------------------------------ bureauet
class BusinessIn(BaseModel):
    name: str | None = None
    aliases: list[str] | str | None = None
    cvr: str | None = None
    website: str | None = None
    description: str | None = None
    logo_url: str | None = None
    colors: list[str] | str | None = None
    design_manual: str | None = None
    tone: str | None = None
    products: list[str] | str | None = None
    services: list[str] | str | None = None
    audiences: list[str] | str | None = None
    geography: str | None = None
    strategy: str | None = None


@router.get("")
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Alt til forsiden: virksomhederne, nødstoppet, godkendelser og hvem der arbejder lige nu."""
    bs = await core.businesses(db, archived=True)
    set_business(db, ALL)
    active = (await db.execute(select(MkTask.business_id, MkTask.agent, MkTask.title, MkTask.job_id, Job.status, Job.started_at).join(Job, Job.id == MkTask.job_id)
                               .where(Job.status.not_in(("succeeded", "failed", "cancelled", "timed_out", "review_failed"))).order_by(MkTask.id.desc()).limit(100))).all()
    camp = dict((await db.execute(select(MkCampaign.business_id, func.count()).where(MkCampaign.status.in_(("working", "approval", "running")))
                                  .group_by(MkCampaign.business_id))).all())
    pend = await approvals.pending(db)
    return {"stopped": bool((user.preferences or {}).get("mk_stop")), "levels": POL.LEVELS,
            "businesses": [core.public(b) | {"active_campaigns": camp.get(b.id, 0), "waiting": sum(1 for a in pend if a.args.get("_business") == b.id)} for b in bs],
            "active": [{"business_id": t[0], "agent": t[1], "title": t[2], "job_id": t[3], "status": t[4], "since": t[5]} for t in active],
            "team": [{"key": a.key, "name": a.name, "duty": a.description, "icon": a.icon, "department": department(a), "tools": a.tools} for a in TEAM],
            "departments": DEPARTMENTS}


@router.post("/businesses")
async def new_business(body: BusinessIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    with ok:
        v = core.clean_profile(body.model_dump(exclude_none=True))
        if not v.get("name"):
            raise ValueError("Virksomheden skal have et navn")
        b = MkBusiness(**{"level": 1, "policy": {}, "schedule": {}, **v})
        db.add(b)
        await db.commit()
        await audit(db, "user", "marketing.business_create", f"mk:{b.id} {b.name}")
        return core.public(b)


class AskIn(BaseModel):
    text: str = Field(min_length=2, max_length=8000)
    business_id: int | None = None


@router.post("/ask")
async def ask(body: AskIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Én besked til Marketing Director, fra appen eller fra JARVIS-chatten."""
    from app.orchestration import service
    with ok:
        return await director.ask(db, user.id, body.text, business_id=body.business_id, llm=service.llm_factory(db, "mk_director"))


class OnIn(BaseModel):
    on: bool


@router.post("/stop")
async def stop(body: OnIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Nødstoppet for alle virksomheder."""
    return {"stopped": body.on, "text": await director.stop_all(db, user.id, body.on)}


@router.get("/compare")
async def compare(days: int = 28, db: AsyncSession = Depends(get_db)):
    """Virksomhederne side om side."""
    out = []
    for b in await core.businesses(db):
        set_business(db, b.id)
        out.append({"id": b.id, "name": b.name, **await analytics.report(db, days)})
    return out


# ------------------------------------------------------------------ én virksomhed
@router.get("/b/{bid}")
async def business(x: Biz = Depends(biz)):
    return core.public(x.b)


@router.patch("/b/{bid}")
async def edit_business(body: BusinessIn, x: Biz = Depends(biz)):
    with ok:
        for k, v in core.clean_profile(body.model_dump(exclude_none=True)).items():
            if k == "name" and not v:
                raise ValueError("Virksomheden skal have et navn")
            setattr(x.b, k, v)
        await x.db.commit()
        if body.name:
            await schedule.apply(x.db, x.b)
        return core.public(x.b)


class RulesIn(BaseModel):
    level: int | None = Field(default=None, ge=1, le=3)
    policy: dict | None = None
    monthly_budget_dkk: float | None = Field(default=None, ge=0, le=10_000_000)
    ad_daily_limit_dkk: float | None = Field(default=None, ge=0, le=1_000_000)
    ad_monthly_limit_dkk: float | None = Field(default=None, ge=0, le=10_000_000)
    google_property_id: int | None = None
    archived: bool | None = None


@router.put("/b/{bid}/rules")
async def rules(body: RulesIn, x: Biz = Depends(biz)):
    """Autonomi, lofter og frigivne kanaler. Kun brugeren kan ændre dem – ingen agent har adgang."""
    v = body.model_dump(exclude_unset=True)
    if v.get("google_property_id"):
        if await x.db.get(GoogleProperty, v["google_property_id"]) is None:
            raise HTTPException(404, "Google-siden findes ikke")
        if await x.db.scalar(select(MkBusiness.id).where(MkBusiness.google_property_id == v["google_property_id"], MkBusiness.id != x.b.id)):
            raise HTTPException(409, "Google-siden hører allerede til en anden virksomhed")
    if "policy" in v:
        v["policy"] = POL.clean(v["policy"])
    for k, val in v.items():
        if val is not None or k == "google_property_id":
            setattr(x.b, k, val)
    await x.db.commit()
    if v.get("archived"):
        await director.halt(x.db, x.user.id)
    if "archived" in v:
        await schedule.apply(x.db, x.b)
    await audit(x.db, "user", "marketing.rules", f"mk:{x.b.id}", details=v)
    return core.public(x.b)


@router.post("/b/{bid}/stop")
async def stop_business(body: OnIn, x: Biz = Depends(biz)):
    x.b.stopped = body.on
    await x.db.commit()
    await audit(x.db, "user", "marketing.stop", f"mk:{x.b.id}", "on" if body.on else "off")
    if body.on:
        return {"stopped": True, **await director.halt(x.db, x.user.id)}
    return {"stopped": False, "resumed": await director.resume_plans(x.db, x.user.id)}


@router.get("/b/{bid}/dashboard")
async def dashboard(days: int = 28, x: Biz = Depends(biz)):
    rep = await analytics.report(x.db, days)
    camps = (await x.db.scalars(select(MkCampaign).where(MkCampaign.status.in_(("working", "approval", "running"))).order_by(MkCampaign.id.desc()).limit(10))).all()
    plans = {j.id: j.steps for j in (await x.db.scalars(select(Job).where(Job.id.in_([c.plan_job_id for c in camps if c.plan_job_id] or [0])))).all()}
    return {"report": rep, "campaigns": [campaigns.public(c, plans.get(c.plan_job_id)) for c in camps], "content": await content.overview(x.db),
            "pipeline": await crm.pipeline(x.db), "unread": await inbox.unread(x.db), "waiting": len(await approvals.pending(x.db, x.b.id))}


@router.get("/b/{bid}/tasks")
async def tasks(agent: str = "", limit: int = 60, x: Biz = Depends(biz)):
    """Opgavehistorik og status for medarbejderne."""
    q = select(MkTask, Job).join(Job, Job.id == MkTask.job_id).order_by(MkTask.id.desc()).limit(max(1, min(limit, 200)))
    rows = (await x.db.execute(q.where(MkTask.agent == agent) if agent else q)).all()
    st = (await x.db.execute(select(MkTask.agent, Job.status, func.count()).join(Job, Job.id == MkTask.job_id).group_by(MkTask.agent, Job.status))).all()
    stats: dict = {}
    for a, s, n in st:
        k = "done" if s == "succeeded" else "failed" if s in ("failed", "timed_out", "review_failed", "cancelled") else "active"
        stats.setdefault(a, {"done": 0, "failed": 0, "active": 0})[k] += n
    return {"stats": stats, "tasks": [{"job_id": j.id, "parent": t.parent_job_id, "campaign_id": t.campaign_id, "agent": t.agent,
                                       "agent_name": AGENTS[t.agent].name if t.agent in AGENTS else "AI Marketing Director", "title": t.title, "status": j.status,
                                       "result": (j.result or "")[:4000], "error": j.error, "created_at": t.created_at, "finished_at": j.finished_at,
                                       "steps": j.steps if t.agent == "plan" else None} for t, j in rows]}


@router.get("/b/{bid}/log")
async def log(x: Biz = Depends(biz)):
    """Handlingshistorikken for virksomheden (fra JARVIS' fælles audit-log)."""
    async with system_session(SessionLocal) as s:
        rows = (await s.scalars(select(AuditLog).where(AuditLog.user_id == x.user.id, AuditLog.action.like("marketing.%"),
                                                       (AuditLog.target == f"mk:{x.b.id}") | AuditLog.target.like(f"mk:{x.b.id} %")).order_by(AuditLog.id.desc()).limit(100))).all()
    return [_dict(r, "id", "ts", "actor", "action", "target", "decision", "details") for r in rows]


# ------------------------------------------------------------------ godkendelser
@router.get("/b/{bid}/approvals")
async def list_approvals(x: Biz = Depends(biz)):
    return [_dict(a, "id", "agent", "tool", "summary", "reason", "risk", "created_at") | {"kind": approvals.TOOLS[a.tool], "args": {k: v for k, v in a.args.items() if k != "_business"},
            "agent_name": AGENTS[a.agent].name if a.agent in AGENTS else a.agent} for a in await approvals.pending(x.db, x.b.id)]


# ------------------------------------------------------------------ indhold og kalender
class ContentIn(BaseModel):
    kind: str = "post"
    platform: str = ""
    title: str = Field(default="", max_length=300)
    body: str = Field(max_length=60000)
    hashtags: list[str] = []
    media: list[dict] = []
    campaign_id: int | None = None
    scheduled_at: datetime | None = None


def _media(raw: list[dict]) -> list[dict]:
    return [{"asset_id": int(m["asset_id"])} for m in raw if str(m.get("asset_id") or "").isdigit()][:10]


@router.get("/b/{bid}/content")
async def list_content(campaign_id: int | None = None, status: str = "", x: Biz = Depends(biz)):
    q = select(MkContent).order_by(MkContent.id.desc()).limit(300)
    if campaign_id:
        q = q.where(MkContent.campaign_id == campaign_id)
    if status:
        q = q.where(MkContent.status == status)
    return [content.public(c) for c in (await x.db.scalars(q)).all()]


@router.post("/b/{bid}/content")
async def new_content(body: ContentIn, x: Biz = Depends(biz)):
    with ok:
        c = await content.save(x.db, kind=body.kind, platform=body.platform, title=body.title, body=body.body, hashtags=body.hashtags, media=_media(body.media),
                               campaign_id=body.campaign_id, when=body.scheduled_at)
        return content.public(c)


@router.put("/b/{bid}/content/{cid}")
async def edit_content(cid: int, body: ContentIn, x: Biz = Depends(biz)):
    with ok:
        c = await content.save(x.db, kind=body.kind, platform=body.platform, title=body.title, body=body.body, hashtags=body.hashtags, media=_media(body.media),
                               when=body.scheduled_at, content_id=cid)
        return content.public(c)


class ReviewIn(BaseModel):
    ok: bool
    notes: str = Field(default="", max_length=2000)


@router.post("/b/{bid}/content/{cid}/review")
async def review_content(cid: int, body: ReviewIn, x: Biz = Depends(biz)):
    with ok:
        return content.public(await content.review(x.db, cid, body.ok, body.notes, "user"))


class PublishIn(BaseModel):
    version: int
    when: datetime | None = None


@router.post("/b/{bid}/content/{cid}/publish")
async def publish_content(cid: int, body: PublishIn, x: Biz = Depends(biz)):
    """Brugerens eget ja til netop den version, der vises på skærmen."""
    with ok:
        await content.publish(x.db, x.user.id, cid, body.when, basis="user", version=body.version)
        return content.public(await _row(x, MkContent, cid))


@router.post("/b/{bid}/content/{cid}/share")
async def share_content(cid: int, x: Biz = Depends(biz)):
    """Lav en LinkedIn-kladde, der linker til artiklen på hjemmesiden. Den udgives først, når brugeren godkender den."""
    with ok:
        return content.public(await content.share(x.db, cid))


@router.post("/b/{bid}/content/{cid}/unschedule")
async def unschedule_content(cid: int, x: Biz = Depends(biz)):
    if not await content.cancel_scheduled(x.db, x.user.id, cid):
        raise HTTPException(409, "Opslaget er ved at blive sendt eller er allerede udgivet")
    return content.public(await _row(x, MkContent, cid))


class MoveIn(BaseModel):
    when: datetime | None = None


@router.post("/b/{bid}/content/{cid}/move")
async def move_content(cid: int, body: MoveIn, x: Biz = Depends(biz)):
    """Nyt tidspunkt (træk i kalenderen). Teksten er uændret, så kvalitetskontrol og godkendelse står ved magt."""
    with ok:
        return content.public(await content.move(x.db, x.user.id, cid, body.when))


class DoneIn(BaseModel):
    url: str = Field(default="", max_length=500)


@router.post("/b/{bid}/content/{cid}/published-manually")
async def published_manually(cid: int, body: DoneIn, x: Biz = Depends(biz)):
    c = await _row(x, MkContent, cid)
    if c.status == "scheduled":
        raise HTTPException(409, "Indholdet er planlagt. Træk det tilbage først.")
    if body.url and not body.url.startswith("https://"):
        raise HTTPException(400, "Adressen skal begynde med https://")
    c.status, c.url, c.published_at, c.error = "published", body.url, core.now(), ""
    await x.db.commit()
    return content.public(c)


@router.delete("/b/{bid}/content/{cid}")
async def delete_content(cid: int, x: Biz = Depends(biz)):
    c = await _row(x, MkContent, cid)
    if c.status in ("scheduled", "published", "uncertain"):
        raise HTTPException(409, "Planlagt eller udgivet indhold kan ikke slettes")
    await approvals.close(x.db, x.b.id, "mk_publish_now", {"content_id": cid}, "rejected")
    await x.db.delete(c)
    await x.db.commit()
    return {"ok": True}


class RepurposeIn(BaseModel):
    message: str = Field(min_length=10, max_length=4000)


@router.post("/b/{bid}/repurpose")
async def repurpose(body: RepurposeIn, x: Biz = Depends(biz)):
    """Ét budskab → Instagram-opslag, Reel-manuskript, Facebook-opslag, LinkedIn-opslag og LinkedIn-artikel."""
    from app.orchestration.plan import new_step
    msg = body.message.strip()
    with ok:
        job = await director.start_plan(x.db, x.user.id, f"Ét budskab til alle kanaler: {msg[:300]}", steps=[
            new_step("posts", "mk_social", f"Lav tre opslag ud fra budskabet, og gem hver for sig med mk_content: Instagram, Facebook og LinkedIn (kind=post).\nBudskab: {msg}"),
            new_step("article", "mk_content", f"Skriv en LinkedIn-artikel på 500-800 ord ud fra budskabet, og gem den med mk_content (kind=article, platform=linkedin).\nBudskab: {msg}"),
            new_step("reel", "mk_video", f"Lav et manuskript til en Instagram Reel ud fra budskabet, og gem det med mk_content (kind=script, platform=instagram).\nBudskab: {msg}"),
            new_step("qa", "mk_brand", "Gennemgå de fem nye tekster med mk_list (type=content), og bedøm hver med mk_review.", ["posts", "article", "reel"])], kind="repurpose")
        return {"job_id": job.id}


# ------------------------------------------------------------------ indbakke
class ReplyIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class OnIn(BaseModel):
    on: bool = True


@router.get("/b/{bid}/inbox")
async def list_inbox(x: Biz = Depends(biz)):
    rows = (await x.db.scalars(select(MkComment).order_by(MkComment.at.desc()).limit(200))).all()
    return {"comments": [inbox.public(c) for c in rows], "unread": await inbox.unread(x.db)}


@router.post("/b/{bid}/inbox/sync")
async def sync_inbox(x: Biz = Depends(biz)):
    with ok:
        return await inbox.sync(x.db)


@router.post("/b/{bid}/inbox/suggest")
async def suggest_inbox(x: Biz = Depends(biz)):
    """Bed Social Media Manager om svarforslag. Intet sendes."""
    with ok:
        if not await inbox.unread(x.db):
            raise ValueError("Der er ingen nye kommentarer")
        return {"job_id": (await schedule.suggest_replies(x.db, x.user.id)).id}


@router.post("/b/{bid}/inbox/{cid}/reply")
async def reply_inbox(cid: int, body: ReplyIn, x: Biz = Depends(biz)):
    with ok:
        return inbox.public(await inbox.reply(x.db, x.user.id, cid, body.text))


@router.post("/b/{bid}/inbox/{cid}/hide")
async def hide_inbox(cid: int, body: OnIn, x: Biz = Depends(biz)):
    with ok:
        return inbox.public(await inbox.hide(x.db, x.user.id, cid, body.on))


@router.post("/b/{bid}/inbox/{cid}/done")
async def done_inbox(cid: int, body: OnIn, x: Biz = Depends(biz)):
    with ok:
        return inbox.public(await inbox.done(x.db, cid, body.on))


# ------------------------------------------------------------------ mediebibliotek
class AssetIn(BaseModel):
    title: str = Field(default="", max_length=200)
    kind: str = "image"
    url: str = ""
    data: str = Field(default="", max_length=media.MAX_DATA + 100)
    prompt: str = Field(default="", max_length=4000)
    model: str = Field(default="", max_length=120)
    aspect: str = "1:1"
    campaign_id: int | None = None
    parent_id: int | None = None
    media_project_id: int | None = None


@router.get("/b/{bid}/assets")
async def list_assets(x: Biz = Depends(biz)):
    from sqlalchemy.orm import defer
    rows = (await x.db.execute(select(MkAsset, func.length(MkAsset.data)).options(defer(MkAsset.data)).order_by(MkAsset.id.desc()).limit(300))).all()
    keys = ("id", "campaign_id", "parent_id", "title", "kind", "mime", "url", "media_project_id", "model", "prompt", "aspect", "version", "status", "agent", "created_at")
    return [_dict(a, *keys) | {"has_data": bool(n), "status_name": media.STATUS.get(a.status, a.status), "bytes": (n or 0) * 3 // 4} for a, n in rows]


@router.post("/b/{bid}/assets")
async def new_asset(body: AssetIn, x: Biz = Depends(biz)):
    with ok:
        return media.public(await media.add(x.db, **body.model_dump()))


class FillIn(BaseModel):
    url: str = ""
    data: str = Field(default="", max_length=media.MAX_DATA + 100)
    model: str = ""
    media_project_id: int | None = None


@router.post("/b/{bid}/assets/{aid}/fill")
async def fill_asset(aid: int, body: FillIn, x: Biz = Depends(biz)):
    with ok:
        return media.public(await media.fill(x.db, aid, **body.model_dump()))


@router.get("/b/{bid}/assets/{aid}/file")
async def asset_file(aid: int, x: Biz = Depends(biz)):
    a = await _row(x, MkAsset, aid)
    if not a.data:
        raise HTTPException(404, "Aktivet har ingen gemt fil")
    raw, mime = media.decode(a)
    return Response(raw, media_type=mime, headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


class AssetStatusIn(BaseModel):
    status: str = Field(pattern="^(approved|rejected|draft)$")


@router.put("/b/{bid}/assets/{aid}/status")
async def asset_status(aid: int, body: AssetStatusIn, x: Biz = Depends(biz)):
    a = await _row(x, MkAsset, aid)
    if a.status == "requested":
        raise HTTPException(409, "Billedet er ikke lavet endnu")
    a.status = body.status
    await x.db.commit()
    return media.public(a)


@router.delete("/b/{bid}/assets/{aid}")
async def delete_asset(aid: int, x: Biz = Depends(biz)):
    await x.db.delete(await _row(x, MkAsset, aid))
    await x.db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ kampagner
class CampaignIn(BaseModel):
    name: str = Field(max_length=200)
    goal: str = Field(max_length=3000)
    audience: str = ""
    geography: str = ""
    budget_dkk: float = Field(default=0, ge=0, le=10_000_000)
    start_on: date | None = None
    end_on: date | None = None
    channels: list[str] = []
    kpis: list[dict] = []


async def _campaign(x: Biz, c: MkCampaign) -> dict:
    j = await x.db.get(Job, c.plan_job_id) if c.plan_job_id else None
    return campaigns.public(c, j.steps if j else None)


@router.get("/b/{bid}/campaigns")
async def list_campaigns(x: Biz = Depends(biz)):
    return [await _campaign(x, c) for c in (await x.db.scalars(select(MkCampaign).order_by(MkCampaign.id.desc()).limit(100))).all()]


@router.post("/b/{bid}/campaigns")
async def new_campaign(body: CampaignIn, x: Biz = Depends(biz)):
    with ok:
        return await _campaign(x, await campaigns.create(x.db, body.model_dump()))


@router.get("/b/{bid}/campaigns/{cid}")
async def one_campaign(cid: int, x: Biz = Depends(biz)):
    c = await _row(x, MkCampaign, cid)
    end = min(c.end_on or core.today(), core.today())
    days = max(1, (end - (c.start_on or c.created_at.date())).days + 1)
    items = (await x.db.scalars(select(MkContent).where(MkContent.campaign_id == cid).order_by(MkContent.id))).all()
    return {**await _campaign(x, c), "content": [content.public(i) for i in items], "report": await analytics.report(x.db, days, campaign_id=cid, end=end),
            "ads": [ads.public(a) for a in (await x.db.scalars(select(MkAd).where(MkAd.campaign_id == cid))).all()],
            "mailings": [mailing.public(m) for m in (await x.db.scalars(select(MkMailing).where(MkMailing.campaign_id == cid))).all()]}


@router.post("/b/{bid}/campaigns/{cid}/start")
async def start_campaign(cid: int, x: Biz = Depends(biz)):
    with ok:
        c, job = await campaigns.start(x.db, x.user.id, cid)
        await audit(x.db, "user", "marketing.campaign_start", f"mk:{x.b.id} campaign:{c.id}")
        return {**campaigns.public(c, job.steps), "job_id": job.id}


@router.post("/b/{bid}/campaigns/{cid}/approve")
async def approve_campaign(cid: int, x: Biz = Depends(biz)):
    """Brugerens samlede ja til kampagnens indhold."""
    with ok:
        return await campaigns.approve(x.db, x.user.id, cid)


# ------------------------------------------------------------------ CRM
class LeadIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    cvr: str = ""
    industry: str = ""
    city: str = ""
    address: str = ""
    website: str = ""
    phone: str = ""
    employees: int | None = None
    ad_protected: bool | None = None
    source: str = "Indtastet af brugeren"
    title: str = ""
    note: str = ""
    channel: str = ""
    category: str = ""
    value_dkk: float | None = Field(default=None, ge=0)
    campaign_id: int | None = None


@router.get("/b/{bid}/crm")
async def crm_all(x: Biz = Depends(biz)):
    deals = (await x.db.scalars(select(MkDeal).order_by(MkDeal.id.desc()).limit(1000))).all()
    comps = {c.id: c for c in (await x.db.scalars(select(MkCompany))).all()}
    return {"pipeline": await crm.pipeline(x.db), "deals": [crm.deal_public(d, comps.get(d.company_id)) for d in deals], "stages": crm.STAGES, "activities": crm.ACTIVITIES}


@router.post("/b/{bid}/crm/leads")
async def new_lead(body: LeadIn, x: Biz = Depends(biz)):
    with ok:
        d, new = await crm.add_lead(x.db, body.model_dump(), wanted=" ".join(x.b.audiences or []), area=x.b.geography, campaign_id=body.campaign_id)
        return {**crm.deal_public(d, await x.db.get(MkCompany, d.company_id)), "new": new}


@router.get("/b/{bid}/crm/deals/{did}")
async def one_deal(did: int, x: Biz = Depends(biz)):
    d = await _row(x, MkDeal, did)
    acts = (await x.db.scalars(select(MkActivity).where(MkActivity.deal_id == did).order_by(MkActivity.id.desc()))).all()
    con = (await x.db.scalars(select(MkContact).where(MkContact.company_id == d.company_id))).all() if d.company_id else []
    return {**crm.deal_public(d, await x.db.get(MkCompany, d.company_id) if d.company_id else None),
            "activities": [_dict(a, "id", "kind", "text", "amount_dkk", "by", "created_at") | {"kind_name": crm.ACTIVITIES.get(a.kind, a.kind)} for a in acts],
            "contacts": [_dict(k, "id", "name", "role", "email", "phone", "source") for k in con]}


@router.patch("/b/{bid}/crm/deals/{did}")
async def edit_deal(did: int, body: dict, x: Biz = Depends(biz)):
    with ok:
        d = await crm.update_deal(x.db, did, {k: body[k] for k in ("stage", "follow_up_on", "value_dkk", "title", "category", "lost_reason", "channel") if k in body})
        return crm.deal_public(d, await x.db.get(MkCompany, d.company_id) if d.company_id else None)


class ActivityIn(BaseModel):
    kind: str = "note"
    text: str = Field(min_length=1, max_length=4000)
    amount_dkk: float | None = Field(default=None, ge=0)


@router.post("/b/{bid}/crm/deals/{did}/activities")
async def new_activity(did: int, body: ActivityIn, x: Biz = Depends(biz)):
    with ok:
        await crm.add_activity(x.db, did, body.kind, body.text, amount=body.amount_dkk)
    return await one_deal(did, x)


class ContactIn(BaseModel):
    name: str = ""
    role: str = ""
    email: str = ""
    phone: str = ""
    source: str = ""


@router.post("/b/{bid}/crm/companies/{cid}/contacts")
async def new_contact(cid: int, body: ContactIn, x: Biz = Depends(biz)):
    with ok:
        return _dict(await crm.add_contact(x.db, cid, body.model_dump()), "id", "name", "role", "email", "phone", "source")


@router.delete("/b/{bid}/crm/companies/{cid}")
async def delete_company(cid: int, x: Biz = Depends(biz)):
    """Slet en virksomhed med kontakter, leads og noter (GDPR: ret til sletning)."""
    await x.db.delete(await _row(x, MkCompany, cid))
    await x.db.commit()
    await audit(x.db, "user", "marketing.crm_delete", f"mk:{x.b.id} company:{cid}")
    return {"ok": True}


@router.get("/b/{bid}/crm/cvr")
async def cvr(q: str, x: Biz = Depends(biz)):
    with ok:
        return await crm.cvr_lookup(q)


# ------------------------------------------------------------------ e-mail
class SubscriberIn(BaseModel):
    emails: list[dict] = Field(min_length=1, max_length=1000)      # [{"email","name"}]
    consent_source: str = Field(max_length=300)
    consent_at: datetime | None = None
    tags: list[str] = []


@router.get("/b/{bid}/email")
async def email_all(x: Biz = Depends(biz)):
    subs = (await x.db.scalars(select(MkSubscriber).order_by(MkSubscriber.id.desc()).limit(2000))).all()
    ms = (await x.db.scalars(select(MkMailing).order_by(MkMailing.id.desc()).limit(100))).all()
    from app.services import email_service as E
    accts = [{"id": a["id"], "label": a["label"]} for a in await E.accounts(x.db, x.user.id) if a["can_send"]]
    return {"subscribers": [_dict(s, "id", "email", "name", "tags", "status", "consent_source", "consent_at", "unsubscribed_at") for s in subs],
            "mailings": [mailing.public(m) | {"stats": await mailing.stats(x.db, m), "audience": len(await mailing.audience(x.db, m)) if m.kind != "template" else 0} for m in ms],
            "accounts": accts, "kinds": mailing.KINDS, "max_per_day": mailing.MAX_PER_DAY, "ready": bool(mailing.base_url())}


@router.post("/b/{bid}/email/subscribers")
async def add_subscribers(body: SubscriberIn, x: Biz = Depends(biz)):
    out = {"added": 0, "updated": 0, "rejected": []}
    for e in body.emails:
        try:
            _, new = await mailing.subscribe(x.db, str(e.get("email") or ""), str(e.get("name") or ""), body.consent_source, body.consent_at, body.tags)
            out["added" if new else "updated"] += 1
        except ValueError as err:
            out["rejected"].append(str(err))
    await x.db.commit()
    await audit(x.db, "user", "marketing.subscribers", f"mk:{x.b.id}", details={"added": out["added"], "source": body.consent_source})
    return out


@router.delete("/b/{bid}/email/subscribers/{sid}")
async def remove_subscriber(sid: int, forget: bool = False, x: Biz = Depends(biz)):
    """Afmeld (standard) eller slet helt (forget=true)."""
    s = await _row(x, MkSubscriber, sid)
    if forget:
        await x.db.delete(s)
    else:
        s.status, s.unsubscribed_at = "unsubscribed", core.now()
    await x.db.commit()
    return {"ok": True}


class MailingIn(BaseModel):
    kind: str = "newsletter"
    name: str = ""
    subject: str = Field(default="", max_length=200)
    subject_b: str = Field(default="", max_length=200)
    body: str = Field(max_length=30000)
    segment: list[str] = []
    flow_delay_days: int = Field(default=0, ge=0, le=365)
    from_account: str = ""
    track_clicks: bool = False
    campaign_id: int | None = None


@router.post("/b/{bid}/email/mailings")
async def new_mailing(body: MailingIn, x: Biz = Depends(biz)):
    with ok:
        return mailing.public(await mailing.save(x.db, body.model_dump(), campaign_id=body.campaign_id))


@router.put("/b/{bid}/email/mailings/{mid}")
async def edit_mailing(mid: int, body: MailingIn, x: Biz = Depends(biz)):
    with ok:
        return mailing.public(await mailing.save(x.db, body.model_dump(), mailing_id=mid))


class WhenIn(BaseModel):
    when: datetime | None = None


@router.post("/b/{bid}/email/mailings/{mid}/send")
async def send_mailing(mid: int, body: WhenIn, x: Biz = Depends(biz)):
    with ok:
        when = body.when.replace(tzinfo=core.TZ) if body.when and body.when.tzinfo is None else body.when
        return await mailing.start(x.db, x.user.id, mid, basis="user", when=when)


@router.post("/b/{bid}/email/mailings/{mid}/pause")
async def pause_mailing(mid: int, x: Biz = Depends(biz)):
    m = await _row(x, MkMailing, mid)
    if m.status not in ("scheduled", "sending", "active"):
        raise HTTPException(409, "Mailen er ikke i gang")
    m.status = "paused"
    await x.db.commit()
    return mailing.public(m)


# ------------------------------------------------------------------ annoncer
class AdIn(BaseModel):
    platform: str
    name: str = Field(max_length=200)
    objective: str = "leads"
    audience: str = ""
    variants: list[dict] = []
    landing_url: str = ""
    daily_budget_dkk: float = Field(default=0, ge=0, le=1_000_000)
    start_on: date | None = None
    end_on: date | None = None
    external_id: str = ""
    campaign_id: int | None = None
    setup: dict | None = None               # søgeord, byer, billede og pixel (adbuild.clean_setup)


@router.get("/b/{bid}/ads")
async def list_ads(x: Biz = Depends(biz)):
    rows = (await x.db.scalars(select(MkAd).order_by(MkAd.id.desc()).limit(200))).all()
    d = core.today()
    return {"ads": [ads.public(a) for a in rows], "platforms": {k: v[0] for k, v in ads.PLATFORMS.items()}, "objectives": {k: v[0] for k, v in ads.OBJECTIVES.items()},
            "limits": {"daily": x.b.ad_daily_limit_dkk, "monthly": x.b.ad_monthly_limit_dkk, "month_spent": await ads.spend(x.db, d.replace(day=1)),
                       "active_daily": sum(a.approved_budget_dkk for a in rows if a.status == "active")}}


@router.post("/b/{bid}/ads")
async def new_ad(body: AdIn, x: Biz = Depends(biz)):
    with ok:
        return ads.public(await ads.save(x.db, body.model_dump(), campaign_id=body.campaign_id))


@router.put("/b/{bid}/ads/{aid}")
async def edit_ad(aid: int, body: AdIn, x: Biz = Depends(biz)):
    with ok:
        return ads.public(await ads.save(x.db, body.model_dump(), ad_id=aid))


class AdStartIn(BaseModel):
    daily_budget_dkk: float = Field(gt=0)


@router.post("/b/{bid}/ads/{aid}/start")
async def start_ad(aid: int, body: AdStartIn, x: Biz = Depends(biz)):
    """Brugerens eget ja til netop det beløb, der vises på skærmen."""
    with ok:
        return await ads.start(x.db, x.user.id, aid, body.daily_budget_dkk, basis="user")


@router.post("/b/{bid}/ads/{aid}/pause")
async def pause_ad(aid: int, x: Biz = Depends(biz)):
    with ok:
        return ads.public(await ads.pause(x.db, aid, "sat på pause af brugeren"))


# ------------------------------------------------------------------ SEO og søgeord
@router.get("/b/{bid}/seo")
async def seo_all(x: Biz = Depends(biz)):
    rows = (await x.db.scalars(select(MkSeoIssue).order_by(MkSeoIssue.priority.desc(), MkSeoIssue.id).limit(300))).all()
    kws = (await x.db.scalars(select(MkKeyword).order_by(MkKeyword.priority, MkKeyword.phrase))).all()
    gp = await x.db.get(GoogleProperty, x.b.google_property_id) if x.b.google_property_id else None
    snap = (gp.snapshot or {}) if gp else {}
    props = (await x.db.scalars(select(GoogleProperty).order_by(GoogleProperty.name))).all()
    from app.db.models import InfraTask
    last = await x.db.scalar(select(InfraTask).where(InfraTask.kind == "mk.seo", InfraTask.payload["business_id"].as_integer() == x.b.id).order_by(InfraTask.id.desc()).limit(1))
    return {"issues": [seo.public(i) for i in rows], "keywords": [_dict(k, "id", "phrase", "intent", "page", "priority", "positions") for k in kws], "schema": seo.schema(x.b),
            "google": {"name": gp.name, "synced_at": gp.last_sync_at, **{k: (snap.get(k) or [])[:20] for k in ("queries", "striking_distance", "declining_queries", "low_ctr_pages")}} if gp else None,
            "properties": [{"id": p.id, "name": p.name} for p in props],
            "last": {"status": last.status, "result": last.result, "error": last.error, "at": last.updated_at} if last else None}


async def _enqueue(x: Biz, kind: str, title: str) -> dict:
    from app.infra import service as S
    with ok:
        t, _ = await S.enqueue(x.db, x.user.id, kind, {"business_id": x.b.id}, title=f"{x.b.name}: {title}", idempotency_key=f"{kind}-{x.b.id}-{core.now():%Y%m%d%H%M}")
        return S.public(t)


@router.post("/b/{bid}/seo/audit")
async def run_audit(x: Biz = Depends(biz)):
    if not x.b.website:
        raise HTTPException(400, "Skriv hjemmesiden i virksomhedens profil først")
    return await _enqueue(x, "mk.seo", "SEO-gennemgang")


class IssueIn(BaseModel):
    status: str | None = Field(default=None, pattern="^(open|approved|implemented|ignored)$")
    fix: str | None = Field(default=None, max_length=4000)


@router.patch("/b/{bid}/seo/issues/{iid}")
async def edit_issue(iid: int, body: IssueIn, x: Biz = Depends(biz)):
    i = await _row(x, MkSeoIssue, iid)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(i, k, v)
    await x.db.commit()
    return seo.public(i)


@router.post("/b/{bid}/seo/issues/{iid}/apply")
async def apply_issue(iid: int, x: Biz = Depends(biz)):
    with ok:
        i = await _row(x, MkSeoIssue, iid)
        return await seo.apply(x.db, x.user.id, iid, i.fix, "user")


class KeywordIn(BaseModel):
    phrase: str = Field(min_length=2, max_length=200)
    intent: str = ""
    page: str = ""
    priority: int = Field(default=2, ge=1, le=3)


@router.post("/b/{bid}/seo/keywords")
async def new_keyword(body: KeywordIn, x: Biz = Depends(biz)):
    with ok:
        k = MkKeyword(phrase=body.phrase.strip().lower(), intent=body.intent, page=body.page, priority=body.priority, positions=[])
        x.db.add(k)
        await x.db.commit()
        return _dict(k, "id", "phrase", "intent", "page", "priority", "positions")


@router.delete("/b/{bid}/seo/keywords/{kid}")
async def delete_keyword(kid: int, x: Biz = Depends(biz)):
    await x.db.execute(delete(MkKeyword).where(MkKeyword.id == kid))
    await x.db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ analyse, konkurrenter, viden
@router.get("/b/{bid}/analytics")
async def analytics_all(days: int = 28, series: str = "sessions", x: Biz = Depends(biz)):
    with ok:
        camps = (await x.db.scalars(select(MkCampaign).where(MkCampaign.status != "draft").order_by(MkCampaign.id.desc()).limit(12))).all()
        return {"report": await analytics.report(x.db, days), "series": {"key": series, "label": analytics.LABELS.get(series, series), "points": await analytics.series(x.db, series, days)},
                "channels": await analytics.by_channel(x.db, days), "labels": analytics.LABELS, "daily": [k for k in (*analytics.SUM, *analytics.MEAN)],
                "campaigns": [{"id": c.id, "name": c.name, **{k["key"]: k["value"] for k in (await analytics.report(x.db, days, campaign_id=c.id))["kpis"]}} for c in camps]}


@router.post("/b/{bid}/sync")
async def sync_now(x: Biz = Depends(biz)):
    return await _enqueue(x, "mk.sync", "hent nøgletal")


@router.post("/b/{bid}/explain")
async def explain(x: Biz = Depends(biz)):
    """AI Marketing Analytics Agent forklarer, hvad der driver udviklingen."""
    from app.orchestration.plan import new_step
    with ok:
        job = await director.start_plan(x.db, x.user.id, "Forklar udviklingen i nøgletallene", steps=[new_step(
            "why", "mk_analytics", "Hent tallene med mk_metrics og mk_seo. Forklar de vigtigste ændringer, hvad der sandsynligvis driver dem, hvilke data der mangler, og giv højst "
            "tre næste skridt. Gem rapporten med mk_report.")], kind="explain")
        return {"job_id": job.id}


@router.get("/b/{bid}/competitors")
async def list_competitors(x: Biz = Depends(biz)):
    rows = (await x.db.scalars(select(MkCompetitor).order_by(MkCompetitor.name))).all()
    return [_dict(c, "id", "name", "website", "positioning", "prices", "strengths", "weaknesses", "sources", "updated_at") for c in rows]


@router.delete("/b/{bid}/competitors/{cid}")
async def delete_competitor(cid: int, x: Biz = Depends(biz)):
    await x.db.delete(await _row(x, MkCompetitor, cid))
    await x.db.commit()
    return {"ok": True}


class NoteIn(BaseModel):
    kind: str = Field(default="fact", pattern="^(fact|decision)$")
    title: str = Field(default="", max_length=200)
    text: str = Field(min_length=3, max_length=12000)


@router.get("/b/{bid}/notes")
async def list_notes(x: Biz = Depends(biz)):
    rows = (await x.db.scalars(select(MkNote).order_by(MkNote.id.desc()).limit(200))).all()
    return [_dict(n, "id", "kind", "title", "text", "by", "created_at") for n in rows]


@router.post("/b/{bid}/notes")
async def new_note(body: NoteIn, x: Biz = Depends(biz)):
    n = MkNote(kind=body.kind, title=body.title, text=body.text, by="user")
    x.db.add(n)
    await x.db.commit()
    return _dict(n, "id", "kind", "title", "text", "by", "created_at")


@router.post("/b/{bid}/notes/{nid}/adopt")
async def adopt_strategy(nid: int, x: Biz = Depends(biz)):
    """Gør et strategiforslag til virksomhedens gældende strategi."""
    n = await _row(x, MkNote, nid)
    if n.kind != "strategy":
        raise HTTPException(409, "Kun et strategiforslag kan blive gældende strategi")
    x.b.strategy = n.text
    await x.db.commit()
    await audit(x.db, "user", "marketing.strategy", f"mk:{x.b.id} note:{n.id}")
    return core.public(x.b)


@router.delete("/b/{bid}/notes/{nid}")
async def delete_note(nid: int, x: Biz = Depends(biz)):
    await x.db.delete(await _row(x, MkNote, nid))
    await x.db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ konti
class AccountIn(BaseModel):
    name: str = Field(default="", max_length=160)
    fields: dict = {}
    token: str = Field(default="", max_length=4000)
    extra: dict = {}


@router.get("/b/{bid}/accounts")
async def list_accounts(x: Biz = Depends(biz)):
    have = {a.platform: A.public(a) for a in (await x.db.scalars(select(MkAccount))).all()}
    return [{"platform": s.key, "title": s.name, "group": s.group, "fields": s.fields, "optional": sorted(A.OPTIONAL & set(s.fields)), "secret": s.secret,
             "extra": list(s.extra_secrets), "help": s.help, "account": have.get(s.key)} for s in A.SPECS.values()]


@router.put("/b/{bid}/accounts/{platform}")
async def save_account(platform: str, body: AccountIn, x: Biz = Depends(biz)):
    with ok:
        await A.save(x.db, platform, body.name, body.fields, body.token, body.extra)
        await audit(x.db, "user", "marketing.account", f"mk:{x.b.id} {platform}", "saved")
        return A.public(await A.test(x.db, platform))


@router.post("/b/{bid}/accounts/{platform}/test")
async def test_account(platform: str, x: Biz = Depends(biz)):
    with ok:
        if platform not in A.SPECS:
            raise LookupError("Ukendt platform")
        return A.public(await A.test(x.db, platform))


@router.delete("/b/{bid}/accounts/{platform}")
async def drop_account(platform: str, x: Biz = Depends(biz)):
    await x.db.execute(delete(MkAccount).where(MkAccount.platform == platform))
    await x.db.commit()
    await audit(x.db, "user", "marketing.account", f"mk:{x.b.id} {platform}", "removed")
    return {"ok": True}


class LoginIn(BaseModel):
    kind: str = Field(max_length=30)
    site: str = Field(default="", max_length=300)
    app: str = Field(default="", max_length=300)


class PickIn(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=10)


def _login_base(request: Request) -> str:
    from app.api.routes.connect import _redirect
    return _redirect(request).removesuffix("/api/connect/callback") + "/api/marketing/public/login"


@router.get("/login")
async def login_status(request: Request, user: User = Depends(current_user)):
    """Er app'erne hos Meta og LinkedIn registreret? Adressen er den, der skal stå hos dem."""
    async with system_session(SessionLocal) as db:
        return await login.ready(db) | {"redirect_uri": f"{_login_base(request)}/callback", "can_setup": user.role == "super_admin"}


@router.post("/b/{bid}/login")
async def login_start(body: LoginIn, request: Request, x: Biz = Depends(biz)):
    s = get_settings()
    with ok:
        async with system_session(SessionLocal) as db:
            return {"auth_url": await login.start(db, user_id=x.user.id, business_id=x.b.id, kind=body.kind, redirect_base=_login_base(request),
                                                  app_url=login.return_url(body.app, s.allowed_origins, s.public_app_url), site=body.site)}


@router.get("/b/{bid}/login/{pick}")
async def login_choices(pick: str, x: Biz = Depends(biz)):
    with ok:
        async with system_session(SessionLocal) as db:
            return await login.choices(db, x.user.id, x.b.id, pick)


@router.post("/b/{bid}/login/{pick}")
async def login_choose(pick: str, body: PickIn, x: Biz = Depends(biz)):
    with ok:
        async with system_session(SessionLocal) as db:
            out = await login.choose(db, x.db, x.user.id, x.b.id, pick, body.ids)
        await audit(x.db, "user", "marketing.account", f"mk:{x.b.id} {', '.join(a['platform'] for a in out)}", "login")
        return out


async def _login_back(state: str, **kw) -> RedirectResponse:
    async with system_session(SessionLocal) as db:
        st, pick, err = await login.finish(db, state, **kw)
    q = {"mk_virksomhed": st["business_id"]} if st else {}
    q |= {"mk_fejl": err} if err else {"mk_valg": pick}
    return RedirectResponse(f"{st['app_url'] if st else get_settings().public_app_url}?{urlencode(q)}#marketing", 302,
                            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@public.get("/login/callback")
async def login_callback(state: str = "", code: str = "", error: str = "", error_description: str = ""):
    return await _login_back(state, code=code, error=error_description or error)


@public.get("/login/wordpress/{state}")
async def login_wordpress(state: str, site_url: str = "", user_login: str = "", password: str = ""):
    return await _login_back(state, wp={"site_url": site_url, "user_login": user_login, "password": password})


# ------------------------------------------------------------------ dagsplan
class ScheduleIn(BaseModel):
    on: bool
    slots: dict[str, str] = {}


@router.get("/b/{bid}/schedule")
async def get_schedule(x: Biz = Depends(biz)):
    runs = (await x.db.scalars(select(MkRun).order_by(MkRun.id.desc()).limit(60))).all()
    return {**schedule.clean_schedule(x.b.schedule), "names": {k: v[0] for k, v in schedule.SLOTS.items()}, "ai_slots": schedule.AI_WORK, "level": x.b.level,
            "runs": [_dict(r, "id", "slot", "day", "status", "attempts", "output", "job_id", "updated_at") for r in runs]}


@router.put("/b/{bid}/schedule")
async def put_schedule(body: ScheduleIn, x: Biz = Depends(biz)):
    x.b.schedule = schedule.clean_schedule(body.model_dump())
    await x.db.commit()
    n = await schedule.apply(x.db, x.b)
    await audit(x.db, "user", "marketing.schedule", f"mk:{x.b.id}", "on" if body.on else "off")
    return {**schedule.clean_schedule(x.b.schedule), "automations": n}


@router.post("/b/{bid}/schedule/{slot}/run")
async def run_slot(slot: str, x: Biz = Depends(biz)):
    uid, bid = x.user.id, x.b.id
    await x.db.commit()
    with ok:
        out = await schedule.run_slot(uid, bid, slot)
        return {"ran": out is not None, "text": out if out is not None else "Punktet er allerede kørt i dag"}


# ------------------------------------------------------------------ offentlige adresser (uden login, kun hemmelige nøgler)
_PAGE = """<!doctype html><html lang="da"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Afmelding</title>
<body style="font:17px/1.5 system-ui;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#1a1a1a">{0}</body></html>"""


@public.get("/unsubscribe/{token}", response_class=HTMLResponse)
async def unsubscribe_page(token: str):
    """Mailprogrammer åbner links på forhånd, så selve afmeldingen sker først ved et tryk på knappen."""
    return HTMLResponse(_PAGE.format('<h1>Afmeld</h1><p>Tryk for at afmelde dig mails fra os.</p><form method="post"><button style="font:inherit;padding:.7rem 1.4rem">Afmeld mig</button></form>'),
                        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@public.post("/unsubscribe/{token}", response_class=HTMLResponse)
async def unsubscribe(token: str):
    name = await mailing.unsubscribe(token)
    return HTMLResponse(_PAGE.format(f"<h1>Du er afmeldt</h1><p>Du får ikke flere mails fra {html.escape(name)}.</p>" if name else "<h1>Linket virker ikke</h1><p>Svar på mailen, så bliver du afmeldt.</p>"),
                        status_code=200 if name else 404)


@public.get("/c/{token}/{i}")
async def click(token: str, i: int, request: Request):
    url = await mailing.click(token, i)
    if not url:
        raise HTTPException(404, "Linket findes ikke")
    return RedirectResponse(url, 302, headers={"Cache-Control": "no-store"})


@public.get("/asset/{uid}/{aid}")
async def public_asset(uid: int, aid: int, e: int, s: str):
    """Godkendt billede til en platform, der selv henter det. Kræver en underskrevet, tidsbegrænset adresse."""
    if not media.check_sig(uid, aid, e, s):
        raise HTTPException(403, "Ugyldig eller udløbet adresse")
    async with system_session(SessionLocal) as db:
        a = await db.get(MkAsset, aid)
        if a is None or a.user_id != uid or a.status != "approved" or not a.data:
            raise HTTPException(404, "Findes ikke")
        raw, mime = media.decode(a)
    return Response(raw, media_type=mime, headers={"X-Content-Type-Options": "nosniff"})
