"""Boliganalyse: markedstal pr. kommune, screening af områder og byggeret på en adresse."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import current_user, require_feature
from app.services import property as P

router = APIRouter(prefix="/api/property", tags=["property"], dependencies=[Depends(require_feature("bolig"))])


async def _safe(coro):
    try:
        return await coro
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001 – eksterne datakilder kan være nede
        raise HTTPException(502, f"Datakilden svarede ikke: {e}") from e


@router.get("/market")
async def market(omraade: str, kategori: str = "hus"):
    return await _safe(P.market(omraade, kategori))


@router.get("/screen")
async def screen(region: str = "", kategori: str = "hus"):
    return await _safe(P.screen(region, kategori))


@router.get("/lookup")
async def lookup(adresse: str, grund: float | None = None, areal: float | None = None, kategori: str = "hus"):
    if len(adresse.strip()) < 4:
        raise HTTPException(400, "Skriv en adresse")
    return await _safe(P.lookup(adresse, grund, areal, kategori))
