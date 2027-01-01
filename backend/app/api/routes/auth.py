from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import client_ip, current_user
from app.core.config import get_settings
from app.core.security import create_token, decode_token, hash_password, verify_password
from app.db.models import Assistant, AuthSession, AuthToken, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import system_session, user_session
from app.services import accounts
from app.services.audit import audit
from app.services.notify import email_to, smtp_configured

router = APIRouter(prefix="/api/auth", tags=["auth"])
MAX_FAILED, LOCK_MINUTES = 5, 15
# Bruges når e-mailen ikke findes, så login tager lige lang tid uanset om kontoen eksisterer (ingen e-mail-afsløring)
_DUMMY_HASH = hash_password("dummy-adgangskode-til-timing")


class LoginIn(BaseModel):
    email: str
    password: str


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


@router.post("/login", summary="Log ind og få et adgangstoken")
async def login(body: LoginIn, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    s = get_settings()
    user = await db.scalar(select(User).where(User.email == body.email.lower().strip()))
    now = datetime.now(timezone.utc)
    if user and user.locked_until and user.locked_until > now:
        raise HTTPException(429, "For mange forsøg – prøv igen om lidt")
    ok = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)
    if not user or not ok:
        if user:
            user.failed_logins += 1
            if user.failed_logins >= MAX_FAILED:
                user.locked_until, user.failed_logins = now + timedelta(minutes=LOCK_MINUTES), 0
        await audit(db, "anonymous", "auth.login_failed", body.email, "deny", ip=client_ip(request))
        raise HTTPException(401, "Forkert e-mail eller adgangskode")
    user.failed_logins, user.locked_until = 0, None
    if (user.status or "active") != "active":
        await db.commit()
        raise HTTPException(403, "Kontoen er suspenderet" if user.status == "suspended" else
                            "Kontoen afventer godkendelse" + (" eller bekræftelse af e-mail" if smtp_configured() else ""))
    await audit(db, "user", "auth.login", user.email, "allow", ip=client_ip(request), commit=False)
    return await _start_session(user, request, response, db)


async def _start_session(user: User, request: Request, response: Response, db: AsyncSession) -> dict:
    s = get_settings()
    now = datetime.now(timezone.utc)
    sid = secrets.token_urlsafe(32)
    db.add(AuthSession(id=sid, user_id=user.id, user_agent=request.headers.get("user-agent", "")[:300],
                       ip=client_ip(request), expires_at=now + timedelta(minutes=s.jwt_ttl_minutes)))
    await db.commit()
    token = create_token(user.id, sid, s.jwt_secret, s.jwt_ttl_minutes)
    # App og API på forskellige domæner (github.io → vercel.app) kræver SameSite=None; Secure. Safari blokerer ofte
    # tredjepartscookies, så Lite-appen bruger i stedet det returnerede bearer-token.
    cross = s.cross_site_cookies
    response.set_cookie("jarvis_token", token, httponly=True, secure=cross or request.url.scheme == "https",
                        samesite="none" if cross else "strict", max_age=s.jwt_ttl_minutes * 60)
    return {"access_token": token, "token_type": "bearer", "user": _me(user)}


