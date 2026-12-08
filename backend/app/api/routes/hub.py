"""Personlig hub: samlet indbakke og samlet kalender på tværs af alle brugerens konti (læsning)."""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import User
from app.db.session import get_db
from app.services import hub as H

router = APIRouter(prefix="/api/hub", tags=["hub"], dependencies=[Depends(current_user)])


@router.get("/inbox")
async def inbox(unread: bool = False, q: str = "", limit: int = 30, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await H.inbox(db, user.id, limit=max(1, min(limit, 60)), unread=unread, q=q[:80])


@router.get("/message")
async def message(source: str, uid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    try:
        return await H.read(db, user.id, source[:80], uid[:200])
    except ValueError as e:
        raise HTTPException(404, str(e)) from None
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, (str(e) or type(e).__name__)[:200]) from None


@router.get("/agenda")
async def agenda(start: datetime | None = None, days: int = 2, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await H.agenda(db, user.id, start=start, days=days)
