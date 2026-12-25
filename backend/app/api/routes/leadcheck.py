"""Leads: undersøg et firmas hjemmeside grundigt (målinger + de vigtigste sider)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.deps import current_user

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
