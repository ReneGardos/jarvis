"""Skycomputer: Jarvis' virtuelle computer i skyen. Kun ejeren (den koster penge og handler på nettet)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.db.models import User
from app.db.session import get_db
from app.services import cloudpc as C

router = APIRouter(prefix="/api/cloudpc", tags=["cloudpc"])


class RunIn(BaseModel):
    opgave: str | None = Field(default=None, max_length=1500)
    godkend: bool | None = None
    ny: bool = False


OWNER = require_role("super_admin")   # koster penge og handler på nettet → kun platformens ejer


@router.get("/status")
async def status(user: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    return await C.status(db, user.id)


@router.post("/run")
async def run(body: RunIn, user: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    try:
        return await C.run(db, user.id, opgave=body.opgave, godkend=body.godkend, ny=body.ny)
    except C.SetupNeeded as e:
        raise HTTPException(409, str(e)) from e
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Skycomputeren fejlede: {e}"[:300]) from e


@router.post("/stop")
async def stop(user: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    return await C.stop(db, user.id)
