"""Webhooks mod Postgres: lav adressen, kald den udefra, data som ubetroet input, forkert hemmelighed = 404, kun ejeren."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_webhook_starter_rutinen(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            r = await c.post("/api/automations", json={"name": "Ny ordre", "kind": "notify", "cron": "webhook",
                                                       "config": {"message": "Ny ordre kom ind", "webhook": {"hash": "forfalsket"}}}, headers=a)
            assert r.status_code == 200, r.text
            aid = r.json()["id"]
            assert "webhook" not in r.json()["config"]                                       # appen kan ikke selv sætte hash'en
            assert (await c.post(f"/api/automations/{aid}/webhook", headers=b)).status_code == 404     # ikke B's rutine
            made = (await c.post(f"/api/automations/{aid}/webhook", headers=a)).json()
            url = made["url"]
            assert f"/api/hooks/{aid}/" in url and made["automation"]["config"]["webhook"] is True
            path = url[url.index("/api/hooks/"):]
            secret = path.rsplit("/", 1)[1]
            listed = (await c.get("/api/automations", headers=a)).json()["items"]
            assert secret not in str(listed) and listed[0]["config"]["webhook"] is True
            assert (await c.post(f"/api/hooks/{aid}/forkert", json={"x": 1})).status_code == 404
            assert (await c.post(f"/api/hooks/{aid + 999}/{secret}", json={"x": 1})).status_code == 404
            r = await c.post(path, json={"ordre": 17, "kunde": "Viborg Tandklinik"})       # udefra – uden login
            assert r.status_code == 200 and r.json() == {"ok": True, "status": "ok"}, r.text
            item = (await c.get("/api/automations", headers=a)).json()["items"][0]
            assert "Ny ordre kom ind" in item["last_output"] and "Viborg Tandklinik" in item["last_output"]
            # appen gemmer rutinen igen (med den offentlige config) → webhook'en overlever
            put = await c.put(f"/api/automations/{aid}", json={"name": "Ny ordre!", "kind": "notify", "cron": "webhook",
                                                               "config": item["config"], "enabled": True}, headers=a)
            assert put.status_code == 200 and put.json()["config"]["webhook"] is True
            assert (await c.post(path, json={})).status_code == 200
            assert (await c.delete(f"/api/automations/{aid}/webhook", headers=a)).json()["config"].get("webhook") is None
            assert (await c.post(path, json={})).status_code == 404                         # slået fra
    run(scenario())
