"""Feedback på Jarvis. Alle med login kan melde og se deres egne; kun ejeren ser alle og ændrer. /api/fb/{kode} er det åbne link."""
from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import client_ip, current_user, require_role
from app.core.ratelimit import DEFAULT_WINDOW
from app.db.models import Notification, Setting, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.services import feedback as fb
from app.services.audit import audit

router = APIRouter(prefix="/api/feedback", tags=["feedback"])
public_router = APIRouter(prefix="/api/fb", tags=["feedback"])
owner = require_role("super_admin")
log = logging.getLogger("jarvis.feedback")


class FeedbackIn(BaseModel):
    text: str = Field(min_length=3, max_length=fb.MAX_TEXT)
    kind: str = Field("ide", max_length=10)
    page: str = Field("", max_length=60)
    page_name: str = Field("", max_length=120)
    device: str = Field("", max_length=200)
    version: str = Field("", max_length=60)
    errors: str = Field("", max_length=4000)
    image: str | None = Field(None, max_length=fb.MAX_IMG)


class ChangeIn(BaseModel):
    status: str | None = Field(None, max_length=10)
    title: str | None = Field(None, max_length=200)
    reply: str | None = Field(None, max_length=1000)
    note: str | None = Field(None, max_length=2000)


class BuildIn(BaseModel):
    text: str = Field(min_length=10, max_length=3000)


class LinkIn(BaseModel):
    on: bool


async def _tell(uid: int, title: str, body: str, link: str, tag: str) -> None:
    """Notifikation. Meldingen ER gemt, så en fejl her må ikke ramme afsenderen."""
    try:
        from app.services.webpush import send_to_user
        async with user_session(SessionLocal, uid) as db:
            db.add(Notification(title=title[:200], body=body[:500], level="info", link=link))
            await db.commit()
            await send_to_user(db, title[:200], body[:300], link, tag=tag)
    except Exception:  # noqa: BLE001
        log.exception("Notifikation om feedback fejlede")


async def _tell_owners(v: dict, skip: int | None = None) -> None:
    async with SessionLocal() as db:
        ids = (await db.scalars(select(User.id).where(User.role == "super_admin", User.status == "active"))).all()
    where = f" ({v['page_name']})" if v.get("page_name") else ""
    for uid in ids:
        if uid != skip:
            await _tell(uid, f"{fb.KINDS[v['kind']]} fra {v['name']}{where}", v["text"], "/jarvis/#feedback", "feedback")


async def _save(db: AsyncSession, v: dict, image: str | None) -> str:
    if (await db.scalar(select(func.count()).select_from(Setting).where(Setting.key.startswith(fb.PREFIX)))) >= fb.MAX_ITEMS:
        raise HTTPException(429, "Listen er fuld. Slet noget af det løste først.")
    fid = fb.new_id()
    v["image"] = fb.image_ok(image)
    db.add(Setting(key=fb.PREFIX + fid, value=v))
    if v["image"]:
        db.add(Setting(key=fb.IMG + fid, value={"data": image}))
    await db.commit()
    return fid


async def _row(db: AsyncSession, fid: str, lock: bool = False) -> Setting:
    q = select(Setting).where(Setting.key == fb.PREFIX + fid)
    row = await db.scalar(q.with_for_update() if lock else q) if fb.valid_id(fid) else None
    if not row:
        raise HTTPException(404, "Meldingen findes ikke længere")
    return row


