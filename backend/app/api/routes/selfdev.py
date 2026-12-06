"""Selvudvikling: Jarvis ændrer sin egen kode via grene og pull requests (kun ejeren – det er ejerens GitHub-nøgle)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.db.session import get_db
from app.services import selfdev as sd
from app.services.appbuilder import AppError
from app.services.audit import audit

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


async def _run(coro):
    try:
        return await coro
    except AppError as e:
        msg = str(e)
        if msg.startswith("SENSITIVE: "):
            raise HTTPException(409, msg.removeprefix("SENSITIVE: ")) from e
        raise HTTPException(400, msg) from e


def _dump(items) -> list[dict]:
    return [i.model_dump() for i in items]


@router.get("")
async def sessions(db: AsyncSession = Depends(get_db)):
    return await _run(sd.list_sessions(db))


@router.post("/start")
async def start(body: StartIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.start(db, body.instruction, _dump(body.history), _dump(body.attachments)))
    if r.get("branch"):
        await audit(db, "user", "selfdev.start", r["branch"])
    return r


@router.post("/message")
async def message(body: MessageIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.message(db, body.branch, body.instruction, _dump(body.attachments)))
    if r.get("commit"):
        await audit(db, "user", "selfdev.change", body.branch)
    return r


@router.get("/session")
async def session(branch: str, db: AsyncSession = Depends(get_db)):
    return await _run(sd.session(db, branch))


@router.post("/fix")
async def fix(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.fix_checks(db, body.branch))
    await audit(db, "user", "selfdev.fix", body.branch)
    return r


@router.post("/update")
async def update(body: BranchIn, db: AsyncSession = Depends(get_db)):
    return await _run(sd.update_from_main(db, body.branch))


@router.post("/undo")
async def undo(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.undo(db, body.branch))
    await audit(db, "user", "selfdev.undo", body.branch)
    return r


@router.post("/merge")
async def merge(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.merge(db, body.branch, body.confirm_sensitive))
    await audit(db, "user", "selfdev.merge", body.branch, details={"sensitive_confirmed": body.confirm_sensitive})
    return r


@router.post("/close")
async def close(body: BranchIn, db: AsyncSession = Depends(get_db)):
    r = await _run(sd.close(db, body.branch))
    await audit(db, "user", "selfdev.close", body.branch)
    return r
