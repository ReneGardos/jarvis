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
async def get_inbox(unread: bool = False, q: str = "", limit: int = 20, db: AsyncSession = Depends(get_db)):
    try:
        return await M.inbox(await _cfg(db), limit, unread, q)
    except M.MailError as e:
        raise HTTPException(502, str(e)) from None


@router.get("/message/{uid}")
async def get_message(uid: str, db: AsyncSession = Depends(get_db)):
    try:
        return await M.read(await _cfg(db), uid)
    except M.MailError as e:
        raise HTTPException(502, str(e)) from None


class SendIn(BaseModel):
    to: list[str] = Field(min_length=1, max_length=20)
    subject: str = Field(default="", max_length=300)
    text: str = Field(min_length=1, max_length=50000)
    reply_to_uid: str = ""
    confirm: bool = False
    attachments: list[dict] = Field(default_factory=list, max_length=5)


@router.post("/send")
async def send(body: SendIn, db: AsyncSession = Depends(get_db)):
    """Sender KUN når confirm=true (brugeren har trykket Send og bekræftet). Agenter går via godkendelser."""
    if not body.confirm:
        raise HTTPException(400, "Afsendelse skal bekræftes")
    cfg = await _cfg(db)
    in_reply_to = refs = ""
    subject = body.subject
    try:
        if body.reply_to_uid:
            orig = await M.read(cfg, body.reply_to_uid)
            in_reply_to, refs = orig["message_id"], orig["references"]
            subject = subject or M.reply_subject(orig["subject"])
        msg = M.build_message(sender=cfg["email"], display_name=cfg["display_name"], to=body.to, subject=subject,
                              text=body.text, in_reply_to=in_reply_to, references=refs, attachments=body.attachments)
        await M.send(cfg, msg)
    except M.MailError as e:
        raise HTTPException(400, str(e)) from None
    await audit(db, "user", "mail.send", ", ".join(body.to)[:200],
                details={"subject": subject[:200], "attachments": [str(a.get("filename", ""))[:100] for a in body.attachments]})
    return {"ok": True, "subject": subject}
