"""HTTP-test (Postgres i CI): Intelligence Engine-endpoints mod den rigtige app – med falsk net til datakilderne."""
import json
import os

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("sqlalchemy")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401
from test_intel import FakeClient, routes  # noqa: E402

from app.api.routes import intel as route  # noqa: E402
from app.intel import research as R  # noqa: E402

_orig = R.run


def _offline(monkeypatch):
    async def fake_run(query, **kw):
        kw["client"] = FakeClient(routes())
        kw["disabled"] = set(kw.get("disabled") or ()) | {"web"}
        return await _orig(query, **kw)

    async def no_llm(db):
        return None
    monkeypatch.setattr(R, "run", fake_run)
    monkeypatch.setattr(route, "_llm", no_llm)


def test_intel_flow(users, monkeypatch):  # noqa: F811
    _, a, b = users
    _offline(monkeypatch)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/intel/providers")).status_code == 401
            p = (await c.get("/api/intel/providers", headers=a)).json()
            st = {x["id"]: x["state"] for x in p["providers"]}
            assert st["bing"] == "unavailable" and st["core"] == "needs_key" and st["openalex"] == "ready"
            assert set(p["depths"]) == {"quick", "standard", "deep", "advanced"}

            s = (await c.put("/api/intel/settings", json={"blocked_domains": ["bad.example", "ikke et domæne"], "retention_days": 30,
                                                          "feeds": ["http://usikker.dk/rss", "https://ok.dk/rss"]}, headers=a)).json()
            assert s["blocked_domains"] == ["bad.example"] and s["feeds"] == ["https://ok.dk/rss"] and s["retention_days"] == 30

            r = await c.post("/api/intel/research", json={"query": "CVE-2024-3094 xz backdoor", "depth": "quick"}, headers=a)
            assert r.status_code == 200, r.text
            res = r.json()
            assert res["id"] and res["sources"] and res["ai"] is False
            rid = res["id"]
            full = (await c.get(f"/api/intel/reports/{rid}", headers=a)).json()
            assert full["source_list"][0]["url"] and full["expires_at"]           # opbevaringstid sat (30 dage)
            assert (await c.get(f"/api/intel/reports/{rid}", headers=b)).status_code == 404   # anden bruger ser intet
            md = await c.get(f"/api/intel/reports/{rid}/export", headers=a)
            assert md.status_code == 200 and "# Research: CVE-2024-3094" in md.text and "## Kilder" in md.text
            js = await c.get(f"/api/intel/reports/{rid}/export", params={"fmt": "json"}, headers=a)
            assert json.loads(js.text)["id"] == rid

            # samme søgning igen: kilderne genkendes som dubletter i vidensbasen
            await c.post("/api/intel/research", json={"query": "CVE-2024-3094 xz backdoor", "depth": "quick"}, headers=a)
            k = (await c.get("/api/intel/knowledge", params={"q": "xz backdoor"}, headers=a)).json()["results"]
            assert k and max(x["seen_count"] for x in k) >= 2
            assert (await c.get("/api/intel/knowledge", params={"q": "xz backdoor"}, headers=b)).json()["results"] == []
            g = (await c.get("/api/intel/graph", headers=a)).json()
            assert g["edges"] and all(e["confirmed"] for e in g["edges"])
            assert (await c.get("/api/intel/stats", headers=a)).json()["reports"] == 2

            # live fremskridt (SSE)
            async with c.stream("POST", "/api/intel/research/stream", json={"query": "agent frameworks research", "depth": "quick", "save": False},
                                headers=a) as sse:
                body = "".join([chunk async for chunk in sse.aiter_text()])
            assert "event: progress" in body and "event: result" in body and "event: end" in body

            # søgning uden rapport, med valgte kilder
            q = (await c.post("/api/intel/search", json={"query": "agents", "providers": ["github"], "depth": "quick"}, headers=a))
            assert q.status_code == 200

            assert (await c.delete("/api/intel/knowledge", headers=a)).status_code == 400
            assert (await c.delete(f"/api/intel/reports/{rid}", params={"with_sources": True}, headers=a)).json()["ok"]
            wiped = (await c.delete("/api/intel/knowledge", params={"confirm": "SLET"}, headers=a)).json()
            assert wiped["intel_reports"] == 1
    run(scenario())


def test_intel_daily_limit(users, monkeypatch):  # noqa: F811
    _, _, b = users
    _offline(monkeypatch)
    monkeypatch.setattr(route, "DAILY_LIMIT", 1)

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/intel/research", json={"query": "agents", "depth": "advanced"}, headers=b)).status_code == 429
    run(scenario())


def test_github_analyze_validation(users):  # noqa: F811
    _, a, _ = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/intel/github/analyze", params={"repo": "../etc/passwd"}, headers=a)).status_code == 400
    run(scenario())
