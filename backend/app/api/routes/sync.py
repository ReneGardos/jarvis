"""Synkronisering af appens data mellem brugerens enheder. Serveren er autoritativ pr. samling med optimistisk
låsning (rev); selve fletningen sker i appen, som kender datatyperne (se lite/sync.js)."""
from __future__ import annotations

import json
import re

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import SyncDoc, User
from app.db.session import get_db

router = APIRouter(prefix="/api/sync", tags=["sync"], dependencies=[Depends(current_user)])

COLLECTION = re.compile(r"^[a-z][a-zA-Z0-9_.]{1,39}$")
MAX_BYTES = 3_500_000          # Vercel tillader ca. 4,5 MB pr. request
MAX_ITEMS = 20_000


class PutIn(BaseModel):
    base_rev: int
    data: list


def _check(col: str) -> None:
    if not COLLECTION.match(col):
        raise HTTPException(400, "Ugyldigt samlingsnavn")


@router.get("")
async def manifest(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(SyncDoc.collection, SyncDoc.rev, SyncDoc.bytes, SyncDoc.updated_at))).all()
    return {"collections": {c: {"rev": r, "bytes": b, "updated_at": u} for c, r, b, u in rows}}


@router.get("/{col}")
async def get_collection(col: str, db: AsyncSession = Depends(get_db)):
    _check(col)
    d = await db.scalar(select(SyncDoc).where(SyncDoc.collection == col))
    return {"rev": d.rev if d else 0, "data": d.data if d else []}


@router.put("/{col}")
async def put_collection(col: str, body: PutIn, request: Request, user: User = Depends(current_user),
                         db: AsyncSession = Depends(get_db)):
    _check(col)
    size = len(json.dumps(body.data, ensure_ascii=False, default=str).encode())
    if size > MAX_BYTES:
        raise HTTPException(413, f"Samlingen er for stor til at synkronisere ({size // 1024} KB, maks. {MAX_BYTES // 1024} KB)")
    if len(body.data) > MAX_ITEMS:
        raise HTTPException(413, "For mange elementer i samlingen")
    # Lås rækken, så to enheder ikke kan skrive samme rev samtidig
    d = await db.scalar(select(SyncDoc).where(SyncDoc.collection == col).with_for_update())
    current = d.rev if d else 0
    if body.base_rev != current:
        return JSONResponse(status_code=409, content={"detail": "Ændret på en anden enhed", "rev": current,
                                                      "data": d.data if d else []})
    if d is None:
        d = SyncDoc(collection=col, rev=0, data=[])
        db.add(d)
    d.data, d.rev, d.bytes = body.data, current + 1, size
    await db.commit()
    return {"rev": d.rev}
