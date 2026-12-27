"""Testside mod Postgres: kun ejeren laver og læser, besøgende kan se siden og skrive sig op."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.core.ratelimit import DEFAULT_WINDOW  # noqa: E402
from test_tenant_api import client, login, run, users  # noqa: E402,F401,F811

D = {"overskrift": "Rene skraldespande", "tekst": "Vi vasker dem.", "fordele": ["Ingen lugt"], "pris": "99 kr", "afsender": "René", "mail": "r@firma.dk"}
H = {"content-type": "application/x-www-form-urlencoded", "user-agent": "Mozilla/5.0 (iPhone)"}


def test_testside(users):
    _, a, _b = users

    async def scenario():
        async with client() as c:
            own = await login(c, "ejer@jarvis.test", "Ejer-adgangskode-123")
            c.cookies.clear()
            assert (await c.post("/api/testsider", json=D)).status_code == 401
            assert (await c.post("/api/testsider", json=D, headers=a)).status_code == 403
            assert (await c.post("/api/testsider", json={**D, "mail": "nej"}, headers=own)).status_code == 400
            s = (await c.post("/api/testsider", json=D, headers=own)).json()
            sti = f"/t/{s['id']}"
            r = await c.get(sti, headers=H)
            assert r.status_code == 200 and "Rene skraldespande" in r.text and "default-src 'none'" in r.headers["content-security-policy"], r.text
            await c.get(sti, headers=H)
            assert (await c.get(f"/api/testsider/{s['id']}")).status_code == 401
            DEFAULT_WINDOW.hits.clear()
            assert "Tak" in (await c.post(sti, content="mail=anna%40x.dk", headers=H)).text
            await c.post(sti, content="mail=anna%40x.dk", headers=H)
            assert (await c.post(sti, content="mail=nej", headers=H)).status_code == 400
            await c.post(sti, content="mail=robot%40x.dk&_hjemmeside=1", headers=H)
            u = (await c.get(f"/api/testsider/{s['id']}", headers=own)).json()
            assert (u["besoeg"], u["tilmeldte"], u["mails"]) == (1, 1, ["anna@x.dk"])
            assert "anna@x.dk" not in (await c.get(sti, headers=H)).text
            assert "anna@x.dk" not in str((await c.get("/api/notifications", headers=own)).json())
            assert (await c.post(f"/api/testsider/{s['id']}/slet", json={"mail": "anna@x.dk"})).status_code == 401
            assert (await c.post(f"/api/testsider/{s['id']}/slet", json={"mail": "Anna@x.dk"}, headers=own)).json()["tilmeldte"] == 0
            assert (await c.delete(f"/api/testsider/{s['id']}", headers=own)).status_code == 200
            assert (await c.get(sti, headers=H)).status_code == 404
            assert (await c.get("/t/forkert", headers=H)).status_code == 404
    run(scenario())
