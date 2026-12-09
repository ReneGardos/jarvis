"""Apps: Jarvis bygger, udgiver og retter rigtige apps i ejerens GitHub (kun ejeren – det er ejerens nøgler)."""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.db.session import get_db
from app.services import appbuilder as ab
from app.services.audit import audit

router = APIRouter(prefix="/api/apps", tags=["apps"], dependencies=[Depends(require_role("super_admin"))])
_REPO = re.compile(r"^[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$")


class CreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=8000)
    files: dict[str, str] | None = None   # fra Kodeværkstedet: udgiv filerne som de er (ingen AI)


class ChangeIn(BaseModel):
    instruction: str = Field(min_length=3, max_length=8000)


class AdoptIn(BaseModel):
    repo: str


class PushIn(BaseModel):
    files: dict[str, str] = Field(default_factory=dict)
    delete: list[str] = Field(default_factory=list)
    message: str = Field(default="Opdateret fra Webstudiet", max_length=200)


def _repo(owner: str, name: str) -> str:
    full = f"{owner}/{name}"
    if not _REPO.match(full):
        raise HTTPException(422, "Ugyldigt repo-navn")
    return full


async def _run(coro):
    try:
        return await coro
    except ab.AppError as e:
        raise HTTPException(400, str(e)) from e


@router.get("")
async def list_apps(db: AsyncSession = Depends(get_db)):
    return {"apps": await _run(ab.list_apps(db)), "vercel": bool(await ab.secret(db, "vercel_token"))}


@router.get("/setup")
async def setup(db: AsyncSession = Depends(get_db)):
    """Webstudiet: er GitHub/Vercel klar? (fejler aldrig – forklarer hvad der mangler)"""
    return await ab.setup_status(db)


@router.post("")
async def create_app(body: CreateIn, db: AsyncSession = Depends(get_db)):
    if not body.files and len(body.description.strip()) < 5:
        raise HTTPException(422, "Beskriv hvad appen skal kunne")
    r = await _run(ab.create_app(db, body.name, body.description, body.files))
    await audit(db, "user", "apps.create", r["repo"])
    return r


@router.post("/adopt")
async def adopt(body: AdoptIn, db: AsyncSession = Depends(get_db)):
    full = body.repo.strip().removeprefix("https://github.com/").strip("/")
    if not _REPO.match(full):
        raise HTTPException(422, "Skriv repoet som ejer/navn")
    r = await _run(ab.adopt_app(db, full))
    await audit(db, "user", "apps.adopt", full)
    return r


@router.get("/{owner}/{name}")
async def status(owner: str, name: str, db: AsyncSession = Depends(get_db)):
    return await _run(ab.app_status(db, _repo(owner, name)))


@router.post("/{owner}/{name}/change")
async def change(owner: str, name: str, body: ChangeIn, db: AsyncSession = Depends(get_db)):
    full = _repo(owner, name)
    r = await _run(ab.change_app(db, full, body.instruction))
    if r.get("commit"):
        await audit(db, "user", "apps.change", full)
    return r


@router.post("/{owner}/{name}/undo")
async def undo(owner: str, name: str, db: AsyncSession = Depends(get_db)):
    full = _repo(owner, name)
    r = await _run(ab.undo_app(db, full))
    await audit(db, "user", "apps.undo", full)
    return r


@router.get("/{owner}/{name}/files")
async def files(owner: str, name: str, db: AsyncSession = Depends(get_db)):
    return await _run(ab.read_files(db, _repo(owner, name)))


@router.post("/{owner}/{name}/push")
async def push(owner: str, name: str, body: PushIn, db: AsyncSession = Depends(get_db)):
    full = _repo(owner, name)
    if not body.files and not body.delete:
        raise HTTPException(422, "Ingen filer at skubbe")
    r = await _run(ab.push_files(db, full, body.files, body.delete, body.message))
    if not r["unchanged"]:
        await audit(db, "user", "apps.push", full)
    return r
