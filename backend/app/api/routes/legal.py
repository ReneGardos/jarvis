"""Jura: opslag i dansk lov (Retsinformation) og afgørelser/vejledninger fra nettet til chatten."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import current_user
from app.services import legal as L

router = APIRouter(prefix="/api/legal", tags=["legal"], dependencies=[Depends(current_user)])


@router.get("/laws")
async def laws():
    """De love Jarvis kender navnet på (til at vælge og til tests)."""
    return [{"key": x["key"], "navn": x["navn"], "omraade": x["omraade"]} for x in L.LAWS]


@router.get("/lookup")
async def lookup(q: str, love: str = ""):
    """Relevante paragraffer fra de love spørgsmålet handler om + kilder fra nettet. love = kommasepareret liste af nøgler."""
    q = q.strip()
    if len(q) < 3:
        raise HTTPException(400, "Skriv hvad der skal slås op")
    try:
        return await L.lookup(q[:500], laws=[x.strip() for x in love.split(",") if x.strip()][:3] or None)
    except Exception as e:  # noqa: BLE001 – eksterne kilder kan være nede
        raise HTTPException(502, f"Opslaget virkede ikke lige nu: {str(e)[:200]}") from e
