"""Planlagt 'hjerteslag' til serverless-drift. Kaldes af Vercel Cron og/eller GitHub Actions – aldrig af brugere."""
from __future__ import annotations

import asyncio
import hmac
import logging
import os

from fastapi import APIRouter, Header, HTTPException

from app.core.config import get_settings

router = APIRouter(prefix="/api/cron", tags=["cron"])
log = logging.getLogger("jarvis.cron")

# GitHub Actions kan bevise, hvem der kalder, med et kortlivet OIDC-token (signeret af GitHub). Så kræver
# hjerteslaget hvert 15. minut ingen hemmelighed i GitHub: kun workflowet cron-tick.yml på main i dit eget repo
# får adgang. Forks har et andet "repository"-claim og afvises.
GH_ISSUER = "https://token.actions.githubusercontent.com"
GH_AUDIENCE = "jarvis-cron"
_jwks = None


def _gh_repo() -> str:
    return os.environ.get("CRON_GITHUB_REPO", "ReneGardos/jarvis")


def check_github_claims(claims: dict, repo: str) -> bool:
    """Ren funktion: er tokenet fra cron-workflowet på main i det rigtige repo?"""
    return (claims.get("repository", "").lower() == repo.lower()
            and claims.get("ref") == "refs/heads/main"
            and str(claims.get("workflow_ref", "")).lower().startswith(f"{repo}/.github/workflows/cron-tick.yml@".lower())
            and claims.get("event_name") in ("schedule", "workflow_dispatch"))


def _verify_github_sync(token: str) -> dict:
    import jwt
    global _jwks
    if _jwks is None:
        _jwks = jwt.PyJWKClient(f"{GH_ISSUER}/.well-known/jwks", cache_keys=True, timeout=10)
    key = _jwks.get_signing_key_from_jwt(token)
    return jwt.decode(token, key.key, algorithms=["RS256"], audience=GH_AUDIENCE, issuer=GH_ISSUER)


async def _github_ok(token: str) -> bool:
    if token.count(".") != 2 or len(token) > 8000:
        return False
    try:
        claims = await asyncio.to_thread(_verify_github_sync, token)
    except Exception as e:  # noqa: BLE001 – ugyldigt/udløbet token eller GitHub utilgængelig
        log.info("GitHub-token afvist: %s", type(e).__name__)
        return False
    return check_github_claims(claims, _gh_repo())


def _authorized(authorization: str | None) -> bool:
    secret = get_settings().cron_secret
    if not secret or len(secret) < 24:
        return False                      # ingen (eller for svag) hemmelighed sat → endpointet er slået fra
    given = (authorization or "").removeprefix("Bearer ").strip()
    return hmac.compare_digest(given.encode(), secret.encode())


@router.api_route("/tick", methods=["GET", "POST"])
async def tick(authorization: str | None = Header(default=None)):
    if not _authorized(authorization) and not await _github_ok((authorization or "").removeprefix("Bearer ").strip()):
        raise HTTPException(401, "Ikke tilladt")
    from app.services.automation import tick as run_tick
    return await run_tick()
