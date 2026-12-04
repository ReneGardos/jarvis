"""Notifikationer til brugerens enheder (Web Push)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import PushSubscription, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import system_session
from app.services import webpush

router = APIRouter(prefix="/api/push", tags=["push"], dependencies=[Depends(current_user)])


class Keys(BaseModel):
    p256dh: str = Field(min_length=40, max_length=200)
    auth: str = Field(min_length=8, max_length=100)


class SubIn(BaseModel):
    endpoint: str = Field(max_length=2000)
    keys: Keys
    device: str = Field(default="", max_length=200)


class EndpointIn(BaseModel):
    endpoint: str = Field(max_length=2000)


class PrefsIn(BaseModel):
    brief: bool | None = None
    reminders: bool | None = None


@router.get("/key")
async def public_key(db: AsyncSession = Depends(get_db)):
    async with system_session(SessionLocal) as sdb:
        key = await webpush.vapid_key(sdb)
    return {"key": webpush.b64u(webpush.public_raw(key))}


@router.post("/subscribe")
async def subscribe(body: SubIn, db: AsyncSession = Depends(get_db)):
    if not webpush.allowed_endpoint(body.endpoint):
        raise HTTPException(400, "Ukendt push-tjeneste")
    try:
        if len(webpush.b64u_dec(body.keys.p256dh)) != 65 or len(webpush.b64u_dec(body.keys.auth)) != 16:
            raise ValueError
    except Exception:
        raise HTTPException(400, "Ugyldige nøgler i abonnementet") from None
    # Samme browser kan have været logget ind som en anden bruger: enheden følger den der er logget ind nu
    async with system_session(SessionLocal) as sdb:
        await sdb.execute(delete(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
        await sdb.commit()
    db.add(PushSubscription(endpoint=body.endpoint, p256dh=body.keys.p256dh, auth=body.keys.auth, device=body.device))
    await db.commit()
    return {"ok": True}


@router.post("/unsubscribe")
async def unsubscribe(body: EndpointIn, db: AsyncSession = Depends(get_db)):
    await db.execute(delete(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    await db.commit()
    return {"ok": True}


@router.get("/status")
async def status(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    devices = (await db.scalars(select(PushSubscription))).all()
    p = user.preferences or {}
    return {"devices": [{"device": d.device, "created_at": d.created_at} for d in devices],
            "brief": p.get("push_brief", True), "reminders": p.get("push_reminders", True)}


@router.put("/prefs")
async def prefs(body: PrefsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, user.id)
    p = dict(u.preferences or {})
    if body.brief is not None:
        p["push_brief"] = body.brief
    if body.reminders is not None:
        p["push_reminders"] = body.reminders
    u.preferences = p
    await db.commit()
    return {"brief": p.get("push_brief", True), "reminders": p.get("push_reminders", True)}


@router.post("/test")
async def test(db: AsyncSession = Depends(get_db)):
    res = await webpush.send_to_user(db, "Jarvis", "Notifikationer virker på denne enhed.", "/jarvis/", tag="test")
    if not res["devices"]:
        raise HTTPException(409, "Ingen enheder har slået notifikationer til")
    return res
