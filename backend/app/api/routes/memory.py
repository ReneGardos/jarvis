from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import Memory, User
from app.db.session import get_db
from app.memory.scoring import KINDS
from app.memory import scoring
from app.memory.service import memory_service
from app.services.audit import audit

router = APIRouter(prefix="/api/memory", tags=["memory"], dependencies=[Depends(current_user)])


class MemoryIn(BaseModel):
    kind: str = "fact"
    content: str = Field(min_length=3, max_length=1000)
    importance: float = Field(0.6, ge=0, le=1)
    tags: list[str] = []
    pinned: bool = False
    tier: str | None = None


class MemoryPatch(BaseModel):
    content: str | None = None
    kind: str | None = None
    importance: float | None = None
    tier: str | None = None
    pinned: bool | None = None
    tags: list[str] | None = None
    confirm: bool | None = None          # "Passer": antagelsen er bekræftet


def _out(m: Memory) -> dict:
    return {"id": m.id, "kind": m.kind, "content": m.content, "tier": m.tier, "importance": m.importance,
            "access_count": m.access_count, "pinned": m.pinned, "tags": m.tags, "created_at": m.created_at,
            "updated_at": m.updated_at, "expires_at": m.expires_at, "source_conversation_id": m.source_conversation_id,
            "status": m.status, "source": m.source, "assumption": scoring.is_assumption(m.tags), "deduplicated": bool(getattr(m, "deduplicated", False))}


@router.get("")
async def list_memories(kind: str | None = None, tier: str | None = None, q: str = "", limit: int = 200,
                        status: str = "active", db: AsyncSession = Depends(get_db)):
    if q and status == "active":
        return [_out(m) for m in await memory_service.search(db, q, limit=min(limit, 50), kind=kind)]
    stmt = (select(Memory).where(Memory.superseded_by.is_(None), Memory.status == status)
            .order_by(Memory.pinned.desc(), Memory.updated_at.desc()))
    if kind:
        stmt = stmt.where(Memory.kind == kind)
    if tier:
        stmt = stmt.where(Memory.tier == tier)
    return [_out(m) for m in (await db.scalars(stmt.limit(limit))).all()]


@router.get("/stats")
async def stats(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Memory.kind, Memory.tier, func.count())
                             .where(Memory.superseded_by.is_(None), Memory.status == "active")
                             .group_by(Memory.kind, Memory.tier))).all()
    pending = await db.scalar(select(func.count()).select_from(Memory).where(Memory.status == "pending"))
    return {"groups": [{"kind": k, "tier": t, "count": c} for k, t, c in rows], "pending": pending or 0}


class MemorySettings(BaseModel):
    review: bool


@router.get("/settings")
async def get_settings(user: User = Depends(current_user)):
    return {"review": bool((user.preferences or {}).get("memory_review"))}


@router.put("/settings")
async def put_settings(body: MemorySettings, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, user.id)
    u.preferences = {**(u.preferences or {}), "memory_review": body.review}
    await db.commit()
    return {"review": body.review}


@router.get("/export", summary="Alle dine minder som JSON (dataportabilitet)")
async def export(db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Memory).order_by(Memory.id))).all()
    return {"memories": [_out(m) for m in rows]}


@router.post("")
async def create(body: MemoryIn, db: AsyncSession = Depends(get_db)):
    if body.kind not in KINDS:
        raise HTTPException(400, f"kind skal være en af {sorted(KINDS)}")
    m = await memory_service.add(db, body.kind, body.content, body.importance, tags=body.tags, pinned=body.pinned,
                                 tier=body.tier)
    await audit(db, "user", "memory.create", str(m.id))
    return _out(m)


@router.post("/{mid}/approve")
async def approve(mid: int, db: AsyncSession = Depends(get_db)):
    m = await db.get(Memory, mid)
    if not m:
        raise HTTPException(404, "Mindet findes ikke")
    m.status = "active"
    m.tags = scoring.confirm_tags(m.tags)          # godkendt af brugeren = bekræftet
    await db.commit()
    await db.refresh(m)
    await audit(db, "user", "memory.approve", str(mid))
    return _out(m)


@router.post("/{mid}/reject")
async def reject(mid: int, db: AsyncSession = Depends(get_db)):
    if not await memory_service.delete(db, mid):
        raise HTTPException(404, "Mindet findes ikke")
    await audit(db, "user", "memory.reject", str(mid))
    return {"ok": True}


@router.patch("/{mid}")
async def patch(mid: int, body: MemoryPatch, db: AsyncSession = Depends(get_db)):
    m = await memory_service.update(db, mid, **body.model_dump(exclude_none=True))
    if not m:
        raise HTTPException(404, "Mindet findes ikke")
    await audit(db, "user", "memory.update", str(mid))
    return _out(m)


@router.delete("/{mid}")
async def delete(mid: int, db: AsyncSession = Depends(get_db)):
    if not await memory_service.delete(db, mid):
        raise HTTPException(404, "Mindet findes ikke")
    await audit(db, "user", "memory.delete", str(mid))
    return {"ok": True}
