"""Notifikationer: dashboard (database), push til mobil via ntfy og e-mail via SMTP."""
from __future__ import annotations

import asyncio
import logging
import smtplib

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import Notification

log = logging.getLogger("jarvis.notify")
_s = get_settings()


async def push(title: str, body: str, priority: str = "default", click: str = "") -> bool:
    if not _s.ntfy_topic:
        return False
    import httpx
    headers = {"Title": title.encode("utf-8").decode("latin-1", "ignore"), "Priority": priority, "Tags": "robot"}
    if click:
        headers["Click"] = click
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.post(f"{_s.ntfy_url.rstrip('/')}/{_s.ntfy_topic}", content=body.encode(), headers=headers)
            return r.status_code < 300
    except Exception as e:
        log.warning("ntfy fejlede: %s", e)
        return False


def smtp_configured() -> bool:
    return bool(_s.smtp_host and _s.smtp_user)


def _send_mail_to(to: str, subject: str, body: str) -> None:
    """Jarvis' EGEN systemafsender (serverens SMTP fra miljøet): kontobekræftelse, nulstilling og notifikationer til ejeren.
    Bevidst adskilt fra brugerens mailkonti (email_service): ingen brugerkonto, ingen godkendelse – kun faste
    systembeskeder til en adresse, brugeren selv har opgivet. Beskeden bygges og tjekkes af den fælles mailbygger."""
    from app.services import mail as M
    msg = M.build_message(sender=_s.smtp_user, display_name="Jarvis", to=[to], subject=subject, text=body)
    with smtplib.SMTP(_s.smtp_host, _s.smtp_port, timeout=20) as smtp:
        smtp.starttls()
        smtp.login(_s.smtp_user, _s.smtp_password)
        smtp.send_message(msg)


def _send_mail(subject: str, body: str) -> None:
    _send_mail_to(_s.notify_email, subject, body)


async def email_to(to: str, subject: str, body: str) -> bool:
    """E-mail til en bestemt modtager (kontobekræftelse, nulstilling). False hvis SMTP ikke er sat op eller fejler."""
    if not smtp_configured():
        return False
    try:
        await asyncio.to_thread(_send_mail_to, to, subject, body)
        return True
    except Exception as e:
        log.warning("E-mail til %s fejlede: %s", to.split("@")[-1], e)
        return False


async def email(subject: str, body: str) -> bool:
    if not (_s.smtp_host and _s.notify_email):
        return False
    try:
        await asyncio.to_thread(_send_mail, subject, body)
        return True
    except Exception as e:
        log.warning("E-mail fejlede: %s", e)
        return False


async def notify(db: AsyncSession, title: str, body: str = "", level: str = "info", link: str = "",
                 channels: tuple[str, ...] = ("dashboard", "push")) -> dict:
    db.add(Notification(title=title, body=body, level=level, link=link))
    await db.commit()
    sent = {"dashboard": True}
    if "push" in channels:
        sent["push"] = await push(title, body, "high" if level == "urgent" else "default")
        try:   # også til brugerens egne enheder (Web Push), hvis sessionen tilhører en bruger
            from app.db.tenant import tenant_of
            if tenant_of(db) is not None:
                from app.services.beskeder import app_url, clip, plain
                from app.services.webpush import send_to_user
                sent["webpush"] = await send_to_user(db, title, clip(plain(body), 380), app_url(link))
        except Exception as e:  # noqa: BLE001
            sent["webpush"] = f"fejl: {type(e).__name__}"
    if "email" in channels:
        sent["email"] = await email(title, body)
    return sent
