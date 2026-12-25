"""Baggrundsopgaver for SUCCESS MARKETING i JARVIS' fælles kørsel (app/infra): udsendelser, hjemmeside, SEO og datahentning."""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from app.infra import runtime as R
from app.infra.registry import TaskContext, handler
from app.marketing import policy as POL
from app.marketing.core import now
from app.marketing.scope import business_session


async def live(user_id: int, business_id: int) -> None:
    """Nødstoppet, tjekket lige før noget forlader systemet. Stoppet → opgaven afsluttes og kan godkendes på ny."""
    from app.db.session import SessionLocal
    async with business_session(SessionLocal, user_id, business_id) as db:
        try:
            await POL.ensure_running(db, user_id, business_id)
        except (POL.Stopped, LookupError) as e:
            raise R.PermanentError(str(e)) from e


def _ids(*keys: str):
    def check(p: dict) -> dict:
        try:
            return {k: int(p[k]) for k in ("business_id", *keys)}
        except (KeyError, TypeError, ValueError) as e:
            raise R.PermanentError("Opgaven mangler virksomhed eller indhold") from e
    return check


@handler("mk.mailing", worker="cloud", risk=R.HIGH, description="Send nyhedsbrev til modtagere med samtykke", validate=_ids("mailing_id"), timeout_s=280, max_attempts=3)
async def mailing(ctx: TaskContext) -> dict:
    from app.db.session import SessionLocal
    from app.infra.service import enqueue
    from app.marketing import mailing as M
    p = ctx.payload
    await live(ctx.user_id, p["business_id"])
    try:
        out = await M.deliver_batch(ctx.user_id, p["business_id"], p["mailing_id"], cancelled=ctx.check_cancel)
    except (POL.Stopped, LookupError) as e:
        raise R.PermanentError(str(e)) from e
    if out["left"]:                              # resten i næste portion; er dagens loft nået, venter den en time
        async with business_session(SessionLocal, ctx.user_id, p["business_id"]) as db:
            from app.marketing.models import MkMailing
            m = await db.get(MkMailing, p["mailing_id"])
            if m and m.status in ("sending", "active"):
                wait = timedelta(minutes=1) if out["sent"] else timedelta(hours=1)
                await enqueue(db, ctx.user_id, "mk.mailing", p, title=m.name, idempotency_key=f"mk-mail-{m.id}-n{ctx.task_id}", run_after=now() + wait, approved=True)
    return out


@handler("mk.website", worker="cloud", risk=R.HIGH, description="Udgiv artikel på hjemmesiden", validate=_ids("content_id"), timeout_s=120, max_attempts=1)
async def website(ctx: TaskContext) -> dict:
    from app.db.session import SessionLocal
    from app.marketing import accounts as A
    from app.marketing.models import MkContent
    from app.marketing.website import publish_article
    p = ctx.payload
    async with business_session(SessionLocal, ctx.user_id, p["business_id"]) as db:
        c = await db.scalar(select(MkContent).where(MkContent.id == p["content_id"]).with_for_update())
        if c is None or c.status != "scheduled":
            return {"skipped": "Indholdet er ikke længere planlagt"}
        try:
            await POL.ensure_running(db, ctx.user_id, p["business_id"])
            acc = await A.load(db, "wordpress")
        except (POL.Stopped, R.TaskError) as e:
            c.status, c.error = "failed", str(e)[:1000]
            await db.commit()
            raise R.PermanentError(str(e)) from e
        title, body = c.title, c.body
        c.status, c.error = "uncertain", "Forsøget blev afbrudt. Tjek hjemmesiden, før du prøver igen."      # gælder, hvis processen dør midt i kaldet
        await db.commit()
        try:
            res = await publish_article(acc, title, body)
        except R.TaskError as e:
            c.status, c.error = ("uncertain" if e.kind == "uncertain" else "failed"), str(e)[:1000]
            await db.commit()
            raise
        c.status, c.error, c.url, c.published_at = "published", "", res["url"][:500], now()
        await db.commit()
        return res


@handler("mk.seo", worker="cloud", risk=R.LOW, description="SEO-gennemgang af hjemmesiden", validate=_ids(), timeout_s=280, max_attempts=2)
async def seo_audit(ctx: TaskContext) -> dict:
    from app.db.session import SessionLocal
    from app.marketing import seo
    from app.marketing.models import MkBusiness
    async with business_session(SessionLocal, ctx.user_id, ctx.payload["business_id"]) as db:
        b = await db.get(MkBusiness, ctx.payload["business_id"])
        if b is None:
            raise R.PermanentError("Virksomheden findes ikke")
        return await seo.audit_site(db, b)


@handler("mk.sync", worker="cloud", risk=R.LOW, description="Hent nøgletal", validate=_ids(), timeout_s=200, max_attempts=2)
async def sync(ctx: TaskContext) -> dict:
    from app.db.session import SessionLocal
    from app.marketing.models import MkBusiness
    from app.marketing.schedule import sync_all
    async with business_session(SessionLocal, ctx.user_id, ctx.payload["business_id"]) as db:
        b = await db.get(MkBusiness, ctx.payload["business_id"])
        if b is None:
            raise R.PermanentError("Virksomheden findes ikke")
        return {"sources": await sync_all(db, ctx.user_id, b)}
