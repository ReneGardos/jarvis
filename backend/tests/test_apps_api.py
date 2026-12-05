"""3.9: /api/apps kun for ejeren (bruger ejerens GitHub-/Vercel-nøgler)."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_apps_owner_only_and_friendly_without_token(users):
    admin, a, _ = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/apps", headers=a)).status_code == 403
            assert (await c.post("/api/apps", json={"name": "x", "description": "en app"}, headers=a)).status_code == 403
            r = await c.get("/api/apps", headers=admin)
            assert r.status_code == 400 and "GitHub-nøgle" in r.json()["detail"]
            assert (await c.get("/api/apps/ond%20ejer/x", headers=admin)).status_code in (404, 422)
            assert (await c.post("/api/apps", json={"name": "ok", "description": ""}, headers=admin)).status_code == 422
    run(scenario())
