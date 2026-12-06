"""Forbind GitHub fra appen (Jarvis' egen GitHub-app). Start/status/afbryd kun for ejeren; GitHubs tilbagekald er
offentlige, men beskyttet af engangskoden (state) og af at installationen tjekkes mod appens egen nøgle."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.core.config import get_settings
from app.db.session import get_db
from app.services import github_app as gha
from app.services.appbuilder import AppError
from app.services.audit import audit

owner = APIRouter(prefix="/api/github", tags=["github"], dependencies=[Depends(require_role("super_admin"))])
public = APIRouter(prefix="/api/github", tags=["github"])


@owner.post("/start")
async def start(request: Request, db: AsyncSession = Depends(get_db)):
    return await gha.start(db, str(request.base_url), get_settings().public_app_url)


@owner.get("/status")
async def status(db: AsyncSession = Depends(get_db)):
    return await gha.status(db)


@owner.post("/disconnect")
async def disconnect(db: AsyncSession = Depends(get_db)):
    await gha.disconnect(db)
    await audit(db, "user", "github.disconnect", "github_app")
    return {"ok": True}


@public.get("/created", response_class=HTMLResponse)
async def created(code: str = "", state: str = "", db: AsyncSession = Depends(get_db)):
    app_url = get_settings().public_app_url
    try:
        install_url = await gha.created(db, code, state)
    except AppError as e:
        return HTMLResponse(gha.page("GitHub blev ikke forbundet", str(e), app_url, ok=False), status_code=400)
    await audit(db, "user", "github.app_created", "github_app")
    return RedirectResponse(install_url, status_code=302)


@public.get("/installed", response_class=HTMLResponse)
async def installed(installation_id: str = "", setup_action: str = "", db: AsyncSession = Depends(get_db)):
    app_url = get_settings().public_app_url
    try:
        app = await gha.installed(db, installation_id)
    except AppError as e:
        return HTMLResponse(gha.page("GitHub blev ikke forbundet", str(e), app_url, ok=False), status_code=400)
    await audit(db, "user", "github.installed", str(app.get("account") or ""))
    return HTMLResponse(gha.page("GitHub er forbundet", "Jarvis kan nu lave ændringer i sin egen kode – altid på en "
                                 "separat gren, og først live når du trykker Udgiv.", app_url))


@public.post("/hook")
async def hook():
    raise HTTPException(404, "Ikke i brug")


router = APIRouter()
router.include_router(owner)
router.include_router(public)
