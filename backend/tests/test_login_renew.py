"""Login huskes: /api/auth/renew forlænger en gyldig session, men aldrig en, der er logget ud, udløbet eller et fjernsyns."""
import os
from datetime import datetime, timedelta, timezone

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("sqlalchemy")
pytest.importorskip("httpx")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import select, update  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.security import decode_token  # noqa: E402
from app.db.models import AuthSession  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session  # noqa: E402
from test_tenant_api import _reset, client, login, run  # noqa: E402


def test_renew_forlaenger_men_genopliver_ikke():
    async def go():
        await _reset()
        async with client() as c:
            h = await login(c, "ejer@jarvis.test", "Ejer-adgangskode-123")
            c.cookies.clear()
            sid = decode_token(h["Authorization"][7:], get_settings().jwt_secret).session_id

            async def saet(**v):
                async with system_session(SessionLocal) as db:
                    await db.execute(update(AuthSession).where(AuthSession.id == sid).values(**v))
                    await db.commit()

            async def udloeb():
                async with system_session(SessionLocal) as db:
                    return await db.scalar(select(AuthSession.expires_at).where(AuthSession.id == sid))

            now = datetime.now(timezone.utc)
            assert await udloeb() > now + timedelta(days=89)
            await saet(expires_at=now + timedelta(hours=2))
            r = await c.post("/api/auth/renew", headers=h)
            assert r.status_code == 200 and r.json()["renewed"], r.text
            assert await udloeb() > now + timedelta(days=89)
            ny = {"Authorization": "Bearer " + r.json()["access_token"]}
            assert decode_token(r.json()["access_token"], get_settings().jwt_secret).session_id == sid
            assert (await c.get("/api/auth/me", headers=ny)).status_code == 200

            await saet(user_agent="Fjernsyn: Stuen", expires_at=now + timedelta(days=3))
            assert (await c.post("/api/auth/renew", headers=ny)).json() == {"renewed": False}
            assert await udloeb() < now + timedelta(days=4)

            await saet(expires_at=now - timedelta(minutes=1))
            assert (await c.post("/api/auth/renew", headers=ny)).status_code == 401
            await saet(expires_at=now + timedelta(days=3), revoked=True)
            assert (await c.post("/api/auth/renew", headers=ny)).status_code == 401
            assert (await c.post("/api/auth/renew")).status_code == 401
    run(go())
