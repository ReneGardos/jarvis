"""Chat på serveren: hver besked får et request-id og gemmes, FØR modellen kaldes; svaret opdateres undervejs.

POST /api/chat/turns            {request_id, conv_id, text}  → rækken (samme request-id igen = samme række, duplicate=true)
PATCH /api/chat/turns/{rid}     {answer?, status?, model?, error?}  → svaret må kun vokse, mens det skrives
GET  /api/chat/turns/open       → ufærdige svar (til genoptagelse på denne eller en anden enhed)
GET  /api/chat/turns/{rid}      → én række
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import ChatTurn
from app.db.session import get_db

router = APIRouter(prefix="/api/chat/turns", tags=["chat"], dependencies=[Depends(current_user)])

STATUSES = ("pending", "streaming", "done", "error", "stopped")
FINAL = ("done", "error", "stopped")
MAX_ANSWER = 200_000
RID = re.compile(r"^[A-Za-z0-9._:-]{8,64}$")


class TurnIn(BaseModel):
    request_id: str = Field(min_length=8, max_length=64)
    conv_id: str = Field(min_length=1, max_length=64)
    text: str = Field(default="", max_length=50_000)
    device: str = Field(default="", max_length=64)


class TurnPatch(BaseModel):
    answer: str | None = Field(default=None, max_length=MAX_ANSWER)
    status: str | None = None
    model: str | None = Field(default=None, max_length=120)
    error: str | None = Field(default=None, max_length=300)


def _out(t: ChatTurn, duplicate: bool = False) -> dict:
    return {"request_id": t.request_id, "conv_id": t.conv_id, "user_text": t.user_text, "answer": t.answer, "status": t.status,
            "model": t.model, "error": t.error, "device": t.device, "created_at": t.created_at, "updated_at": t.updated_at,
            **({"duplicate": True} if duplicate else {})}


async def _get(db: AsyncSession, rid: str) -> ChatTurn | None:
    return await db.scalar(select(ChatTurn).where(ChatTurn.request_id == rid))


@router.post("")
async def start_turn(body: TurnIn, db: AsyncSession = Depends(get_db)):
    if not RID.match(body.request_id):
        raise HTTPException(400, "Ugyldigt request-id")
    old = await _get(db, body.request_id)
    if old:
        return _out(old, duplicate=True)
    t = ChatTurn(request_id=body.request_id, conv_id=body.conv_id, user_text=body.text, device=body.device)
    db.add(t)
    try:
        await db.commit()
    except IntegrityError:                  # to samtidige afsendelser med samme id: den anden får den første række
        await db.rollback()
        old = await _get(db, body.request_id)
        if old:
            return _out(old, duplicate=True)
        raise
    await db.refresh(t)
    return _out(t)


@router.get("/open")
async def open_turns(hours: int = 48, db: AsyncSession = Depends(get_db)):
    since = datetime.now(timezone.utc) - timedelta(hours=max(1, min(hours, 24 * 14)))
    rows = (await db.scalars(select(ChatTurn).where(ChatTurn.status.in_(("pending", "streaming", "error")), ChatTurn.updated_at >= since)
                             .order_by(ChatTurn.updated_at.desc()).limit(50))).all()
    return [_out(t) for t in rows]


@router.get("/{rid}")
async def get_turn(rid: str, db: AsyncSession = Depends(get_db)):
    t = await _get(db, rid)
    if not t:
        raise HTTPException(404, "Ukendt besked")
    return _out(t)


@router.patch("/{rid}")
async def update_turn(rid: str, body: TurnPatch, db: AsyncSession = Depends(get_db)):
    t = await _get(db, rid)
    if not t:
        raise HTTPException(404, "Ukendt besked")
    if body.status is not None and body.status not in STATUSES:
        raise HTTPException(400, "Ukendt status")
    if t.status in FINAL and body.status not in (None, *FINAL):
        return _out(t)                      # et afsluttet svar åbnes ikke igen af en forsinket mellemmelding
    if body.answer is not None:
        # Mens svaret skrives, må det kun vokse (en forsinket mellemmelding overskriver ikke mere tekst); det endelige svar gælder altid
        if body.status in FINAL or len(body.answer) >= len(t.answer or ""):
            t.answer = body.answer
    if body.status is not None:
        t.status = body.status
    elif body.answer is not None and t.status == "pending":
        t.status = "streaming"
    if body.model is not None:
        t.model = body.model
    if body.error is not None:
        t.error = body.error
    t.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return _out(t)
