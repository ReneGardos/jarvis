"""HTTP-test mod Postgres (kører i CI)."""
from app.services import n8n
from test_tenant_api import client, run, users  # noqa: F401


def test_n8n_workflows_are_private_masked_and_run(users, monkeypatch):  # noqa: F811
    _, a, b = users
    calls = []

    async def fake_run(item, data=None):
        calls.append((item["url"], data))
        return {"ok": True, "status": 200, "svar": {"modtaget": True}}
    monkeypatch.setattr(n8n, "run", fake_run)

    async def scenario():
        async with client() as c:
            secret_url = "https://n8n.example.dk/webhook/9d8c7b6a-hemmelig-sti"
            r = await c.put("/api/n8n/workflows", json={"workflows": [{"name": "Ny kunde", "url": secret_url}]}, headers=a)
            assert r.status_code == 200 and "hemmelig" not in r.text
            lst = (await c.get("/api/n8n/workflows", headers=a)).json()
            assert lst[0]["name"] == "Ny kunde" and lst[0]["url"].endswith("…")
            # gem igen med den maskerede url → den rigtige bevares
            await c.put("/api/n8n/workflows", json={"workflows": lst}, headers=a)
            assert (await c.get("/api/n8n/workflows", headers=b)).json() == []
            assert (await c.post("/api/n8n/run", json={"name": "Ny kunde"}, headers=b)).status_code == 404
            r = await c.post("/api/n8n/run", json={"name": "ny kunde", "data": {"navn": "Byg ApS"}}, headers=a)
            assert r.status_code == 200 and r.json()["svar"] == {"modtaget": True}
            assert calls == [(secret_url, {"navn": "Byg ApS"})]
            assert (await c.put("/api/n8n/workflows", json={"workflows": [{"name": "X", "url": "http://10.0.0.1/w"}]}, headers=a)).status_code == 400
    run(scenario())
