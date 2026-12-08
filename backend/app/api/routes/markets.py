"""Aktier og krypto: analyse med testet signal og nyheder. Ikke investeringsrådgivning."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.db.session import get_db
from app.services import markets as M

router = APIRouter(prefix="/api/markets", tags=["markets"], dependencies=[Depends(require_feature("firma"))])


@router.get("/analyze")
async def analyze(symbol: str, type: str = "", db: AsyncSession = Depends(get_db)):  # noqa: A002
    s = symbol.strip()[:40]
    if not s:
        raise HTTPException(400, "Skriv et symbol, fx AAPL, novo eller btc")
    try:
        return await M.analyze(db, s, type if type in ("aktie", "krypto") else "")
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Datakilden svarede ikke: {e}"[:300]) from e
