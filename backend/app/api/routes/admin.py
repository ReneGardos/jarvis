"""Brugeradministration (super-admin: alle; org-admin: egen organisation).

Reglerne håndhæves af app/services/accounts.check_admin_change. Admin-ruter arbejder på tværs af brugere og bruger
derfor system_session – men kun til tabeller uden brugerdata (users, organizations, auth_sessions).
Undtagelse: ejeren (super_admin) kan LÆSE en brugers data via GET /users/{id}/data. Det sker gennem brugerens egen
tenant-session (kun læsning), hver visning logges som `admin.data_viewed`, og brugeren kan se loggen
(GET /api/auth/data-access). Org-admins kan aldrig læse andres data.
"""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update

from app.api.deps import require_role
from app.core.security import hash_password
from app.db.models import Assistant, AuthSession, AuthToken, Organization, SyncDoc, UsageRecord, User
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session
from app.services import accounts
from app.services.audit import audit

router = APIRouter(prefix="/api/admin", tags=["admin"])
ADMIN = require_role("org_admin")


def _actor(u: User) -> accounts.Actor:
    return accounts.Actor(u.id, u.role, u.org_id)


def _target(u: User) -> accounts.Target:
    return accounts.Target(u.id, u.role, u.org_id, u.status)


def _row(u: User, last_login=None) -> dict:
    return {"id": u.id, "email": u.email, "name": u.display_name, "role": u.role, "status": u.status, "org_id": u.org_id,
            "email_verified": u.email_verified_at is not None, "created_at": u.created_at, "last_login": last_login,
            "features": getattr(u, "features", None)}


async def _invite(db, u: User) -> str:
    """Nyt invitationslink (7 dage). Gamle ubrugte invitationer til samme bruger annulleres."""
    await db.execute(update(AuthToken).where(AuthToken.user_id == u.id, AuthToken.purpose == "invite",
                                             AuthToken.used_at.is_(None)).values(used_at=datetime.now(timezone.utc)))
    raw, hashed = accounts.new_token()
    db.add(AuthToken(id=hashed, user_id=u.id, purpose="invite", expires_at=accounts.token_expiry("invite")))
    await db.commit()
    return raw


@router.get("/users")
async def list_users(status: str | None = None, me: User = Depends(ADMIN)):
    async with system_session(SessionLocal) as db:
        q = select(User).order_by(User.created_at.desc()).limit(500)
        if me.role != "super_admin":
            q = q.where(User.org_id == me.org_id)
        if status:
            q = q.where(User.status == status)
        users = (await db.scalars(q)).all()
        last = {}
        if users:
            last = dict((await db.execute(select(AuthSession.user_id, func.max(AuthSession.created_at))
                                          .where(AuthSession.user_id.in_([u.id for u in users]))
                                          .group_by(AuthSession.user_id))).all())
        return [_row(u, last.get(u.id)) for u in users]


class CreateUserIn(BaseModel):
    email: str
    password: str | None = None       # uden adgangskode: brugeren får et invitationslink og vælger selv
    display_name: str = ""
    role: str = "user"
    org_id: int | None = None
    assistant_name: str = "Jarvis"
    features: list[str] | None = None


@router.post("/users")
async def create_user(body: CreateUserIn, me: User = Depends(ADMIN)):
    try:
        email = accounts.normalize_email(body.email)
        pw = hash_password(body.password or secrets.token_urlsafe(32))   # tilfældig = ubrugelig, til invitationen er brugt
        features = accounts.clean_features(body.features)
    except ValueError as e:
        raise HTTPException(400, str(e))
    org_id = body.org_id if me.role == "super_admin" else me.org_id
    # Opret-reglen er den samme som "giv rolle": en org-admin kan kun lave user/restricted i egen organisation
    try:
        accounts.check_admin_change(_actor(me), accounts.Target(-1, "user", org_id), new_role=body.role)
    except (PermissionError, ValueError) as e:
        raise HTTPException(403 if isinstance(e, PermissionError) else 400, str(e))
    async with system_session(SessionLocal) as db:
        if await db.scalar(select(User.id).where(User.email == email)):
            raise HTTPException(409, "E-mailen er allerede i brug")
        if org_id is not None and not await db.get(Organization, org_id):
            raise HTTPException(400, "Organisationen findes ikke")
        u = User(email=email, password_hash=pw, display_name=(body.display_name or email.split("@")[0])[:100],
                 role=body.role, status="active", org_id=org_id, email_verified_at=datetime.now(timezone.utc), features=features)
        db.add(u)
        await db.commit()
        await audit(db, f"admin:{me.id}", "admin.user_created", email, user_id=me.id)
        token = None if body.password else await _invite(db, u)
    async with user_session(SessionLocal, u.id) as udb:
        udb.add(Assistant(name=(body.assistant_name or "Jarvis")[:60]))
        await udb.commit()
    return {**_row(u), **({"invite_token": token} if token else {})}


class UpdateUserIn(BaseModel):
    display_name: str | None = None
    role: str | None = None
    status: str | None = None
    org_id: int | None = None
    features: list[str] | None = None
    all_features: bool | None = None     # True = giv alle funktioner (features = NULL)


