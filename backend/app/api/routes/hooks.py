"""Webhooks udefra (offentlig – adressen er selv nøglen): POST /api/hooks/{rutine}/{hemmelighed} starter rutinen.

Kroppen (JSON eller tekst, højst 8.000 tegn) gives til rutinen som ubetroede data. Svarer 404 for alt, der ikke passer –
også en forkert hemmelighed – så adresser ikke kan gættes ved at se på svarene.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.db.models import Automation
from app.db.session import SessionLocal
from app.db.tenant import system_session

router = APIRouter(prefix="/api/hooks", tags=["webhooks"])


@router.post("/{aid}/{secret}")
async def incoming(aid: int, secret: str, request: Request):
    from app.core.ratelimit import DEFAULT_WINDOW
    from app.services import webhooks
    from app.services.automation import run_automation
    ip = request.client.host if request.client else "?"
    if DEFAULT_WINDOW.hit(f"hook:{ip}", ((30, 60.0), (300, 3600.0))) > 0 or DEFAULT_WINDOW.hit(f"hook-a:{aid}", ((20, 60.0),)) > 0:
        raise HTTPException(429, "For mange kald – vent lidt")
    async with system_session(SessionLocal) as db:
        a = await db.get(Automation, aid)
        ok = bool(a and a.enabled and webhooks.verify(a.config, secret))
    if not ok:
        raise HTTPException(404, "Findes ikke")
    raw = (await request.body())[: webhooks.MAX_PAYLOAD * 2]
    try:
        payload = await request.json() if raw and "json" in (request.headers.get("content-type") or "") else raw.decode("utf-8", "replace")
    except ValueError:
        payload = raw.decode("utf-8", "replace")
    await run_automation(aid, payload)
    async with system_session(SessionLocal) as db:
        a = await db.get(Automation, aid)
        return {"ok": a.last_status == "ok", "status": a.last_status}
