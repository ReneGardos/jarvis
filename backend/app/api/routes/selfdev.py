"""Selvudvikling: Jarvis ændrer sin egen kode via grene og pull requests (kun ejeren – det er ejerens GitHub-nøgle)."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.db.session import get_db
from app.services import selfdev as sd
from app.services import selfdev_auto as auto
from app.services.appbuilder import AppError
from app.services.audit import audit

log = logging.getLogger("jarvis.selfdev")
router = APIRouter(prefix="/api/selfdev", tags=["selfdev"], dependencies=[Depends(require_role("super_admin"))])


class Turn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    text: str = Field(max_length=8000)


class Attachment(BaseModel):
    name: str = Field(default="fil", max_length=120)
    kind: str = Field(default="file", pattern="^(file|element|move|note)$")
    text: str | None = Field(default=None, max_length=80_000)
    data_url: str | None = Field(default=None, max_length=4_200_000)


class StartIn(BaseModel):
    instruction: str = Field(min_length=3, max_length=12_000)
    history: list[Turn] = Field(default_factory=list, max_length=20)
    attachments: list[Attachment] = Field(default_factory=list, max_length=sd.MAX_ATTACH)


class MessageIn(BaseModel):
    branch: str = Field(max_length=120)
    instruction: str = Field(min_length=2, max_length=12_000)
    attachments: list[Attachment] = Field(default_factory=list, max_length=sd.MAX_ATTACH)


class BranchIn(BaseModel):
    branch: str = Field(max_length=120)
    confirm_sensitive: bool = False


class AutoIn(BaseModel):
    on: bool | None = None
    publish: bool | None = None
    goal: str | None = Field(default=None, max_length=1500)
    wish: str | None = Field(default=None, max_length=3000)
    remove_wish: int | None = Field(default=None, ge=0, le=100)


async def _run(coro, db: AsyncSession | None = None, what: str = ""):
    """Kør, og gør enhver fejl læselig. Fejl i ændringer gemmes i revisionsloggen, så de kan findes bagefter."""
    try:
        return await coro
    except AppError as e:
        msg = str(e)
        if msg.startswith("SENSITIVE: "):
            raise HTTPException(409, msg.removeprefix("SENSITIVE: ")) from e
        await _log(db, what, msg)
        raise HTTPException(400, msg) from e
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        log.exception("selfdev %s fejlede", what)
        msg = f"{type(e).__name__}: {e}"[:300]
        await _log(db, what, msg)
        raise HTTPException(502, f"Noget gik galt undervejs ({msg}). Main er ikke ændret – prøv igen.") from e


async def _log(db: AsyncSession | None, what: str, msg: str) -> None:
    if db is None or not what:
        return
    try:
        await db.rollback()
        await audit(db, "user", "selfdev.failed", what, details={"error": msg[:600]})
    except Exception:  # noqa: BLE001
        log.warning("kunne ikke gemme fejlen i revisionsloggen")


def _dump(items) -> list[dict]:
    return [i.model_dump() for i in items]


@router.get("")
async def sessions(db: AsyncSession = Depends(get_db)):
    return await _run(sd.list_sessions(db))


@router.post("/start")
async def start(body: StartIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.start(db, body.instruction, _dump(body.history), _dump(body.attachments)), db, "start")
    if r.get("branch"):
        await audit(db, "user", "selfdev.start", r["branch"])
    return r


@router.post("/message")
async def message(body: MessageIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.message(db, body.branch, body.instruction, _dump(body.attachments)), db, "message")
    if r.get("commit"):
        await audit(db, "user", "selfdev.change", body.branch)
    return r


@router.get("/session")
async def session(branch: str, db: AsyncSession = Depends(get_db)):
    return await _run(sd.session(db, branch))


@router.post("/fix")
async def fix(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.fix_checks(db, body.branch), db, "fix_checks")
    await audit(db, "user", "selfdev.fix", body.branch)
    return r


@router.post("/update")
async def update(body: BranchIn, db: AsyncSession = Depends(get_db)):
    return await _run(sd.update_from_main(db, body.branch), db, "update_from_main")


@router.post("/undo")
async def undo(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.undo(db, body.branch), db, "undo")
    await audit(db, "user", "selfdev.undo", body.branch)
    return r


@router.post("/merge")
async def merge(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.merge(db, body.branch, body.confirm_sensitive), db, "merge")
    await audit(db, "user", "selfdev.merge", body.branch, details={"sensitive_confirmed": body.confirm_sensitive})
    return r


@router.post("/close")
async def close(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.close(db, body.branch))
    await audit(db, "user", "selfdev.close", body.branch)
    return r


@router.get("/auto")
async def auto_get(db: AsyncSession = Depends(get_db)):
    return auto.public(await auto.load(db))


@router.post("/auto")
async def auto_set(body: AutoIn, db: AsyncSession = Depends(get_db)):
    d = body.model_dump(exclude_none=True)
    st = await auto.change(db, d)
    if {"on", "publish"} & set(d):
        await audit(db, "user", "selfdev.auto", "", details={k: d[k] for k in ("on", "publish") if k in d})
    return auto.public(st)


@router.post("/auto/run")
async def auto_run(db: AsyncSession = Depends(get_db)):
    r = await auto.step(db, force=True, chain=True)
    return {**r, "auto": auto.public(await auto.load(db))}
