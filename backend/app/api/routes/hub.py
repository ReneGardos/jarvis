"""Personlig hub: samlet indbakke og samlet kalender på tværs af alle brugerens konti (læsning)."""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import User
from app.db.session import get_db
from app.services import hub as H

router = APIRouter(prefix="/api/hub", tags=["hub"], dependencies=[Depends(current_user)])


@router.get("/inbox")
async def inbox(unread: bool = False, q: str = "", limit: int = 30, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await H.inbox(db, user.id, limit=max(1, min(limit, 60)), unread=unread, q=q[:80])


@router.get("/message")
async def message(source: str, uid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    try:
        return await H.read(db, user.id, source[:80], uid[:200])
    except ValueError as e:
        raise HTTPException(404, str(e)) from None
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, (str(e) or type(e).__name__)[:200]) from None


@router.get("/attachment")
async def attachment(source: str, msg: str, id: str, name: str = "bilag", user: User = Depends(current_user)):
    """Hent et bilag fra en Gmail-mail (åbnes/downloades i appen). Kun brugerens egne forbundne konti."""
    import base64
    import re as _re

    from fastapi.responses import Response
    conn = next((c for c in await H._conns(user.id) if c["id"] == source and c.get("kind") == "gmail" and c.get("via") != "composio"), None)
    if not conn or not _re.fullmatch(r"[\w-]{1,200}", msg) or not _re.fullmatch(r"[\w-]{1,2000}", id):
        raise HTTPException(404, "Bilaget findes ikke")
    try:
        data = await H.gmail_api_get(user.id, conn, f"messages/{msg}/attachments/{id}")
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, str(e)[:200]) from None
    raw = base64.urlsafe_b64decode(str(data.get("data") or "") + "=" * (-len(str(data.get("data") or "")) % 4))
    safe = _re.sub(r"[^\w.\- æøåÆØÅ]", "_", name)[:120] or "bilag"
    import mimetypes
    mime = mimetypes.guess_type(safe)[0] or "application/octet-stream"
    inline = mime in ("application/pdf", "image/png", "image/jpeg", "image/gif", "text/plain")
    from urllib.parse import quote
    return Response(raw, media_type=mime, headers={"Content-Disposition": f"{'inline' if inline else 'attachment'}; filename*=UTF-8''{quote(safe)}",
                                                   "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox"})


@router.get("/agenda")
async def agenda(start: datetime | None = None, days: int = 2, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await H.agenda(db, user.id, start=start, days=days)
