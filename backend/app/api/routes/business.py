"""Forretningsplaner og idétest. Regnestykkerne ligger i services/businessplan.py (rene funktioner)."""
from __future__ import annotations

import base64

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.db.session import get_db
from app.services import businessplan as BP

router = APIRouter(prefix="/api/business", tags=["business"], dependencies=[Depends(require_feature("firma"))])


class PlanIn(BaseModel):
    ide: str = Field(min_length=5, max_length=3000)
    land: str = Field(default="Danmark", max_length=60)
    budget: str = Field(default="", max_length=200)
    maalgruppe: str = Field(default="", max_length=300)
    egne_tal: dict = Field(default_factory=dict)


class IdeaIn(BaseModel):
    ide: str = Field(min_length=5, max_length=3000)
    land: str = Field(default="Danmark", max_length=60)


class ModelIn(BaseModel):
    antagelser: dict = Field(default_factory=dict)


class BundleIn(BaseModel):
    plan: dict
    antagelser: dict | None = None


async def _run(coro):
    try:
        return await coro
    except HTTPException:
        raise
    except (ValueError, KeyError) as e:
        raise HTTPException(422, f"Kunne ikke lave planen: {e}") from e
    except Exception as e:  # noqa: BLE001 – AI/søgning kan være nede
        raise HTTPException(502, str(e)[:300]) from e


@router.post("/plan")
async def plan(body: PlanIn, db: AsyncSession = Depends(get_db)):
    return await _run(BP.make_plan(db, body.ide, land=body.land, budget=body.budget, maalgruppe=body.maalgruppe, egne_tal=body.egne_tal))


@router.post("/idea")
async def idea(body: IdeaIn, db: AsyncSession = Depends(get_db)):
    return await _run(BP.test_idea(db, body.ide, body.land))


@router.post("/model")
async def model(body: ModelIn):
    fm = BP.financial_model(body.antagelser)
    return {"resume": fm["resume"], "antagelser": fm["antagelser"], "scenarier": BP.scenarios(fm["antagelser"])}


@router.post("/bundle")
async def bundle(body: BundleIn):
    if len(str(body.plan)) > 400_000:
        raise HTTPException(413, "Planen er for stor")
    name, data = BP.build_bundle(body.plan, body.antagelser)
    return {"filnavn": name, "zip_base64": base64.b64encode(data).decode(), "bytes": len(data)}
