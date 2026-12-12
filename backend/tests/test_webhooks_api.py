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


def test_betinget_rutine_koerer_kun_naar_reglerne_holder(users):
    """'Kør kun, hvis ordre.total > 1000 og kunde indeholder klinik' – ellers springes kørslen over uden besked."""
    _, a, _b = users

    async def scenario():
        async with client() as c:
            when = {"match": "all", "rules": [{"field": "ordre.total", "op": ">", "value": "1000"},
                                              {"field": "kunde", "op": "contains", "value": "klinik"},
                                              {"field": "", "op": "=", "value": "x"}, {"field": "x", "op": "eval", "value": "1"}]}
            r = await c.post("/api/automations", json={"name": "Stor ordre", "kind": "notify", "cron": "webhook",
                                                       "config": {"message": "Stor ordre!", "when": when}}, headers=a)
            assert r.status_code == 200, r.text
            aid, item = r.json()["id"], r.json()
            assert len(item["config"]["when"]["rules"]) == 2                                   # ugyldige regler fjernet
            assert item["when_text"] == "ordre.total er større end 1000 og kunde indeholder klinik"
            path = (await c.post(f"/api/automations/{aid}/webhook", headers=a)).json()["url"]
            path = path[path.index("/api/hooks/"):]
            assert (await c.post(path, json={"ordre": {"total": "499,00"}, "kunde": "Viborg Tandklinik"})).status_code == 200
            got = next(i for i in (await c.get("/api/automations", headers=a)).json()["items"] if i["id"] == aid)
            assert got["last_output"].startswith("Betingelsen var ikke opfyldt"), got["last_output"]
            assert (await c.post(path, json={"ordre": {"total": "1.499,00 kr"}, "kunde": "Viborg Tandklinik"})).status_code == 200
            got = next(i for i in (await c.get("/api/automations", headers=a)).json()["items"] if i["id"] == aid)
            assert "Stor ordre!" in got["last_output"], got["last_output"]
    run(scenario())
