"""HTTP-test af /api/ansog mod Postgres (kører i CI). Hentningen er erstattet med faste svar."""
from app.services import ansog as J
from test_tenant_api import client, run, users  # noqa: F401


def test_ansog_side(users, monkeypatch):  # noqa: F811
    _, a, _ = users

    async def fake_page(url, contact=False):
        if "nede" in url:
            raise RuntimeError("timeout")
        return {"url": url, "title": "Lager", "text": "Send til job@coop.dk", "emails": ["job@coop.dk"]}

    monkeypatch.setattr(J, "page", fake_page)

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/ansog/side", json={"url": "https://coop.dk/job/1"})).status_code == 401
            r = await c.post("/api/ansog/side", json={"url": "https://coop.dk/job/1"}, headers=a)
            assert r.status_code == 200 and r.json()["emails"] == ["job@coop.dk"]
            assert (await c.post("/api/ansog/side", json={"url": "http://coop.dk/job/1"}, headers=a)).status_code == 400
            assert (await c.post("/api/ansog/side", json={"url": "https://nede.dk/job"}, headers=a)).status_code == 502
    run(scenario())
