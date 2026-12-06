"""HTTP-test (Postgres i CI): skycomputeren er kun for ejeren og forklarer manglende E2B-nøgle."""
from test_tenant_api import client, run, users  # noqa: F401


def test_cloudpc_adgang(users):  # noqa: F811
    admin, a, _ = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/cloudpc/status")).status_code == 401
            assert (await c.get("/api/cloudpc/status", headers=a)).status_code == 403          # almindelig bruger
            s = await c.get("/api/cloudpc/status", headers=admin)
            assert s.status_code == 200 and s.json()["koerer"] is False and s.json()["noegle"] is False
            r = await c.post("/api/cloudpc/run", json={"opgave": "Find vejret i Viborg"}, headers=admin)
            assert r.status_code == 409 and "E2B" in r.json()["detail"]
            assert (await c.post("/api/cloudpc/stop", headers=admin)).json()["ok"] is True
    run(scenario())
