"""HTTP-test (Postgres i CI): forretningsplan- og markeds-endpoints."""
import base64
import io
import zipfile

from app.services import markets as M
from test_businessplan import PLAN
from test_tenant_api import client, run, users  # noqa: F401


def test_business_endpoints(users):  # noqa: F811
    _, a, _ = users

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/business/model", json={"antagelser": {}})).status_code == 401
            r = await c.post("/api/business/model", json={"antagelser": {"pris": 199, "nye_kunder_md": 20}}, headers=a)
            assert r.status_code == 200 and len(r.json()["resume"]["aar"]) == 3 and "pessimistisk" in r.json()["scenarier"]
            r = await c.post("/api/business/bundle", json={"plan": PLAN}, headers=a)
            assert r.status_code == 200 and r.json()["filnavn"].endswith(".zip")
            z = zipfile.ZipFile(io.BytesIO(base64.b64decode(r.json()["zip_base64"])))
            assert any(n.endswith(".xlsx") for n in z.namelist())
            assert (await c.post("/api/business/plan", json={"ide": "x"}, headers=a)).status_code == 422
    run(scenario())


def test_markets_endpoint(users, monkeypatch):  # noqa: F811
    _, a, _ = users

    async def fake(db, symbol, kind=""):
        if symbol == "zzz":
            raise ValueError("Fandt ingen kurser")
        return {"symbol": {"navn": symbol}, "vurdering": {"retning": "neutral"}}

    monkeypatch.setattr(M, "analyze", fake)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/markets/analyze", params={"symbol": "btc"})).status_code == 401
            assert (await c.get("/api/markets/analyze", params={"symbol": "btc"}, headers=a)).json()["vurdering"]["retning"] == "neutral"
            assert (await c.get("/api/markets/analyze", params={"symbol": "zzz"}, headers=a)).status_code == 404
    run(scenario())
