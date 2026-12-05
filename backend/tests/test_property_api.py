"""HTTP-test mod Postgres (kører i CI)."""
from app.services import property as P


# ---------------- Endpoints (kræver login; datakilderne er erstattet med faste svar) ----------------
from test_tenant_api import client, run, users  # noqa: E402,F401


def test_bolig_endpoints(users, monkeypatch):  # noqa: F811
    _, a, _ = users

    async def fake_market(omraade, kategori="hus"):
        if omraade == "x":
            raise ValueError("Kender ikke området 'x'")
        return {"omraade": "Odense", "ok": True, "m2_pris": 21029}

    async def fake_lookup(adresse, grund=None, areal=None, kategori="hus"):
        return {"adresse": {"adresse": adresse}, "byggeret": P.build_right({}, grund, areal)}

    async def broken(*a, **k):
        raise RuntimeError("timeout")

    monkeypatch.setattr(P, "market", fake_market)
    monkeypatch.setattr(P, "lookup", fake_lookup)
    monkeypatch.setattr(P, "screen", broken)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/property/market", params={"omraade": "Odense"})).status_code == 401
            r = await c.get("/api/property/market", params={"omraade": "Odense"}, headers=a)
            assert r.status_code == 200 and r.json()["m2_pris"] == 21029
            assert (await c.get("/api/property/market", params={"omraade": "x"}, headers=a)).status_code == 400
            r = await c.get("/api/property/lookup", params={"adresse": "Hjallesevej 100, Odense", "grund": 800, "areal": 140}, headers=a)
            assert r.status_code == 200 and r.json()["byggeret"]["rest_m2"] == 100
            assert (await c.get("/api/property/screen", headers=a)).status_code == 502
    run(scenario())
