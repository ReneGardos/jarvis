"""Leads: undersøg et firmas hjemmeside grundigt (målinger + de vigtigste sider)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.session import get_db

router = APIRouter(prefix="/api/leads", tags=["leads"], dependencies=[Depends(current_user)])


class CheckIn(BaseModel):
    url: str = Field(min_length=4, max_length=600)
    billede: bool = False


@router.post("/undersoeg")
async def undersoeg(body: CheckIn):
    from app.services import leadcheck as K
    try:
        return await K.undersoeg(body.url, body.billede)
    except (PermissionError, ValueError) as e:
        raise HTTPException(400, str(e)) from None
    except Exception as e:  # noqa: BLE001 – netværksfejl forklares
        raise HTTPException(502, f"Siden kunne ikke hentes: {type(e).__name__}") from None


class CvrIn(BaseModel):
    branche: str = Field("", max_length=300)
    postnumre: list[tuple[int, int]] = Field(min_length=1, max_length=200)      # intervaller, fx [[8800, 8800]]
    antal: int = Field(50, ge=1, le=300)
    min_ansatte: int = Field(0, ge=0, le=100000)
    max_ansatte: int = Field(0, ge=0, le=100000)
    nye_dage: int = Field(0, ge=0, le=730)


@router.post("/cvr")
async def cvr(body: CvrIn, db: AsyncSession = Depends(get_db)):
    """Firmaer direkte fra CVR. sat_op=false betyder, at loginnet til CVR mangler."""
    from app.services import cvrsearch as V
    from app.services.appbuilder import secret
    user, pw = await secret(db, "cvr_username"), await secret(db, "cvr_password")
    if not user or not pw:
        return {"sat_op": False, "firmaer": []}
    try:
        return {"sat_op": True, "firmaer": await V.search(user, pw, body.branche, body.postnumre, antal=body.antal, min_ansatte=body.min_ansatte,
                                                          max_ansatte=body.max_ansatte, nye_dage=body.nye_dage)}
    except (PermissionError, ValueError) as e:
        raise HTTPException(400, str(e)) from None
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"CVR svarer ikke: {type(e).__name__}") from None
