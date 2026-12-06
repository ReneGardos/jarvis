"""5.1: /api/selfdev kun for ejeren (bruger ejerens GitHub-nøgle til at ændre Jarvis selv)."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_selfdev_owner_only_and_validated(users):
    admin, a, _ = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/selfdev", headers=a)).status_code == 403
            assert (await c.post("/api/selfdev/start", json={"instruction": "ret dig selv"}, headers=a)).status_code == 403
            assert (await c.post("/api/selfdev/merge", json={"branch": "jarvis/selv-x"}, headers=a)).status_code == 403
            r = await c.get("/api/selfdev", headers=admin)
            assert r.status_code == 400 and "Forbind GitHub" in r.json()["detail"]
            assert (await c.post("/api/github/start", headers=a)).status_code == 403
            assert (await c.get("/api/github/status", headers=admin)).json()["connected"] is False
            assert (await c.post("/api/selfdev/start", json={"instruction": "x"}, headers=admin)).status_code == 422
            bad = {"instruction": "ret noget", "attachments": [{"kind": "virus", "text": "x"}]}
            assert (await c.post("/api/selfdev/start", json=bad, headers=admin)).status_code == 422
            r = await c.post("/api/selfdev/merge", json={"branch": "main"}, headers=admin)
            assert r.status_code == 400
    run(scenario())