@router.post("")
async def send(body: FeedbackIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if DEFAULT_WINDOW.hit(f"feedback:{user.id}", ((6, 60.0), (60, 3600.0))) > 0:
        raise HTTPException(429, "Du har sendt meget på kort tid. Prøv igen om lidt.")
    v = fb.make(body.model_dump(), user_id=user.id, name=user.display_name or user.email.split("@")[0], now=fb.utcnow())
    if len(v["text"]) < 3:
        raise HTTPException(400, "Skriv lidt mere om, hvad det handler om.")
    fid = await _save(db, v, body.image)
    await _tell_owners(v, skip=user.id)
    return fb.view(fid, v, owner=user.role == "super_admin")


@router.get("")
async def items(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    own = user.role == "super_admin"
    rows = (await db.scalars(select(Setting).where(Setting.key.startswith(fb.PREFIX)))).all()
    out = [fb.view(r.key[len(fb.PREFIX):], r.value, owner=own) for r in rows if own or r.value.get("user_id") == user.id]
    return {"owner": own, "items": sorted(out, key=lambda x: x["ts"], reverse=True)}


@router.get("/link")
async def get_link(user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    row = await db.get(Setting, fb.LINK)
    return {"code": (row.value or {}).get("code") if row else None}


@router.post("/link")
async def set_link(body: LinkIn, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    """Tænd laver altid en ny kode; sluk gør det gamle link dødt med det samme."""
    row = await db.get(Setting, fb.LINK)
    code = fb.new_id() if body.on else None
    if row:
        row.value = {"code": code}
    else:
        db.add(Setting(key=fb.LINK, value={"code": code}))
    await audit(db, user.email, "feedback.link", "on" if body.on else "off", commit=False, user_id=user.id)
    await db.commit()
    return {"code": code}


@router.get("/{fid}/image")
async def image(fid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    row = await _row(db, fid)
    if user.role != "super_admin" and row.value.get("user_id") != user.id:
        raise HTTPException(404, "Meldingen findes ikke længere")
    img = await db.get(Setting, fb.IMG + fid)
    if not img:
        raise HTTPException(404, "Der er intet billede")
    return {"data": img.value.get("data")}


@router.patch("/{fid}")
async def update(fid: str, body: ChangeIn, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    row = await _row(db, fid, lock=True)
    old = dict(row.value)
    row.value = new = fb.change(old, body.model_dump(exclude_none=True), fb.utcnow())
    await db.commit()
    msg = fb.message_for_sender(old, new)
    if msg and new.get("user_id") and new["user_id"] != user.id:
        await _tell(new["user_id"], msg[0], msg[1], "/jarvis/#feedback", f"feedback-{fid}")
    return fb.view(fid, new, owner=True)


@router.post("/{fid}/build")
async def build(fid: str, body: BuildIn, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    """Ejeren har selv læst og godkendt teksten: læg den på selvudviklingens ønskeliste."""
    from app.services import selfdev_auto as auto
    await _row(db, fid)
    await auto.change(db, {"wish": body.text})
    row = await _row(db, fid, lock=True)
    row.value = v = {**row.value, "status": "igang", "built": True, "updated": fb.utcnow().isoformat()}
    await audit(db, user.email, "feedback.build", fid, commit=False, user_id=user.id)
    await db.commit()
    return fb.view(fid, v, owner=True)


@router.delete("/{fid}")
async def remove(fid: str, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    await db.delete(await _row(db, fid))
    img = await db.get(Setting, fb.IMG + fid)
    if img:
        await db.delete(img)
    await db.commit()
    return {"ok": True}


# ---------------- Åbent link: kan kun aflevere, aldrig læse ----------------
_CORS = {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"}


def _answer(code: int, text: str) -> JSONResponse:
    return JSONResponse({"ok": code == 200, "text": text}, code, headers=_CORS)


@public_router.post("/{code}")
async def receive(code: str, request: Request):
    if DEFAULT_WINDOW.hit(f"fb:{client_ip(request) or '?'}", ((4, 60.0), (20, 3600.0))) > 0:
        return _answer(429, "Der er sendt meget på kort tid. Prøv igen om lidt.")
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > fb.MAX_IMG + 20_000:
            return _answer(413, "Billedet er for stort.")
    try:
        body = json.loads(raw or b"{}")
        assert isinstance(body, dict)
    except (ValueError, AssertionError):
        return _answer(400, "Meldingen kunne ikke læses.")
    if body.get("hjemmeside"):                                       # usynligt felt, kun robotter udfylder det
        return _answer(200, "Tak. Din feedback er sendt.")
    now = fb.utcnow()
    v = fb.make(body, user_id=None, name=str(body.get("name") or "Gæst"), now=now)
    if len(v["text"]) < 3:
        return _answer(400, "Skriv lidt mere om, hvad det handler om.")
    async with SessionLocal() as db:
        row = await db.get(Setting, fb.LINK)
        real = (row.value or {}).get("code") if row else None
        if not real or not fb.valid_id(code) or code != real:
            return _answer(404, "Linket virker ikke længere. Bed om et nyt.")
        if fb.too_many_public((await db.scalars(select(Setting.value).where(Setting.key.startswith(fb.PREFIX)))).all(), now):
            return _answer(429, "Der er kommet meget feedback. Prøv igen senere.")
        try:
            await _save(db, v, body.get("image") if isinstance(body.get("image"), str) else None)
        except HTTPException as e:
            return _answer(e.status_code, str(e.detail))
    await _tell_owners(v)
    return _answer(200, "Tak. Din feedback er sendt.")