@router.patch("/users/{uid}")
async def update_user(uid: int, body: UpdateUserIn, me: User = Depends(ADMIN)):
    async with system_session(SessionLocal) as db:
        u = await db.get(User, uid)
        if not u or not accounts.can_view_user(_actor(me), _target(u)):
            raise HTTPException(404, "Brugeren findes ikke")
        supers = await db.scalar(select(func.count()).select_from(User).where(User.role == "super_admin", User.status == "active"))
        try:
            accounts.check_admin_change(_actor(me), _target(u), new_role=body.role, new_status=body.status,
                                        active_super_admins=supers or 0)
            if body.org_id is not None and me.role != "super_admin":
                raise PermissionError("Kun en super-admin kan flytte brugere mellem organisationer")
        except (PermissionError, ValueError) as e:
            raise HTTPException(403 if isinstance(e, PermissionError) else 400, str(e))
        changes = body.model_dump(exclude_none=True)
        if changes.pop("all_features", None):
            changes["features"] = None
            u.features = None
        elif "features" in changes:
            try:
                changes["features"] = accounts.clean_features(changes["features"])
            except ValueError as e:
                raise HTTPException(400, str(e))
        if "display_name" in changes:
            changes["display_name"] = changes["display_name"].strip()[:100]
            if not changes["display_name"]:
                raise HTTPException(400, "Navnet må ikke være tomt")
        for k, v in changes.items():
            setattr(u, k, v)
        if body.status == "suspended":  # log brugeren ud overalt med det samme
            await db.execute(update(AuthSession).where(AuthSession.user_id == u.id).values(revoked=True))
        await audit(db, f"admin:{me.id}", "admin.user_updated", u.email, details=changes, user_id=me.id)
        return _row(u)


class ResetPasswordIn(BaseModel):
    new_password: str


@router.post("/users/{uid}/reset-password")
async def admin_reset_password(uid: int, body: ResetPasswordIn, me: User = Depends(ADMIN)):
    """Til installationer uden e-mail: admin sætter en midlertidig adgangskode, og alle sessioner logges ud."""
    async with system_session(SessionLocal) as db:
        u = await db.get(User, uid)
        if not u or not accounts.can_view_user(_actor(me), _target(u)):
            raise HTTPException(404, "Brugeren findes ikke")
        try:
            accounts.check_admin_change(_actor(me), _target(u))
            u.password_hash = hash_password(body.new_password)
        except (PermissionError, ValueError) as e:
            raise HTTPException(403 if isinstance(e, PermissionError) else 400, str(e))
        u.failed_logins, u.locked_until = 0, None
        await db.execute(update(AuthSession).where(AuthSession.user_id == u.id).values(revoked=True))
        await audit(db, f"admin:{me.id}", "admin.password_reset", u.email, user_id=me.id)
        return {"ok": True}


@router.post("/users/{uid}/invite", summary="Nyt invitationslink: brugeren vælger selv adgangskode (7 dage)")
async def admin_invite(uid: int, me: User = Depends(ADMIN)):
    async with system_session(SessionLocal) as db:
        u = await db.get(User, uid)
        if not u or not accounts.can_view_user(_actor(me), _target(u)):
            raise HTTPException(404, "Brugeren findes ikke")
        try:
            accounts.check_admin_change(_actor(me), _target(u))
        except PermissionError as e:
            raise HTTPException(403, str(e))
        token = await _invite(db, u)
        await audit(db, f"admin:{me.id}", "admin.invite", u.email, user_id=me.id)
        return {"invite_token": token, "expires_in_days": accounts.TOKEN_TTL["invite"].days}


@router.post("/users/{uid}/logout", summary="Log brugeren ud på alle enheder")
async def admin_logout_user(uid: int, me: User = Depends(ADMIN)):
    async with system_session(SessionLocal) as db:
        u = await db.get(User, uid)
        if not u or not accounts.can_view_user(_actor(me), _target(u)):
            raise HTTPException(404, "Brugeren findes ikke")
        try:
            accounts.check_admin_change(_actor(me), _target(u))
        except PermissionError as e:
            raise HTTPException(403, str(e))
        await db.execute(update(AuthSession).where(AuthSession.user_id == uid).values(revoked=True))
        await audit(db, f"admin:{me.id}", "admin.user_logout", u.email, user_id=me.id)
        return {"ok": True}


