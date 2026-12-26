"""Feedback mod Postgres: hvem kan melde, hvem ser hvad, det åbne link og ønskelisten."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.core.ratelimit import DEFAULT_WINDOW  # noqa: E402
from test_feedback import PNG  # noqa: E402
from test_tenant_api import client, login, run, users  # noqa: E402,F401,F811


def test_feedback_hele_vejen(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            own = await login(c, "ejer@jarvis.test", "Ejer-adgangskode-123")
            c.cookies.clear()
            assert (await c.post("/api/feedback", json={"text": "Hej med dig"})).status_code == 401
            r = await c.post("/api/feedback", json={"text": "Chatten starter blankt", "kind": "fejl", "page": "chat", "page_name": "Chat", "image": PNG}, headers=a)
            assert r.status_code == 200 and "note" not in r.json(), r.text
            fid = r.json()["id"]
            # kun ens egne; andre brugere ser intet
            assert [x["id"] for x in (await c.get("/api/feedback", headers=a)).json()["items"]] == [fid]
            assert (await c.get("/api/feedback", headers=b)).json()["items"] == []
            assert (await c.get(f"/api/feedback/{fid}/image", headers=b)).status_code == 404
            assert (await c.get(f"/api/feedback/{fid}/image", headers=own)).json()["data"] == PNG
            for call in (c.patch(f"/api/feedback/{fid}", json={"status": "loest"}, headers=a), c.delete(f"/api/feedback/{fid}", headers=a), c.get("/api/feedback/link", headers=a)):
                assert (await call).status_code == 403
            got = (await c.get("/api/feedback", headers=own)).json()
            assert got["owner"] and any(x["id"] == fid and x["image"] for x in got["items"])
            assert "Chatten starter blankt" in str((await c.get("/api/notifications", headers=own)).json())
            assert (await c.patch(f"/api/feedback/{fid}", json={"status": "loest", "reply": "Rettet", "note": "min note"}, headers=own)).json()["status"] == "loest"
            mine = (await c.get("/api/feedback", headers=a)).json()["items"][0]
            assert mine["reply"] == "Rettet" and "min note" not in str(mine)
            assert "Din feedback er løst" in str((await c.get("/api/notifications", headers=a)).json())
            r = await c.post(f"/api/feedback/{fid}/build", json={"text": "Ret at chatten starter blankt"}, headers=own)
            assert r.status_code == 200 and r.json()["status"] == "igang", r.text
            assert "Ret at chatten starter blankt" in str((await c.get("/api/selfdev/auto", headers=own)).json())
            # åbent link: slukket fra start, kan kun aflevere, dør når det slukkes
            assert (await c.post("/api/fb/" + "a" * 20, json={"text": "Hej igen"})).status_code == 404
            code = (await c.post("/api/feedback/link", json={"on": True}, headers=own)).json()["code"]
            r = await c.post(f"/api/fb/{code}", json={"text": "Flot side", "kind": "ros", "name": "Nabo", "user_id": 1})
            assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "*" and set(r.json()) == {"ok", "text"}
            assert (await c.get(f"/api/fb/{code}")).status_code == 405
            new = (await c.get("/api/feedback", headers=own)).json()["items"][0]
            assert new["name"] == "Nabo" and new["outside"] is True
            await c.post("/api/feedback/link", json={"on": False}, headers=own)
            DEFAULT_WINDOW.hits.clear()
            assert (await c.post(f"/api/fb/{code}", json={"text": "Hej igen"})).status_code == 404
            for x in (fid, new["id"]):
                assert (await c.delete(f"/api/feedback/{x}", headers=own)).status_code == 200
    run(scenario())
