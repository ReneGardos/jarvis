"""Brugeradministration (super-admin: alle; org-admin: egen organisation).

Reglerne håndhæves af app/services/accounts.check_admin_change. Admin-ruter arbejder på tværs af brugere og bruger
derfor system_session – men kun til tabeller uden brugerdata (users, organizations, auth_sessions).
Undtagelse: ejeren (super_admin) kan LÆSE en brugers data via GET /users/{id}/data. Det sker gennem brugerens egen
tenant-session (kun læsning), hver visning logges som `admin.data_viewed`, og brugeren kan se loggen
(GET /api/auth/data-access). Org-admins kan aldrig læse andres data.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update

from app.api.deps import require_role
from app.core.security import hash_password
from app.db.models import Assistant, AuthSession, Organization, User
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
            "email_verified": u.email_verified_at is not None, "created_at": u.created_at, "last_login": last_login}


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
    password: str
    display_name: str = ""
    role: str = "user"
    org_id: int | None = None
    assistant_name: str = "Jarvis"


@router.post("/users")
async def create_user(body: CreateUserIn, me: User = Depends(ADMIN)):
    try:
        email = accounts.normalize_email(body.email)
        pw = hash_password(body.password)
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
                 role=body.role, status="active", org_id=org_id, email_verified_at=datetime.now(timezone.utc))
        db.add(u)
        await db.commit()
        await audit(db, f"admin:{me.id}", "admin.user_created", email, user_id=me.id)
    async with user_session(SessionLocal, u.id) as udb:
        udb.add(Assistant(name=(body.assistant_name or "Jarvis")[:60]))
        await udb.commit()
    return _row(u)


class UpdateUserIn(BaseModel):
    display_name: str | None = None
    role: str | None = None
    status: str | None = None
    org_id: int | None = None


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