@router.post("/renew", summary="Forny login, mens det stadig gælder")
async def renew(request: Request, response: Response, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Samme session med ny udløbstid, så man kun skal logge ind igen efter lang tid uden brug. En session, der er
    udløbet eller logget ud, er allerede afvist i current_user. Et fjernsyn beholder sin egen, kortere frist."""
    s = get_settings()
    token = request.headers.get("authorization", "").removeprefix("Bearer ") or request.cookies.get("jarvis_token", "")
    sid = decode_token(token, s.jwt_secret).session_id
    done = await db.execute(update(AuthSession).where(
        AuthSession.id == sid, AuthSession.revoked.is_(False), AuthSession.user_agent.not_like("Fjernsyn:%"),
    ).values(expires_at=datetime.now(timezone.utc) + timedelta(minutes=s.jwt_ttl_minutes)))
    await db.commit()
    if not done.rowcount:
        return {"renewed": False}
    new = create_token(user.id, sid, s.jwt_secret, s.jwt_ttl_minutes)
    if request.cookies.get("jarvis_token"):
        cross = s.cross_site_cookies
        response.set_cookie("jarvis_token", new, httponly=True, secure=cross or request.url.scheme == "https",
                            samesite="none" if cross else "strict", max_age=s.jwt_ttl_minutes * 60)
    return {"renewed": True, "access_token": new, "token_type": "bearer"}


@router.post("/logout")
async def logout(request: Request, response: Response, user: User = Depends(current_user),
                 db: AsyncSession = Depends(get_db)):
    token = request.headers.get("authorization", "").removeprefix("Bearer ") or request.cookies.get("jarvis_token", "")
    data = decode_token(token, get_settings().jwt_secret)
    await db.execute(update(AuthSession).where(AuthSession.id == data.session_id).values(revoked=True))
    await audit(db, "user", "auth.logout", user.email)
    response.delete_cookie("jarvis_token")
    return {"ok": True}


def _me(user: User) -> dict:
    return {"id": user.id, "email": user.email, "name": user.display_name, "language": user.language, "role": user.role,
            "status": user.status, "org_id": user.org_id, "timezone": user.timezone, "avatar_url": user.avatar_url,
            "email_verified": user.email_verified_at is not None, "preferences": user.preferences or {},
            "features": getattr(user, "features", None)}


@router.get("/me")
async def me(user: User = Depends(current_user)):
    return _me(user)


@router.post("/password")
async def change_password(body: PasswordIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Nuværende adgangskode er forkert")
    try:
        user.password_hash = hash_password(body.new_password)
    except ValueError as e:
        raise HTTPException(400, str(e))
    # Log alle andre sessioner ud
    await db.execute(update(AuthSession).where(AuthSession.user_id == user.id).values(revoked=True))
    await audit(db, "user", "auth.password_changed", user.email)
    return {"ok": True, "message": "Adgangskode ændret – log ind igen"}


@router.get("/sessions")
async def sessions(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(AuthSession).where(AuthSession.user_id == user.id, AuthSession.revoked.is_(False))
                             .order_by(AuthSession.created_at.desc()))).all()
    return [{"id": r.id[:8], "user_agent": r.user_agent, "ip": r.ip, "created_at": r.created_at,
             "expires_at": r.expires_at} for r in rows]


@router.post("/sessions/revoke-all")
async def revoke_all(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(update(AuthSession).where(AuthSession.user_id == user.id).values(revoked=True))
    await audit(db, "user", "auth.revoke_all", user.email)
    return {"ok": True}


# ================= 3.0: registrering, bekræftelse, nulstilling, profil, assistent =================
class RegisterIn(BaseModel):
    email: str
    password: str
    display_name: str = ""
    assistant_name: str = "Jarvis"


GENERIC_REGISTER = {"ok": True, "message": "Tak. Hvis e-mailen ikke allerede er i brug, er kontoen oprettet og afventer "
                                           "godkendelse eller bekræftelse."}


async def _issue_token(db: AsyncSession, user: User, purpose: str) -> str:
    raw, hashed = accounts.new_token()
    db.add(AuthToken(id=hashed, user_id=user.id, purpose=purpose, expires_at=accounts.token_expiry(purpose)))
    await db.commit()
    return raw


@router.post("/register", summary="Opret en konto (afventer godkendelse eller e-mailbekræftelse)")
async def register(body: RegisterIn, request: Request, db: AsyncSession = Depends(get_db)):
    s = get_settings()
    try:
        status_ = accounts.initial_status(s.registration_mode)
        email = accounts.normalize_email(body.email)
        pw_hash = hash_password(body.password)
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    # Samme svar uanset om e-mailen findes – ellers kan man afsløre hvem der har en konto
    if await db.scalar(select(User.id).where(User.email == email)):
        await audit(db, "anonymous", "auth.register_duplicate", email, "deny", ip=client_ip(request))
        return GENERIC_REGISTER
    user = User(email=email, password_hash=pw_hash, display_name=(body.display_name or email.split("@")[0])[:100],
                role="user", status=status_)
    db.add(user)
    await db.commit()
    async with user_session(SessionLocal, user.id) as udb:
        udb.add(Assistant(name=(body.assistant_name or "Jarvis").strip()[:60] or "Jarvis"))
        await udb.commit()
    if smtp_configured():
        raw = await _issue_token(db, user, "verify_email")
        await email_to(email, "Bekræft din konto", f"Bekræft din konto:\n{s.public_app_url}#verify={raw}\n\nLinket udløber om 2 døgn.")
    await audit(db, "anonymous", "auth.register", email, "allow", ip=client_ip(request), user_id=user.id)
    return GENERIC_REGISTER


class TokenIn(BaseModel):
    token: str


@router.post("/verify-email")
async def verify_email(body: TokenIn, db: AsyncSession = Depends(get_db)):
    row = await db.get(AuthToken, accounts.hash_token(body.token))
    if not accounts.token_valid(row, "verify_email"):
        raise HTTPException(400, "Linket er ugyldigt eller udløbet")
    user = await db.get(User, row.user_id)
    row.used_at = datetime.now(timezone.utc)
    user.email_verified_at = row.used_at
    if accounts.activates_on_verify(get_settings().registration_mode) and user.status == "pending":
        user.status = "active"
    await audit(db, "user", "auth.email_verified", user.email, user_id=user.id)
    return {"ok": True, "status": user.status}


class ResetRequestIn(BaseModel):
    email: str


@router.post("/password-reset/request")
async def password_reset_request(body: ResetRequestIn, request: Request, db: AsyncSession = Depends(get_db)):
    msg = {"ok": True, "message": "Hvis kontoen findes, er der sendt et link til nulstilling."}
    if not smtp_configured():
        return {"ok": False, "message": "E-mail er ikke sat op på serveren. Bed en administrator om at nulstille din adgangskode."}
    try:
        email = accounts.normalize_email(body.email)
    except ValueError:
        return msg
    user = await db.scalar(select(User).where(User.email == email))
    if user and user.status != "suspended":
        raw = await _issue_token(db, user, "reset_password")
        await email_to(email, "Nulstil adgangskode", f"Nulstil din adgangskode:\n{get_settings().public_app_url}#reset={raw}\n\n"
                                                     "Linket udløber om 1 time. Har du ikke bedt om det, så ignorer mailen.")
        await audit(db, "anonymous", "auth.reset_requested", email, ip=client_ip(request), user_id=user.id)
    return msg


class ResetConfirmIn(BaseModel):
    token: str
    new_password: str


@router.post("/password-reset/confirm")
async def password_reset_confirm(body: ResetConfirmIn, db: AsyncSession = Depends(get_db)):
    row = await db.get(AuthToken, accounts.hash_token(body.token))
    if not accounts.token_valid(row, "reset_password"):
        raise HTTPException(400, "Linket er ugyldigt eller udløbet")
    user = await db.get(User, row.user_id)
    try:
        user.password_hash = hash_password(body.new_password)
    except ValueError as e:
        raise HTTPException(400, str(e))
    row.used_at = datetime.now(timezone.utc)
    user.failed_logins, user.locked_until = 0, None
    await db.execute(update(AuthSession).where(AuthSession.user_id == user.id).values(revoked=True))
    await audit(db, "user", "auth.password_reset", user.email, user_id=user.id)
    return {"ok": True, "message": "Adgangskoden er ændret – log ind igen"}


# ---------- Invitation: ejeren sender et link, brugeren vælger selv adgangskode og er logget ind med det samme ----------
class InviteAcceptIn(BaseModel):
    token: str
    new_password: str


async def _invite_user(db: AsyncSession, token: str):
    row = await db.get(AuthToken, accounts.hash_token(token or ""))
    if not accounts.token_valid(row, "invite"):
        raise HTTPException(400, "Linket er ugyldigt, brugt eller udløbet. Bed ejeren om et nyt.")
    user = await db.get(User, row.user_id)
    if not user or user.status == "suspended":
        raise HTTPException(403, "Kontoen er spærret")
    return row, user


@router.post("/invite/check", summary="Hvem er invitationen til? (navn og e-mail til velkomstskærmen)")
async def invite_check(body: TokenIn, db: AsyncSession = Depends(get_db)):
    _, user = await _invite_user(db, body.token)
    return {"email": user.email, "name": user.display_name}


@router.post("/invite/accept", summary="Vælg adgangskode via invitationen og log ind")
async def invite_accept(body: InviteAcceptIn, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    row, user = await _invite_user(db, body.token)
    try:
        user.password_hash = hash_password(body.new_password)
    except ValueError as e:
        raise HTTPException(400, str(e))
    now = datetime.now(timezone.utc)
    row.used_at = now
    user.failed_logins, user.locked_until = 0, None
    user.email_verified_at = user.email_verified_at or now
    if user.status == "pending":
        user.status = "active"
    await db.execute(update(AuthSession).where(AuthSession.user_id == user.id).values(revoked=True))
    await audit(db, "user", "auth.invite_accepted", user.email, ip=client_ip(request), user_id=user.id, commit=False)
    return await _start_session(user, request, response, db)


class ProfileIn(BaseModel):
    display_name: str | None = None
    language: str | None = None
    timezone: str | None = None
    avatar_url: str | None = None
    preferences: dict | None = None


@router.patch("/me")
async def update_me(body: ProfileIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from zoneinfo import ZoneInfo
    if body.timezone is not None:
        try:
            ZoneInfo(body.timezone)
        except Exception:
            raise HTTPException(400, "Ukendt tidszone")
    if body.avatar_url and not body.avatar_url.startswith("https://"):
        raise HTTPException(400, "Profilbilledet skal være en https-adresse")
    if body.preferences is not None and len(str(body.preferences)) > 20000:
        raise HTTPException(400, "Indstillingerne er for store")
    for k in ("display_name", "language", "timezone", "avatar_url", "preferences"):
        v = getattr(body, k)
        if v is not None:
            setattr(user, k, v[:100] if k == "display_name" else v[:5] if k == "language" else v)
    await db.commit()
    return _me(user)


ASSISTANT_FIELDS = ("name", "personality", "style", "language", "voice", "instructions", "enabled_agents", "model_prefs",
                    "monthly_budget_dkk", "local_only")


def _assistant(a: Assistant) -> dict:
    return {k: getattr(a, k) for k in ("id", *ASSISTANT_FIELDS)}


@router.get("/assistant")
async def get_assistant(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await db.scalar(select(Assistant))  # tenant-laget giver kun brugerens egen
    if not a:
        a = Assistant(name="Jarvis")
        db.add(a)
        await db.commit()
    return _assistant(a)


class AssistantIn(BaseModel):
    name: str | None = None
    personality: str | None = None
    style: str | None = None
    language: str | None = None
    voice: str | None = None
    instructions: str | None = None
    enabled_agents: list[str] | None = None
    model_prefs: dict | None = None
    monthly_budget_dkk: float | None = None
    local_only: bool | None = None


@router.put("/assistant")
async def update_assistant(body: AssistantIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.agents.definitions import AGENTS
    a = await db.scalar(select(Assistant)) or Assistant()
    if a.id is None:
        db.add(a)
    data = body.model_dump(exclude_none=True)
    if "name" in data and not data["name"].strip():
        raise HTTPException(400, "Assistenten skal have et navn")
    if "enabled_agents" in data and any(k not in AGENTS for k in data["enabled_agents"]):
        raise HTTPException(400, "Ukendt agent")
    if "monthly_budget_dkk" in data and not (0 <= data["monthly_budget_dkk"] <= 100000):
        raise HTTPException(400, "Budgettet skal være mellem 0 og 100.000 kr.")
    if "instructions" in data and len(data["instructions"]) > 8000:
        raise HTTPException(400, "Instruktionerne er for lange")
    limits = {"name": 60, "personality": 40, "style": 40, "language": 5, "voice": 60}
    for k, v in data.items():
        setattr(a, k, v[:limits[k]].strip() if k in limits else v)
    await db.commit()
    return _assistant(a)


class DeleteAccountIn(BaseModel):
    password: str


async def collect_user_data(db: AsyncSession, user: User) -> dict:
    """Alt der ejes af brugeren – på tværs af alle tabeller med ejerskab. `db` SKAL være en session for netop denne
    bruger (tenant-laget sikrer så, at kun dennes rækker kommer med). Adgangskode-hash, tokens og systemhemmeligheder
    kommer aldrig med. Bruges af brugerens egen eksport og af ejerens (super_admin) læseadgang."""
    from datetime import date, datetime
    from decimal import Decimal

    from app.db.models import Base
    from app.db.tenant import Owned

    def val(v):
        if isinstance(v, (datetime, date)):
            return v.isoformat()
        if isinstance(v, Decimal):
            return float(v)
        if isinstance(v, bytes):
            return None
        return v

    from app.marketing.scope import ALL, set_business
    set_business(db, ALL)                    # marketingdata for alle brugerens virksomheder (kun læsning)
    out = {"format": "jarvis-export", "version": 1, "exported_at": datetime.now().astimezone().isoformat(),
           "account": {"email": user.email, "name": user.display_name, "role": user.role, "language": user.language,
                       "timezone": getattr(user, "timezone", None), "created_at": val(getattr(user, "created_at", None))},
           "data": {}}
    for mapper in sorted(Base.registry.mappers, key=lambda m: m.class_.__tablename__):
        cls = mapper.class_
        if not issubclass(cls, Owned):
            continue
        rows = (await db.scalars(select(cls))).all()
        cols = [c.key for c in mapper.column_attrs
                if not any(x in c.key for x in ("hash", "cipher", "secret", "token", "embedding"))]   # vektorer er ikke dine data
        out["data"][cls.__tablename__] = [{k: val(getattr(r, k)) for k in cols} for r in rows]
    return out


@router.get("/export", summary="Alle dine data som JSON (dataportabilitet, GDPR art. 20)")
async def export_my_data(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.sundhed.seal import SealError, unseal
    out = await collect_user_data(db, user)
    for r in out["data"].get("sync_docs", []):          # brugerens egne sundhedsdata låses op i brugerens egen eksport – aldrig i ejerens visning
        try:
            r["data"] = unseal(r.get("collection") or "", r.get("data"))
        except SealError:
            pass
    return out


@router.get("/data-access", summary="Hvornår ejeren har set dine data")
async def my_data_access(user: User = Depends(current_user)):
    from app.db.models import AuditLog
    async with system_session(SessionLocal) as sdb:
        rows = (await sdb.scalars(select(AuditLog).where(AuditLog.action == "admin.data_viewed", AuditLog.target == user.email)
                                  .order_by(AuditLog.id.desc()).limit(50))).all()
    return [{"at": r.ts, "by": r.actor} for r in rows]


@router.delete("/me", summary="Slet kontoen og ALLE dens data permanent")
async def delete_me(body: DeleteAccountIn, response: Response, user: User = Depends(current_user),
                    db: AsyncSession = Depends(get_db)):
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(400, "Forkert adgangskode")
    if user.role == "super_admin":
        async with system_session(SessionLocal) as sdb:
            others = await sdb.scalar(select(func.count()).select_from(User).where(
                User.role == "super_admin", User.status == "active", User.id != user.id))
        if not others:
            raise HTTPException(400, "Den sidste super-admin kan ikke slette sin konto")
    uid, email = user.id, user.email
    try:  # vektorer i Qdrant (selvhostet) – databasen sletter resten via ON DELETE CASCADE
        from app.memory.vectorstore import vectors
        for col in ("memories", "documents"):
            await vectors.delete(col, flt={}, user_id=uid)
    except Exception:
        pass
    async with system_session(SessionLocal) as sdb:
        await sdb.execute(delete(User).where(User.id == uid))
        await audit(sdb, "user", "auth.account_deleted", email, user_id=None)
    response.delete_cookie("jarvis_token")
    return {"ok": True}
