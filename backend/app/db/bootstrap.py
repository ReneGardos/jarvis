"""Første opstart: opret platformens ejer og standardmodeller.

Serverless kan starte flere instanser på samme tid. De ser alle en tom database, så oprettelsen skal tåle, at en
anden instans kom først: en unik-konflikt betyder "allerede gjort", ikke en fejl der skal vælte opstarten."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.core.security import hash_password
from app.db.models import Assistant, User
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session

log = logging.getLogger("jarvis")


async def ensure_owner(s) -> bool:
    """Opretter super-admin hvis der ingen brugere er. Returnerer True hvis denne instans oprettede den."""
    async with system_session(SessionLocal) as db:
        if (await db.scalar(select(func.count()).select_from(User))) > 0:
            return False
        if not (s.admin_email and s.admin_password):
            raise RuntimeError("Ingen bruger findes. Sæt ADMIN_EMAIL og ADMIN_PASSWORD")
        owner = User(email=s.admin_email.lower(), password_hash=hash_password(s.admin_password), display_name="Ejer",
                     role="super_admin", status="active", email_verified_at=datetime.now(timezone.utc))
        db.add(owner)
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            log.info("Ejerkontoen blev oprettet af en anden instans samtidig – fortsætter.")
            return False
        owner_id = owner.id
    async with user_session(SessionLocal, owner_id) as udb:
        udb.add(Assistant(name="Jarvis"))
        try:
            await udb.commit()
        except IntegrityError:
            await udb.rollback()
    log.info("Bruger %s oprettet som super-admin. Fjern ADMIN_PASSWORD fra miljøet nu.", s.admin_email)
    return True


async def bootstrap(s) -> None:
    await ensure_owner(s)
    from app.llm.registry import registry
    async with system_session(SessionLocal) as db:
        try:
            await registry.seed(db)
        except IntegrityError:
            await db.rollback()
            log.info("Standardmodeller blev oprettet af en anden instans samtidig – fortsætter.")
