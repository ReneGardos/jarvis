"""Kontaktformular mod Postgres: ejeren opretter, en besøgende afleverer uden login, kun ejeren kan læse."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.core.ratelimit import DEFAULT_WINDOW  # noqa: E402
from test_tenant_api import client, login, run, users  # noqa: E402,F401,F811

H = {"content-type": "application/x-www-form-urlencoded", "origin": "https://mitfirma.dk"}


def test_besked_fra_hjemmeside(users):
    _, a, _b = users

    async def scenario():
        async with client() as c:
            own = await login(c, "ejer@jarvis.test", "Ejer-adgangskode-123")
            c.cookies.clear()             # login sætter en cookie; herfra tæller kun det, der står i kaldet
            assert (await c.post("/api/siteforms", json={"name": "Success Cleaning"})).status_code == 401
            assert (await c.get("/api/siteforms")).status_code == 401
            assert (await c.post("/api/siteforms", json={"name": "Success Cleaning"}, headers=a)).status_code == 403
            f = (await c.post("/api/siteforms", json={"name": "Success Cleaning"}, headers=own)).json()
            path = f["url"][f["url"].index("/api/form/"):]
            r = await c.post(path, content="navn=Anna&besked=Kan+I+komme+mandag%3F", headers=H)
            assert r.status_code == 200 and r.json()["ok"] and r.headers["access-control-allow-origin"] == "*", r.text
            assert "Anna" not in r.text
            html = await c.post(path, content="navn=Bo&besked=Hej", headers={**H, "accept": "text/html"})
            assert html.status_code == 200 and "Tak for din besked" in html.text and html.headers["content-type"].startswith("text/html")
            assert (await c.post(path, content="navn=Robot&_hjemmeside=spam", headers=H)).status_code == 200
            assert (await c.post("/api/form/" + "a" * 20, content="navn=x", headers=H)).status_code == 404
            assert (await c.get(path)).status_code == 405
            assert (await c.get("/api/siteforms", headers=a)).status_code == 403
            got = (await c.get("/api/siteforms", headers=own)).json()["forms"][0]
            assert [m["fields"]["navn"] for m in got["messages"]] == ["Bo", "Anna"] and got["unread"] == 2
            notes = (await c.get("/api/notifications", headers=own)).json()
            assert "Success Cleaning" in str(notes) and "Kan I komme mandag?" in str(notes)
            DEFAULT_WINDOW.hits.clear()
            assert (await c.post(path, content="a=" + "x" * 30_000, headers=H)).status_code == 413
            assert (await c.post(f"/api/siteforms/{f['id']}/read", headers=own)).json()["ok"]
            mid = got["messages"][0]["id"]
            assert (await c.delete(f"/api/siteforms/{f['id']}/messages/{mid}", headers=own)).status_code == 200
            got = (await c.get("/api/siteforms", headers=own)).json()["forms"][0]
            assert len(got["messages"]) == 1 and got["unread"] == 0
            DEFAULT_WINDOW.hits.clear()
            codes = [(await c.post(path, content="navn=x", headers=H)).status_code for _ in range(7)]
            assert codes.count(200) == 5 and codes[-1] == 429
            DEFAULT_WINDOW.hits.clear()
            assert (await c.delete(f"/api/siteforms/{f['id']}", headers=own)).status_code == 200
            assert (await c.post(path, content="navn=x", headers=H)).status_code == 404
    run(scenario())
