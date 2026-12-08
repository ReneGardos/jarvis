"""Boliganalyse: markedstal pr. kommune, screening af områder og byggeret på en adresse."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.db.session import get_db
from app.services import property as P
from app.services import salgsdata as SD
from app.services import boligkort as BK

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


@router.get("/dossier")
async def dossier(adresse: str, db: AsyncSession = Depends(get_db)):
    """Ejendomsmappe: matrikel, BBR, planer og byggeret, jord/støj/forurening, salg og dokumenter for én adresse."""
    from app.services import dossier as D
    if len(adresse.strip()) < 4:
        raise HTTPException(400, "Skriv en adresse")
    return await _safe(D.dossier(db, adresse.strip()[:200]))


@router.get("/luftfoto")
async def luftfoto(x: float, y: float, r: float = 40):
    """Luftfoto over et punkt i UTM32 (ETRS89/zone 32) som data-URL med bbox – til omrids og AI-analyse."""
    from app.services import dossier as D
    if not (400000 < x < 900000 and 6000000 < y < 6450000):
        raise HTTPException(400, "Koordinaten ligger ikke i Danmark")
    return await _safe(D.aerial(x, y, max(15.0, min(r, 120.0))))


@router.get("/plantegninger")
async def plantegninger(adresse: str):
    """Plantegninger fra salgsannoncer (Boligsiden – nuværende og tidligere salg) for adressen."""
    from app.services import dossier as D
    if len(adresse.strip()) < 4:
        raise HTTPException(400, "Skriv en adresse")
    return await _safe(D.listing_plans(adresse))


@router.get("/lookup")
async def lookup(adresse: str, grund: float | None = None, areal: float | None = None, kategori: str = "hus"):
    if len(adresse.strip()) < 4:
        raise HTTPException(400, "Skriv en adresse")
    return await _safe(P.lookup(adresse, grund, areal, kategori))


@router.get("/comps")
async def comps(adresse: str, radius: float = 250, aar: int = 3, db: AsyncSession = Depends(get_db)):
    """Naboernes faktiske salgspriser (Datafordeleren). 409 = adgang/nøgler mangler – beskeden siger hvad der skal gøres."""
    if len(adresse.strip()) < 4:
        raise HTTPException(400, "Skriv en adresse")
    try:
        return await SD.comps(db, adresse, max(50.0, min(radius, 1000.0)), max(1, min(aar, 10)))
    except SD.SetupNeeded as e:
        raise HTTPException(409, str(e)) from e
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Datafordeleren svarede ikke: {e}") from e


@router.get("/comps/status")
async def comps_status(db: AsyncSession = Depends(get_db)):
    return await SD.status(db)


class ScanIn(BaseModel):
    omraade: dict = Field(default_factory=dict)
    boliger: list[dict] = Field(default_factory=list, max_length=BK.MAX_LISTINGS)
    kategori: str = "hus"
    maal_margin: float = Field(default=15, ge=0, le=60)
    max_pris: float = Field(default=0, ge=0)


@router.post("/area-scan")
async def area_scan(body: ScanIn):
    """Gennemgå boligerne i et område (tegnet på kortet, cirkel eller postnummer/by) og rangér købscases."""
    return await _safe(BK.scan(body.omraade, body.boliger, body.kategori, body.maal_margin, body.max_pris))
