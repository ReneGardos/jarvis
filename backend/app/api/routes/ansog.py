"""Jobsøgning: hent et opslag/en virksomheds side til chatten, så Jarvis kan skrive en personlig ansøgning."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.deps import current_user
from app.services import ansog as J

router = APIRouter(prefix="/api/ansog", tags=["ansog"], dependencies=[Depends(current_user)])


class PageIn(BaseModel):
    url: str = Field(min_length=10, max_length=600)
    kontakt: bool = False


@router.post("/side")
async def side(body: PageIn):
    """Teksten fra siden + mailadresser (kontakt=true prøver også kontaktsiden, hvis forsiden ingen har)."""
    url = body.url.strip()
    if not url.lower().startswith("https://"):
        raise HTTPException(400, "Linket skal starte med https://")
    try:
        return await J.page(url, contact=body.kontakt)
    except Exception as e:  # noqa: BLE001 – siden kan være nede eller blokere
        raise HTTPException(502, f"Siden kunne ikke hentes: {str(e)[:200]}") from None
