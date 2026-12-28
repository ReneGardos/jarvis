"""Synkronisering af appens data mellem brugerens enheder. Serveren er autoritativ pr. samling med optimistisk
låsning (rev); selve fletningen sker i appen, som kender datatyperne (se lite/sync.js)."""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import SyncDoc, User
from app.db.session import get_db
from app.sundhed.seal import SealError, seal, unseal

router = APIRouter(prefix="/api/sync", tags=["sync"], dependencies=[Depends(current_user)])

COLLECTION = re.compile(r"^[a-z][a-zA-Z0-9_.]{1,39}$")
MAX_BYTES = 3_500_000          # Vercel tillader ca. 4,5 MB pr. request
MAX_ITEMS = 20_000


# Sikkerhedskopi: fjerner én skrivning en stor del af en samling, gemmes den forrige udgave i "bak.<samling>" i ca. 30 dage.
BAK = "bak."
BAK_DAYS = 30


def big_loss(old: list, new: list) -> bool:
    """Forsvinder mindst 3 elementer og mindst halvdelen, eller mister et enkelt dokument (profil, investering) over halvdelen af sit indhold? Ren funktion."""
    def ident(x):
        return str(x["id"]) if isinstance(x, dict) and x.get("id") is not None else json.dumps(x, sort_keys=True, default=str)
    before, after = {ident(x) for x in old or []}, {ident(x) for x in new or []}
    gone = len(before - after)
    if gone >= 3 and gone * 2 >= len(before):
        return True
    if len(before) > 2:
        return False
    a, b = (len(json.dumps(x or [], ensure_ascii=False, default=str)) for x in (old, new))
    return a > 200 and b * 2 < a


async def _backup(db: AsyncSession, col: str, old: list, size: int) -> None:
    now = datetime.now(timezone.utc)
    await db.execute(delete(SyncDoc).where(SyncDoc.collection.like(BAK + "%"), SyncDoc.updated_at < now - timedelta(days=BAK_DAYS)))
    name = (BAK + col)[:40]
    b = await db.scalar(select(SyncDoc).where(SyncDoc.collection == name))
    if b is None:
        db.add(SyncDoc(collection=name, rev=1, data=seal(col, old), bytes=size))
    elif len(old) >= len(_open(col, b.data)) or b.updated_at < now - timedelta(days=7):      # tømmes en samling i flere hug, beholdes den fyldigste kopi
        b.data, b.rev, b.bytes, b.updated_at = seal(col, old), b.rev + 1, size, now


class PutIn(BaseModel):
    base_rev: int
    data: list


def _open(col: str, data: list | None) -> list:
    """Følsomme samlinger ligger krypteret (app/sundhed/seal.py). Kan de ikke låses op, svares der med en fejl – aldrig med en tom liste."""
    try:
        return unseal(col, data)
    except SealError as e:
        raise HTTPException(503, str(e)) from e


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
    return {"rev": d.rev if d else 0, "data": _open(col, d.data) if d else []}


@router.put("/{col}")
async def put_collection(col: str, body: PutIn, request: Request, user: User = Depends(current_user),
                         db: AsyncSession = Depends(get_db)):
    _check(col)
    if col.startswith(BAK):
        raise HTTPException(400, "Sikkerhedskopier kan ikke overskrives")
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
                                                      "data": _open(col, d.data) if d else []})
    if d is None:
        d = SyncDoc(collection=col, rev=0, data=[])
        db.add(d)
    old = _open(col, d.data)
    if big_loss(old, body.data):
        await _backup(db, col, old, d.bytes)
    d.data, d.rev, d.bytes = seal(col, body.data), current + 1, size
    await db.commit()
    return {"rev": d.rev}


@router.delete("/backups")
async def delete_backups(db: AsyncSession = Depends(get_db)):
    """Slet alle brugerens sikkerhedskopier (det, der er slettet, skal kunne slettes helt)."""
    rows = (await db.scalars(select(SyncDoc).where(SyncDoc.collection.like(BAK + "%")))).all()
    for r in rows:
        await db.delete(r)
    await db.commit()
    return {"slettet": len(rows)}
