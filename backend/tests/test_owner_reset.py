"""Nødnulstilling af ejerens adgangskode fra miljøet."""
import os
from types import SimpleNamespace

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.db.bootstrap import reset_owner_password  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def cfg(**kw):
    base = dict(admin_password_reset=True, admin_email="ejer@jarvis.test", admin_password="Ny-ejer-kode-2026!")
    return SimpleNamespace(**{**base, **kw})


def test_reset_only_with_flag_strong_password_and_owner(users):
    async def scenario():
        async with client() as c:
            login = lambda pw: c.post("/api/auth/login", json={"email": "ejer@jarvis.test", "password": pw})  # noqa: E731
            for _ in range(5):
                await login("forkert-forkert")                      # låser kontoen
            assert (await login("Ejer-adgangskode-123")).status_code in (401, 403, 423, 429)
            assert await reset_owner_password(cfg(admin_password_reset=False)) is False
            assert await reset_owner_password(cfg(admin_password="kort")) is False
            assert await reset_owner_password(cfg(admin_email="a@jarvis.test")) is False   # ikke ejer
            assert await reset_owner_password(cfg()) is True
            assert await reset_owner_password(cfg()) is False                              # idempotent
            from app.core.ratelimit import DEFAULT_WINDOW
            DEFAULT_WINDOW.hits.clear()
            r = await login("Ny-ejer-kode-2026!")
            assert r.status_code == 200, r.text
    run(scenario())
