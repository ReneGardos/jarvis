"""Kontaktformularer på ejerens hjemmesider: ejeren opretter/læser/sletter; besøgende kan kun aflevere en besked."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.db.models import Setting, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.services import siteforms as sf
from app.services.audit import audit

router = APIRouter(prefix="/api/siteforms", tags=["siteforms"])
public_router = APIRouter(prefix="/api/form", tags=["siteforms"])
owner = require_role("super_admin")


class FormIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


def _base(request: Request) -> str:
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{'http' if host.startswith(('localhost', '127.', 'test')) else 'https'}://{host}"


async def _row(db: AsyncSession, fid: str, uid: int, lock: bool = False) -> Setting:
    q = select(Setting).where(Setting.key == sf.PREFIX + fid)
    row = await db.scalar(q.with_for_update() if lock else q) if sf.valid_id(fid) else None
    if not row or row.value.get("user_id") != uid:
        raise HTTPException(404, "Formularen findes ikke")
    return row


@router.get("")
async def list_forms(request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Setting).where(Setting.key.startswith(sf.PREFIX)))).all()
    return {"forms": [sf.public(r.key[len(sf.PREFIX):], r.value, _base(request)) for r in rows if r.value.get("user_id") == user.id]}


@router.post("")
async def create_form(body: FormIn, request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    n = len((await db.scalars(select(Setting.key).where(Setting.key.startswith(sf.PREFIX)))).all())
    if n >= sf.MAX_FORMS:
        raise HTTPException(400, f"Der kan højst være {sf.MAX_FORMS} formularer. Slet en, du ikke bruger.")
    fid = sf.new_id()
    row = Setting(key=sf.PREFIX + fid, value={"user_id": user.id, "name": body.name.strip(), "enabled": True, "messages": []})
    db.add(row)
    await audit(db, user.email, "siteform.create", body.name[:80], commit=False, user_id=user.id)
    await db.commit()
    return sf.public(fid, row.value, _base(request))


@router.post("/{fid}/read")
async def mark_read(fid: str, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    row = await _row(db, fid, user.id, lock=True)
    row.value = {**row.value, "messages": [{**m, "read": True} for m in row.value.get("messages") or []]}
    await db.commit()
    return {"ok": True}


@router.delete("/{fid}/messages/{mid}")
async def delete_message(fid: str, mid: str, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    row = await _row(db, fid, user.id, lock=True)
    row.value = {**row.value, "messages": [m for m in row.value.get("messages") or [] if m.get("id") != mid]}
    await db.commit()
    return {"ok": True}


@router.delete("/{fid}")
async def delete_form(fid: str, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    await db.delete(await _row(db, fid, user.id))
    await audit(db, user.email, "siteform.delete", fid, commit=False, user_id=user.id)
    await db.commit()
    return {"ok": True}


# ---------------- Offentlig: aflever en besked ----------------
# Alle sider må sende (adressen er offentlig, og der er intet login i kaldet), men svaret indeholder aldrig data.
_CORS = {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"}


def _answer(request: Request, code: int, text: str):
    if "text/html" in (request.headers.get("accept") or ""):      # browser uden JavaScript: vis en rigtig side
        return HTMLResponse(f'<!doctype html><html lang="da"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{text}</title>'
                            f'<body style="font:20px/1.5 system-ui;display:grid;place-items:center;min-height:90vh;text-align:center"><p>{text}</p>', code, headers=_CORS)
    return JSONResponse({"ok": code == 200, "text": text}, code, headers=_CORS)


@public_router.post("/{fid}")
async def receive(fid: str, request: Request):
    from app.core.ratelimit import DEFAULT_WINDOW
    ip = request.client.host if request.client else "?"
    if DEFAULT_WINDOW.hit(f"form:{ip}", ((5, 60.0), (30, 3600.0))) > 0:
        return _answer(request, 429, "Der er sendt for mange beskeder. Prøv igen om lidt.")
    if not sf.valid_id(fid):
        return _answer(request, 404, "Formularen findes ikke længere.")
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > sf.MAX_BODY:
            return _answer(request, 413, "Beskeden er for lang.")
    try:
        fields, bot = sf.parse_body(raw)
    except ValueError:
        return _answer(request, 400, "Beskeden kunne ikke læses.")
    if bot:                                                          # robotten får ikke at vide, at den blev genkendt
        return _answer(request, 200, "Tak for din besked.")
    if not fields:
        return _answer(request, 400, "Beskeden er tom.")
    now = sf.utcnow()
    async with SessionLocal() as db:
        row = await db.scalar(select(Setting).where(Setting.key == sf.PREFIX + fid).with_for_update())
        if not row or not row.value.get("enabled", True):
            return _answer(request, 404, "Formularen findes ikke længere.")
        if sf.too_many(row.value.get("messages") or [], now):
            return _answer(request, 429, "Der er sendt for mange beskeder. Prøv igen senere.")
        row.value = sf.add_message(row.value, fields, request.headers.get("referer") or "", now)
        uid, name = row.value["user_id"], row.value.get("name") or "hjemmesiden"
        await db.commit()
    try:                                                             # beskeden ER gemt – en fejl i notifikationen må ikke ramme den besøgende
        from app.db.models import Notification
        from app.services.webpush import send_to_user
        async with user_session(SessionLocal, uid) as db:
            title, text = f"Ny besked fra {name}"[:200], sf.summary(fields)
            db.add(Notification(title=title, body=text, level="info", link="/jarvis/#code"))
            await db.commit()
            await send_to_user(db, title, text, "/jarvis/#code", tag=f"form-{fid}")
    except Exception:  # noqa: BLE001
        import logging
        logging.getLogger("jarvis.siteforms").exception("Notifikation om ny besked fejlede")
    return _answer(request, 200, "Tak for din besked.")