@router.get("/users/{uid}/usage", summary="Brug pr. bruger: aktivitet, enheder, mængder og AI-forbrug (ingen indhold)")
async def admin_user_usage(uid: int, me: User = Depends(ADMIN)):
    from datetime import timedelta
    async with system_session(SessionLocal) as db:
        u = await db.get(User, uid)
        if not u or not accounts.can_view_user(_actor(me), _target(u)):
            raise HTTPException(404, "Brugeren findes ikke")
        now = datetime.now(timezone.utc)
        sess = (await db.scalars(select(AuthSession).where(AuthSession.user_id == uid).order_by(AuthSession.created_at.desc()).limit(200))).all()
        active = [x for x in sess if not x.revoked and (x.expires_at if x.expires_at.tzinfo else x.expires_at.replace(tzinfo=timezone.utc)) > now]
        docs = (await db.scalars(select(SyncDoc).where(SyncDoc.user_id == uid))).all()
        counts = {d.collection: len(d.data or []) for d in docs if d.collection.removeprefix("bak.") != "health"}   # sundhed er krypteret og vises ikke
        msgs = sum(len([m for m in (c or {}).get("messages", []) if m.get("role") == "user"])
                   for d in docs if d.collection == "conversations" for c in (d.data or []) if isinstance(c, dict))
        synced = max((d.updated_at for d in docs if d.updated_at), default=None)
        since = now - timedelta(days=30)
        agg = (await db.execute(select(func.count(), func.coalesce(func.sum(UsageRecord.tokens_in + UsageRecord.tokens_out), 0),
                                       func.coalesce(func.sum(UsageRecord.cost_dkk), 0.0))
                                .where(UsageRecord.user_id == uid, UsageRecord.ts >= since))).one()
    def dev(ua: str) -> str:
        ua = ua or ""
        return ("iPhone" if "iPhone" in ua else "iPad" if "iPad" in ua else "Android" if "Android" in ua else
                "Mac" if "Macintosh" in ua else "Windows" if "Windows" in ua else "Enhed")
    return {"last_login": sess[0].created_at if sess else None, "last_sync": synced, "logins_30d": sum(1 for x in sess if x.created_at and
            (x.created_at if x.created_at.tzinfo else x.created_at.replace(tzinfo=timezone.utc)) >= since),
            "devices": [{"device": dev(x.user_agent), "since": x.created_at} for x in active[:10]],
            "counts": counts, "messages": msgs, "data_kb": round(sum(d.bytes or 0 for d in docs) / 1024),
            "ai_30d": {"calls": int(agg[0] or 0), "tokens": int(agg[1] or 0), "cost_dkk": round(float(agg[2] or 0), 2)}}


@router.get("/users/{uid}/data", summary="Læs en brugers data (kun ejeren; logges og kan ses af brugeren)")
async def admin_view_user_data(uid: int, me: User = Depends(require_role("super_admin"))):
    from app.api.routes.auth import collect_user_data
    async with system_session(SessionLocal) as db:
        u = await db.get(User, uid)
        if not u:
            raise HTTPException(404, "Brugeren findes ikke")
        await audit(db, f"admin:{me.id}", "admin.data_viewed", u.email, details={"user_id": uid}, user_id=me.id)
    async with user_session(SessionLocal, uid) as udb:
        data = await collect_user_data(udb, u)
        await udb.rollback()   # kun læsning
    return data


@router.delete("/users/{uid}", summary="Slet en bruger og ALLE brugerens data permanent (kun ejeren)")
async def admin_delete_user(uid: int, me: User = Depends(require_role("super_admin"))):
    async with system_session(SessionLocal) as db:
        u = await db.get(User, uid)
        if not u:
            raise HTTPException(404, "Brugeren findes ikke")
        if u.id == me.id:
            raise HTTPException(403, "Du kan ikke slette din egen konto herfra")
        supers = await db.scalar(select(func.count()).select_from(User).where(User.role == "super_admin", User.status == "active"))
        try:  # samme regel som at suspendere: den sidste aktive ejer kan aldrig fjernes
            accounts.check_admin_change(_actor(me), _target(u), new_status="suspended", active_super_admins=supers or 0)
        except (PermissionError, ValueError) as e:
            raise HTTPException(403, str(e))
        email = u.email
    try:  # vektorer i Qdrant (selvhostet) – databasen sletter resten via ON DELETE CASCADE
        from app.memory.vectorstore import vectors
        for col in ("memories", "documents"):
            await vectors.delete(col, flt={}, user_id=uid)
    except Exception:
        pass
    async with system_session(SessionLocal) as db:
        await db.execute(delete(User).where(User.id == uid))
        await audit(db, f"admin:{me.id}", "admin.user_deleted", email, user_id=me.id)
    return {"ok": True}


class OrgIn(BaseModel):
    name: str


@router.get("/features", summary="Funktioner ejeren kan give pr. bruger")
async def list_features(me: User = Depends(ADMIN)):
    return [{"key": k, "label": v} for k, v in accounts.FEATURES.items()]


@router.get("/organizations", dependencies=[Depends(require_role("super_admin"))])
async def list_orgs():
    async with system_session(SessionLocal) as db:
        return [{"id": o.id, "name": o.name} for o in (await db.scalars(select(Organization).order_by(Organization.name))).all()]


@router.post("/organizations")
async def create_org(body: OrgIn, me: User = Depends(require_role("super_admin"))):
    if not body.name.strip():
        raise HTTPException(400, "Navn mangler")
    async with system_session(SessionLocal) as db:
        o = Organization(name=body.name.strip()[:200])
        db.add(o)
        await db.commit()
        await audit(db, f"admin:{me.id}", "admin.org_created", o.name, user_id=me.id)
        return {"id": o.id, "name": o.name}
