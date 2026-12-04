"""Planlagt 'hjerteslag' til serverless-drift. Kaldes af Vercel Cron og/eller GitHub Actions – aldrig af brugere."""
from __future__ import annotations

import hmac

from fastapi import APIRouter, Header, HTTPException

from app.core.config import get_settings

router = APIRouter(prefix="/api/cron", tags=["cron"])


def _authorized(authorization: str | None) -> bool:
    secret = get_settings().cron_secret
    if not secret or len(secret) < 24:
        return False                      # ingen (eller for svag) hemmelighed sat → endpointet er slået fra
    given = (authorization or "").removeprefix("Bearer ").strip()
    return hmac.compare_digest(given.encode(), secret.encode())


@router.api_route("/tick", methods=["GET", "POST"])
async def tick(authorization: str | None = Header(default=None)):
    if not _authorized(authorization):
        raise HTTPException(401, "Ikke tilladt")
    from app.services.automation import tick as run_tick
    return await run_tick()
