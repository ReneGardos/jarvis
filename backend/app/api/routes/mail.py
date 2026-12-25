"""Mail: forbind konto, læs indbakke, send svar. Adgangskoden returneres aldrig."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.core.config import get_settings
from app.core.security import SecretVault
from app.db.models import MailAccount
from app.db.session import get_db
from app.db.models import User
from app.services import hub as H
from app.services import email_service as E
from app.services import mail as M
from app.services.audit import audit

router = APIRouter(prefix="/api/mail", tags=["mail"], dependencies=[Depends(require_feature("mail"))])


def _pub(a: MailAccount) -> dict:
    return {"email": a.email, "provider": a.provider, "imap_host": a.imap_host, "smtp_host": a.smtp_host,
            "display_name": a.display_name, "connected": True}


@router.get("/providers")
async def providers():
    return {k: {"label": v["label"], "help": v["help"]} for k, v in M.PRESETS.items()}


@router.get("/account")
async def get_account(db: AsyncSession = Depends(get_db)):
    a = await db.scalar(select(MailAccount).limit(1))
    return _pub(a) if a else {"connected": False}


class AccountIn(BaseModel):
    email: str = Field(min_length=5, max_length=200)
    password: str = Field(min_length=4, max_length=200)
    provider: str = "gmail"
    display_name: str = Field(default="", max_length=120)
    imap_host: str = ""
    imap_port: int = 993
    smtp_host: str = ""
    smtp_port: int = 587
    username: str = ""


@router.put("/account")
async def put_account(body: AccountIn, db: AsyncSession = Depends(get_db)):
    """Tester login før noget gemmes – en forkert adgangskode gemmes aldrig."""
    p = M.PRESETS.get(body.provider)
    if not p:
        raise HTTPException(400, "Ukendt udbyder")
    imap_host, imap_port = (body.imap_host, body.imap_port) if body.provider == "custom" else p["imap"]
    smtp_host, smtp_port = (body.smtp_host, body.smtp_port) if body.provider == "custom" else p["smtp"]
    if imap_port != 993 or smtp_port not in (465, 587):
        raise HTTPException(400, "Kun krypterede forbindelser: IMAP 993 og SMTP 465/587")
    try:
        cfg = {"imap_host": M.check_host(imap_host), "imap_port": imap_port, "smtp_host": M.check_host(smtp_host),
               "smtp_port": smtp_port, "username": (body.username or body.email).strip(), "password": body.password.replace(" ", "")
               if body.provider == "gmail" else body.password}
        await M.test_login(cfg)
    except M.MailError as e:
        raise HTTPException(400, str(e)) from None
    a = await db.scalar(select(MailAccount).limit(1))
    if not a:
        a = MailAccount(email="", imap_host="", smtp_host="", username="", password_cipher="")
        db.add(a)
    a.email, a.provider, a.display_name = body.email.strip(), body.provider, body.display_name.strip()
    a.imap_host, a.imap_port, a.smtp_host, a.smtp_port = cfg["imap_host"], imap_port, cfg["smtp_host"], smtp_port
    a.username = cfg["username"]
    a.password_cipher = SecretVault(get_settings().master_key).encrypt(cfg["password"])
    await db.commit()
    await audit(db, "user", "mail.connect", a.email)
    return _pub(a)


@router.delete("/account")
async def delete_account(db: AsyncSession = Depends(get_db)):
    a = await db.scalar(select(MailAccount).limit(1))
    if a:
        await db.delete(a)
        await db.commit()
        await audit(db, "user", "mail.disconnect", a.email)
    return {"ok": True}


async def _cfg(db) -> dict:
    cfg = await M.account_cfg(db)
    if not cfg:
        raise HTTPException(404, "Ingen mailkonto forbundet")
    return cfg


@router.get("/inbox")
async def get_inbox(unread: bool = False, q: str = "", limit: int = 20, db: AsyncSession = Depends(get_db),
                    user: User = Depends(current_user)):
    """Hovedkontoen (IMAP), hvis der er en – ellers alle forbundne mailkonti (Gmail via Google, ekstra IMAP, Outlook).
    Fra forbindelserne er uid "kilde|id", så /message og svar ved, hvor mailen kom fra."""
    cfg = await M.account_cfg(db)
    if cfg:
        try:
            return await M.inbox(cfg, limit, unread, q)
        except M.MailError as e:
            raise HTTPException(502, str(e)) from None
    res = await H.inbox(db, user.id, limit=max(1, min(limit, 50)), unread=unread, q=q)
    if not res["accounts"]:
        raise HTTPException(404, "Ingen mailkonto forbundet")
    if not res["messages"] and all(a.get("error") for a in res["accounts"]):
        raise HTTPException(502, "; ".join(f"{a['account']}: {a['error']}" for a in res["accounts"])[:300])
    return [{**m, "uid": f"{m['source']}|{m['uid']}"} for m in res["messages"]]


@router.get("/message/{uid:path}")
async def get_message(uid: str, bilag: bool = False, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """bilag=1: teksten fra PDF-/tekstbilag kommer med (kun IMAP-konti) – bruges af Mine ejendomme til regninger."""
    if "|" in uid:
        src, raw = uid.split("|", 1)
        try:
            m = await (H.read(db, user.id, src, raw, bilag) if bilag else H.read(db, user.id, src, raw))
        except (ValueError, LookupError) as e:
            raise HTTPException(404, str(e)) from None
        except Exception as e:  # noqa: BLE001 – tjenesten svarede ikke
            raise HTTPException(502, str(getattr(e, "detail", "") or e)[:200]) from None
        text = m.get("text") or m.get("message") or ""
        return {"to": [], "cc": [], "references": "", "message_id": "", "attachments": [], **m,
                "uid": uid, "text": text, "message": m.get("message") or text}
    if not uid.strip().isdigit():
        # fx en skabelon som {{last_unread_uid}} fra en model – det er ikke "ingen mailkonto"
        raise HTTPException(400, "Ugyldigt mail-id – hent indbakken først og brug et id derfra")
    try:
        cfg = await _cfg(db)
        return await (M.read(cfg, uid, bilag) if bilag else M.read(cfg, uid))
    except M.MailError as e:
        raise HTTPException(502, str(e)) from None


class SendIn(BaseModel):
    to: list[str] = Field(min_length=1, max_length=50)
    cc: list[str] = Field(default_factory=list, max_length=50)
    bcc: list[str] = Field(default_factory=list, max_length=50)
    subject: str = Field(default="", max_length=300)
    text: str = Field(min_length=1, max_length=50000)
    reply_to_uid: str = ""
    from_account: str = Field(default="", max_length=120)
    confirm: bool = False
    basis: str = Field(default="", max_length=60)       # "user" (standard ved confirm) eller "standing:jobs"
    attachments: list[dict] = Field(default_factory=list, max_length=5)


def _req(body: SendIn) -> E.EmailRequest:
    return E.EmailRequest(to=body.to, cc=body.cc, bcc=body.bcc, subject=body.subject, text=body.text, attachments=body.attachments,
                          reply_to_uid=body.reply_to_uid, from_account=body.from_account)


async def _deliver(db, user: User, body: SendIn, mode: str, basis: str) -> dict:
    try:
        return await E.deliver(db, user.id, _req(body), mode=mode, basis=basis, actor="user")
    except E.EmailPermissionError as e:
        raise HTTPException(403, str(e)) from None
    except LookupError as e:
        raise HTTPException(404, str(e)) from None
    except PermissionError as e:
        raise HTTPException(401, str(e)) from None
    except (ValueError, E.EmailError, M.MailError) as e:
        raise HTTPException(400, str(e)) from None
    except Exception as e:  # noqa: BLE001 – tjenesten svarede ikke
        raise HTTPException(502, str(getattr(e, "detail", "") or e)[:200]) from None


@router.post("/send")
async def send(body: SendIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Alt sendes gennem den fælles mailtjeneste (email_service.deliver). Kræver confirm=true (brugeren trykkede Send og
    bekræftede) eller en stående tilladelse, brugeren selv har slået til på serveren (basis="standing:jobs").
    Agenter går via Godkendelser – de kan ikke bruge denne rute til at sende."""
    basis = body.basis.strip()
    if basis and basis not in {f"standing:{s}" for s in E.CLIENT_STANDING} | {"user"}:
        raise HTTPException(403, "Den begrundelse kan ikke bruges herfra")
    if not basis:
        if not body.confirm:
            raise HTTPException(400, "Afsendelse skal bekræftes")
        basis = "user"
    elif basis == "user" and not body.confirm:
        raise HTTPException(400, "Afsendelse skal bekræftes")
    return await _deliver(db, user, body, "send", basis)


