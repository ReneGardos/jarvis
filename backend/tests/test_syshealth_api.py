"""System-overblikket over HTTP mod Postgres: hjerteslaget huskes, tal er brugerens egne, kræver login."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_system_health(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/system/health")).status_code == 401
            h = (await c.get("/api/system/health", headers=a)).json()
            assert h["database"]["tone"] == "ok" and h["heartbeat"]["tone"] == "warn"          # intet hjerteslag endnu
            assert h["jobs"]["working"] == 0 and h["devices"]["tone"] == "idle"
            await c.post("/api/jobs", json={"goal": "Senere", "agent": "planning", "run": False}, headers=a)
            from app.services.automation import tick
            out = await tick(budget_s=5)
            assert not out.get("skipped")
            h = (await c.get("/api/system/health", headers=a)).json()
            assert h["heartbeat"]["at"] and h["heartbeat"]["tone"] in ("ok", "warn")
            assert h["jobs"]["queued"] == 1
            assert (await c.post("/api/system/nudge")).status_code == 401
            assert (await c.post("/api/system/nudge", headers=a)).json() == {"ran": False}          # lige slået → intet at gøre
            assert (await c.get("/api/system/health", headers=b)).json()["jobs"]["queued"] == 0     # B ser ikke A's opgaver
    run(scenario())
