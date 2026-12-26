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


def test_comps_endpoint(users, monkeypatch):  # noqa: F811
    from app.services import salgsdata as SD
    _, a, _ = users

    async def needs_setup(db, adresse, radius=250, aar=3):
        raise SD.SetupNeeded(SD.SETUP_TEXT)

    monkeypatch.setattr(SD, "comps", needs_setup)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/property/comps", params={"adresse": "Hjallesevej 100, Odense"})).status_code == 401
            r = await c.get("/api/property/comps", params={"adresse": "Hjallesevej 100, Odense"}, headers=a)
            assert r.status_code == 409 and "Datafordeler" in r.json()["detail"]
            s = await c.get("/api/property/comps/status", headers=a)
            assert s.status_code == 200 and s.json()["klar"] is False
    run(scenario())


def test_area_scan_endpoint(users, monkeypatch):  # noqa: F811
    from app.services import boligkort as BK
    _, a, _ = users

    async def fake(area, boliger, kategori, maal, max_pris, lokalplaner=True):
        BK.clean_area(area)
        return {"boliger": [{"adresse": "Vej 1", "vurdering": {"score": 77}}], "kommune": "Viborg"}

    monkeypatch.setattr(BK, "scan", fake)

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/property/area-scan", json={"omraade": {"omraade": "Viborg"}})).status_code == 401
            r = await c.post("/api/property/area-scan", json={"omraade": {"omraade": "8800 Viborg"}, "boliger": [{"adresse": "Vej 1"}]}, headers=a)
            assert r.status_code == 200 and r.json()["boliger"][0]["vurdering"]["score"] == 77
            bad = await c.post("/api/property/area-scan", json={"omraade": {"type": "polygon", "punkter": [[56, 9]]}}, headers=a)
            assert bad.status_code == 400
    run(scenario())
