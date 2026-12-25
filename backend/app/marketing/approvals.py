"""Godkendelser i JARVIS' fælles indbakke (`approvals`). Kun serveren kan oprette dem, og de er bundet til én virksomhed."""
from __future__ import annotations

from sqlalchemy import select

from app.core.policy import Risk
from app.db.models import Approval
from app.marketing.core import now
from app.marketing.models import MkBusiness

TOOLS = {"mk_publish_now": "opslag", "mk_mailing_now": "e-mail", "mk_ad_now": "annonce", "mk_seo_now": "hjemmeside"}


async def ask(db, b: MkBusiness, tool: str, args: dict, summary: str, reason: str, by: str, *, money: bool = False) -> Approval:
    """Bed om et ja. Findes der allerede en ventende anmodning om det samme, genbruges den."""
    from app.services.notify import notify
    full = {"_business": b.id, **args}
    for a in (await db.scalars(select(Approval).where(Approval.tool == tool, Approval.status == "pending"))).all():
        if a.args == full:
            return a
    a = Approval(agent=by if by.startswith("mk_") else "mk_director", tool=tool, args=full, reason=reason,
                 risk=int(Risk.CONSEQUENTIAL if money else Risk.EXTERNAL), summary=f"{b.name}: {summary}"[:1000])
    db.add(a)
    await db.commit()
    await notify(db, "SUCCESS MARKETING beder om godkendelse", a.summary, level="warning", link="/marketing")
    return a


async def pending(db, business_id: int | None = None) -> list[Approval]:
    rows = (await db.scalars(select(Approval).where(Approval.status == "pending", Approval.tool.in_(tuple(TOOLS)))
                             .order_by(Approval.id.desc()).limit(200))).all()
    return [a for a in rows if business_id is None or (a.args or {}).get("_business") == business_id]


async def close(db, business_id: int, tool: str, match: dict, status: str = "executed", *, keep: int | None = None) -> None:
    """Brugeren klarede det et andet sted (fx i kalenderen), eller indholdet blev ændret: ryd de ventende anmodninger."""
    for a in await pending(db, business_id):
        if a.tool == tool and a.id != keep and all((a.args or {}).get(k) == v for k, v in match.items()):
            a.status, a.decided_at = status, now()