@router.post("/draft")
async def draft(body: SendIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Gem som kladde hos udbyderen (Gmail, Outlook eller IMAP-kontoens kladdemappe). Kræver ingen godkendelse."""
    return await _deliver(db, user, body, "draft", "")


@router.get("/accounts")
async def senders(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Afsenderkonti: id, adresse, slags, om den kan sende/lave kladder, standard."""
    return await E.accounts(db, user.id)


@router.get("/permissions")
async def get_permissions(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    return {"actions": E.ACTIONS, "standing": {k: {"label": v, **(await E.granted(db, user.id)).get(k, {"enabled": False})}
                                               for k, v in E.STANDING.items() if k in E.CLIENT_STANDING}}


class StandingIn(BaseModel):
    scope: str = Field(max_length=40)
    enabled: bool
    daily_max: int = Field(default=5, ge=1, le=E.JOBS_DAILY_MAX)


@router.put("/permissions")
async def put_permission(body: StandingIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Brugeren slår en stående tilladelse til/fra (fx jobsøgningens automatiske afsendelse). Logges."""
    try:
        perms = await E.set_standing(db, user.id, body.scope, body.enabled, body.daily_max)
    except E.EmailPermissionError as e:
        raise HTTPException(403, str(e)) from None
    await audit(db, "user", "mail.permission", body.scope, decision="on" if body.enabled else "off", details={"daily_max": body.daily_max})
    return perms[body.scope]


class CheckIn(BaseModel):
    to: list[str] = Field(default_factory=list, max_length=60)
    cc: list[str] = Field(default_factory=list, max_length=60)
    bcc: list[str] = Field(default_factory=list, max_length=60)


@router.post("/check")
async def check(body: CheckIn):
    """Samme adressekontrol som ved afsendelse – uden at sende."""
    try:
        r = E.recipients(body.to, body.cc, body.bcc)
        return {"ok": True, **r}
    except E.EmailError as e:
        return {"ok": False, "error": str(e)}
