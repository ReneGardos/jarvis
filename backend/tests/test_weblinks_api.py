"""Hjemmesider på et link mod Postgres: kun ejeren kan lave dem, alle kan se dem, og de er altid i en lukket boks."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.core.ratelimit import DEFAULT_WINDOW  # noqa: E402
from test_tenant_api import client, login, run, users  # noqa: E402,F401,F811

SITE = {"name": "Lys & Voks", "files": {"index.html": "<!doctype html><head><title>Hej æøå</title></head>", "app.js": "export const a = 1", "om/os.html": "<p>os", "img/a.webp": "data:image/webp;base64,UklGRg=="}}


def test_link_fra_ende_til_anden(users):
    _, a, _b = users

    async def scenario():
        async with client() as c:
            own = await login(c, "ejer@jarvis.test", "Ejer-adgangskode-123")
            c.cookies.clear()
            assert (await c.post("/api/weblinks", json=SITE)).status_code == 401
            assert (await c.post("/api/weblinks", json=SITE, headers=a)).status_code == 403
            r = await c.post("/api/weblinks", json=SITE, headers=own)
            assert r.status_code == 200, r.text
            one = r.json()
            assert one["slug"].startswith("lys-voks") and one["url"].endswith(f"/s/{one['slug']}/")
            two = (await c.post("/api/weblinks", json=SITE, headers=own)).json()
            assert two["slug"] != one["slug"]
            base = f"/s/{one['slug']}"
            page = await c.get(base + "/")
            assert page.status_code == 200 and "Hej æøå" in page.text and page.headers["content-type"].startswith("text/html")
            for path in ["/", "/app.js", "/om/os", "/img/a.webp", "/findes-ikke"]:
                h = (await c.get(base + path)).headers
                assert h["content-security-policy"].startswith("sandbox ") and "same-origin" not in h["content-security-policy"], path
                assert h["access-control-allow-origin"] == "*" and "set-cookie" not in h and h["x-robots-tag"] == "noindex"
            assert (await c.get(base + "/img/a.webp")).content == b"RIFF"
            assert (await c.get(base + "/om/os")).status_code == 200 and (await c.get(base + "/mangler.js")).status_code == 404
            assert (await c.get(base)).headers["location"] == base + "/"
            assert (await c.get("/s/weblink:x/")).status_code == 404
            new = {**SITE, "files": {"index.html": "<p>ny udgave"}}
            assert (await c.put(f"/api/weblinks/{one['slug']}", json=new, headers=a)).status_code == 403
            assert (await c.put(f"/api/weblinks/{one['slug']}", json=new, headers=own)).status_code == 200
            assert "ny udgave" in (await c.get(base + "/")).text and (await c.get(base + "/app.js")).status_code == 404
            assert (await c.post("/api/weblinks", json={"name": "x", "files": {"a.js": ""}}, headers=own)).status_code == 400
            assert {x["slug"] for x in (await c.get("/api/weblinks", headers=own)).json()["links"]} >= {one["slug"], two["slug"]}
            for s in (one["slug"], two["slug"]):
                assert (await c.delete(f"/api/weblinks/{s}", headers=own)).status_code == 200
            assert (await c.get(base + "/")).status_code == 404 and (await c.delete(f"/api/weblinks/{one['slug']}", headers=own)).status_code == 404
            DEFAULT_WINDOW.hits.clear()
    run(scenario())
