"""Hvem en bruger kan finde i Jarvis: dem, man er forbundet med, dem, man deler projekt med – og for en administrator brugerne.
Ingen andre kan findes, og det siges aldrig, om en mail har en konto."""
from __future__ import annotations

from sqlalchemy import and_, or_, select

from app.db.models import SharedMember, SharedProject, User, UserContact

MAX_PENDING = 50


def name_of(u: User) -> str:
    return u.display_name or u.email.split("@")[0]


def to_me(user: User):
    """Rækker, hvor en anden har spurgt denne bruger (på mail kun, når mailen er bekræftet)."""
    by_mail = and_(UserContact.other_id.is_(None), UserContact.email == (user.email or "").lower())
    return or_(UserContact.other_id == user.id, by_mail) if user.email_verified_at else UserContact.other_id == user.id


async def people(db, user: User) -> list[dict]:
    via: dict[int, str] = {}
    mine = select(SharedMember.project_id).where(SharedMember.user_id == user.id, SharedMember.status == "active")
    own = select(SharedProject.id).where(SharedProject.owner_id == user.id)
    for i in (await db.scalars(select(SharedProject.owner_id).where(SharedProject.id.in_(mine)))).all():
        via[i] = "projekt"
    for i in (await db.scalars(select(SharedMember.user_id).where(or_(SharedMember.project_id.in_(mine), SharedMember.project_id.in_(own)),
                                                                 SharedMember.status == "active", SharedMember.user_id.is_not(None)))).all():
        via[i] = "projekt"
    rows = (await db.scalars(select(UserContact).where(UserContact.status == "active", or_(UserContact.user_id == user.id, UserContact.other_id == user.id)))).all()
    for r in rows:
        via[r.other_id if r.user_id == user.id else r.user_id] = "kontakt"
    q = select(User).where(User.status == "active", User.id != user.id)
    if (user.role or "user") == "org_admin" and user.org_id is not None:
        q = q.where(or_(User.org_id == user.org_id, User.id.in_(list(via) or [0])))
    elif (user.role or "user") != "super_admin":
        q = q.where(User.id.in_(list(via) or [0]))
    users = (await db.scalars(q.limit(1000))).all()
    return sorted(({"user_id": u.id, "name": name_of(u), "email": u.email, "via": via.get(u.id, "bruger")} for u in users), key=lambda x: x["name"].lower())
