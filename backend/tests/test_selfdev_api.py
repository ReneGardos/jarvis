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
            # selvkørende udvikling: kun ejeren, og valgene gemmes i databasen
            assert (await c.get("/api/selfdev/auto", headers=a)).status_code == 403
            assert (await c.post("/api/selfdev/auto/run", headers=a)).status_code == 403
            d = (await c.get("/api/selfdev/auto", headers=admin)).json()
            assert d["on"] is True and d["publish"] is False
            d = (await c.post("/api/selfdev/auto", json={"on": False, "wish": "Lav en ny knap"}, headers=admin)).json()
            assert d["on"] is False and d["wishes"] == ["Lav en ny knap"]
            assert (await c.get("/api/selfdev/auto", headers=admin)).json()["wishes"] == ["Lav en ny knap"]
            r = await c.post("/api/selfdev/auto/run", headers=admin)          # uden GitHub: pæn besked i loggen, ingen 500
            assert r.status_code == 200 and "Gik i stå" in r.json()["log"]
            for path in ("selfdev", "selftest-selfdev"):
                assert (await c.post(f"/api/cron/{path}")).status_code == 401
            r = await c.post("/api/selfdev/merge", json={"branch": "main"}, headers=admin)
            assert r.status_code == 400
    run(scenario())
