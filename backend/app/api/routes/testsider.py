"""Testsider til forretningsidéer: ejeren laver, ser og lukker dem; alle med linket kan se siden og skrive sig op. Se app/services/testsider.py."""
from __future__ import annotations

import logging
import os

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.api.routes.siteforms import _base
from app.db.models import Setting, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.services import testsider as ts
from app.services.audit import audit
from app.services.siteforms import utcnow

router = APIRouter(prefix="/api/testsider", tags=["testsider"])
public_router = APIRouter(prefix="/t", tags=["testsider"], include_in_schema=False)
owner = require_role("super_admin")
HOVED = {"Content-Security-Policy": ts.CSP, "X-Robots-Tag": "noindex", "Cache-Control": "no-store"}


class SideIn(BaseModel):
    overskrift: str = Field(max_length=200)
    tekst: str = Field(default="", max_length=1000)
    fordele: list[str] = Field(default_factory=list, max_length=8)
    pris: str = Field(default="", max_length=200)
    afsender: str = Field(max_length=200)
    mail: str = Field(max_length=200)


async def _row(db: AsyncSession, sid: str, uid: int | None, lock: bool = False) -> Setting | None:
    if not ts.gyldig(sid):
        return None
    q = select(Setting).where(Setting.key == ts.PREFIX + sid)
    row = await db.scalar(q.with_for_update() if lock else q)
    return row if row and (uid is None or row.value.get("user_id") == uid) else None


@router.post("")
async def lav(body: SideIn, request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    try:
        side = ts.rens(body.model_dump())
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    alle = (await db.scalars(select(Setting).where(Setting.key.startswith(ts.PREFIX)))).all()
    if sum(r.value.get("user_id") == user.id for r in alle) >= ts.MAX_SIDER:
        raise HTTPException(400, f"Der kan højst være {ts.MAX_SIDER} testsider. Luk en, du ikke bruger.")
    sid = ts.ny_id()
    v = {"user_id": user.id, "side": side, "besoeg": 0, "tilmeldte": [], "oprettet": utcnow().isoformat()}
    db.add(Setting(key=ts.PREFIX + sid, value=v))
    await audit(db, user.email, "testside.create", sid, commit=False, user_id=user.id)
    await db.commit()
    return ts.ud(sid, v, _base(request))


@router.get("/{sid}")
async def hent(sid: str, request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    row = await _row(db, sid, user.id)
    if not row:
        raise HTTPException(404, "Siden findes ikke")
    return ts.ud(sid, row.value, _base(request))


@router.delete("/{sid}")
async def luk(sid: str, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    row = await _row(db, sid, user.id, lock=True)
    if row:
        await db.delete(row)
        await audit(db, user.email, "testside.delete", sid, commit=False, user_id=user.id)
        await db.commit()
    return {"ok": True}


class MailIn(BaseModel):
    mail: str = Field(max_length=200)


@router.post("/{sid}/slet")
async def slet_tilmelding(sid: str, body: MailIn, request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    """Én person vil slettes. Adressen står i kroppen, så den ikke havner i serverens adresselog."""
    row = await _row(db, sid, user.id, lock=True)
    if not row:
        raise HTTPException(404, "Siden findes ikke")
    row.value = {**row.value, "tilmeldte": [x for x in row.value.get("tilmeldte") or [] if x["mail"] != body.mail.strip().lower()]}
    await db.commit()
    return ts.ud(sid, row.value, _base(request))


# ---------------- Offentlig ----------------
def _svar(html: str, code: int = 200) -> HTMLResponse:
    return HTMLResponse(html, code, headers=HOVED)


def _ip(request: Request) -> str:
    # Hos Vercel er den besøgendes adresse i et felt, Vercel selv sætter. Andre steder kan feltet være forfalsket, så dér bruges forbindelsen
    v = (request.headers.get("x-vercel-forwarded-for") or request.headers.get("x-real-ip") or "").split(",")[0].strip() if os.environ.get("VERCEL") else ""
    return v[:64] or (request.client.host if request.client else "?")


@public_router.get("/{sid}")
async def vis(sid: str, request: Request):
    async with SessionLocal() as db:
        row = await _row(db, sid, None, lock=True)
        if not row:
            return _svar(ts.besked("Siden er lukket."), 404)
        ny = ts.tael(row.value, _ip(request), request.headers.get("user-agent") or "")
        side = row.value
        if ny:
            row.value = ny
            await db.commit()
    return _svar(ts.html(side))


@public_router.post("/{sid}")
async def skriv_op(sid: str, request: Request):
    from app.core.ratelimit import DEFAULT_WINDOW
    if DEFAULT_WINDOW.hit(f"testside:{_ip(request)}", ((5, 60.0), (20, 3600.0))) > 0:
        return _svar(ts.besked("Prøv igen om lidt."), 429)
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > ts.MAX_BODY:
            return _svar(ts.besked("Det var for langt."), 413)
    try:
        mail, robot = ts.laes_mail(raw)
    except ValueError:
        mail, robot = "", False
    async with SessionLocal() as db:
        row = await _row(db, sid, None, lock=True)
        if not row:
            return _svar(ts.besked("Siden er lukket."), 404)
        v = row.value
        if robot:
            return _svar(ts.tak(v))
        if not mail:
            return _svar(ts.html(v, "Skriv en rigtig mailadresse."), 400)
        ny, er_ny = ts.tilmeld(v, mail)
        row.value = ny
        await db.commit()
    if er_ny:
        try:                                                         # tilmeldingen ER gemt; adressen står ikke i beskeden
            from app.db.models import Notification
            from app.services.webpush import send_to_user
            async with user_session(SessionLocal, v["user_id"]) as db:
                n = len(ny["tilmeldte"])
                titel, tekst = f"Ny tilmelding: {v['side']['overskrift']}"[:200], f"{n} har skrevet sig op af {ny.get('besoeg') or 0} besøg."
                db.add(Notification(title=titel, body=tekst, level="info", link="/jarvis/#chat"))
                await db.commit()
                await send_to_user(db, titel, tekst, "/jarvis/#chat", tag=f"testside-{sid}")
        except Exception:  # noqa: BLE001
            logging.getLogger("jarvis.testsider").exception("Notifikation om tilmelding fejlede")
    return _svar(ts.tak(v))
