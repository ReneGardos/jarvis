"""HTTP-test af /api/legal mod Postgres (kører i CI). Kilderne er erstattet med faste svar."""
from app.services import legal as L
from test_tenant_api import client, run, users  # noqa: F401


def test_legal_endpoints(users, monkeypatch):  # noqa: F811
    _, a, _ = users

    async def fake_lookup(q, key=None, laws=None):
        if "nede" in q:
            raise RuntimeError("timeout")
        return {"q": q, "omraade": "Leje", "laws": [{"navn": "Lejeloven", "url": "https://www.retsinformation.dk/eli/lta/2024/927",
                "paragraffer": [{"nr": "§ 34", "text": "depositum"}]}], "sources": [], "problemer": [], "valgt": laws}

    monkeypatch.setattr(L, "lookup", fake_lookup)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/legal/lookup", params={"q": "depositum"})).status_code == 401
            r = await c.get("/api/legal/lookup", params={"q": "depositum ved fraflytning", "love": "lejeloven"}, headers=a)
            assert r.status_code == 200 and r.json()["laws"][0]["paragraffer"][0]["nr"] == "§ 34" and r.json()["valgt"] == ["lejeloven"]
            assert (await c.get("/api/legal/lookup", params={"q": "x"}, headers=a)).status_code == 400
            assert (await c.get("/api/legal/lookup", params={"q": "kilden er nede"}, headers=a)).status_code == 502
            r = await c.get("/api/legal/laws", headers=a)
            assert r.status_code == 200 and any(x["key"] == "lejeloven" for x in r.json())
    run(scenario())
