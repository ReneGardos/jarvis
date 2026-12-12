"""Benchmark-suiten: kontroller (rene) og en hel kørsel over HTTP med falske modeller (Postgres, CI)."""
import os

import pytest

from app.bench import suite as B


def test_checks_are_strict_and_honest():
    t = B.BY_ID
    assert t["reason-speed"].check("Farten er 120 km/t.", [])[0]
    assert not t["reason-speed"].check("Farten er 100 km/t.", [])[0]
    assert t["reason-trap"].check("Bolden koster 5 kr.", [])[0] and not t["reason-trap"].check("10 kr.", [])[0]
    assert t["code-read"].check("285", [])[0]
    assert t["tool-time"].check("Klokken er 18.40", [{"tool": "current_time", "ok": True}])[0]
    ok, note = t["tool-time"].check("Klokken er vist 18.40", [])
    assert not ok and "current_time" in note                     # et gæt uden værktøj tæller ikke
    assert t["research-fact"].check("Canberra (https://da.wikipedia.org/wiki/Canberra)", [])[0]
    ok, note = t["research-fact"].check("Canberra", [])
    assert not ok and "URL" in note                              # uden kilde: ikke bestået
    assert B.evaluate(t["code-read"], "failed", "285", []) == (False, "opgaven endte som failed")
    assert B.MEMORY_CODE in t["memory-recall"].goal or t["memory-recall"].needs == "memory"
    quick = B.select_tasks()
    assert quick and all(x.quick for x in quick) and len(B.select_tasks(full=True)) == len(B.TASKS)
    assert [x.id for x in B.select_tasks(["code-read", "findes-ikke"])] == ["code-read"]


def test_summary_numbers():
    rows = [{"category": "kode", "ok": True, "status": "succeeded", "seconds": 4, "attempts": 1, "tokens": 100, "calls": 1, "cost_dkk": 0},
            {"category": "kode", "ok": False, "status": "succeeded", "seconds": 6, "attempts": 2, "tokens": 50, "calls": 2, "cost_dkk": 0},
            {"category": "research", "ok": False, "status": "failed", "seconds": 10, "attempts": 2, "tokens": 0, "calls": 1, "cost_dkk": 0.01}]
    s = B.summarize(rows)
    assert s["tasks"] == 3 and s["passed"] == 1 and s["success_rate"] == 0.333
    assert s["error_rate"] == 0.333 and s["recovery_rate"] == 0.5 and s["avg_seconds"] == 6.7
    assert s["tokens"] == 150 and s["model_calls"] == 4 and s["cost_dkk"] == 0.01
    assert s["by_category"] == {"kode": "1/2", "research": "0/1"}
    assert B.summarize([]) == {"tasks": 0}


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="Kræver Postgres")
def test_bench_run_over_http(monkeypatch):
    pytest.importorskip("fastapi")
    from app.orchestration import service
    from test_jobs_api import FakeModels
    from test_tenant_api import client, make_users, run, _reset, DEFAULT_WINDOW

    answers = {"tog": "Farten er 120 km/t.", "sum(": "285", "benchmark-kode": f"Din kode er {B.MEMORY_CODE}."}

    def work(msgs):
        last = msgs[-1]["content"]
        return next((v for k, v in answers.items() if k in last), "Ved det ikke")
    monkeypatch.setattr(service, "llm_factory", FakeModels(work=work).factory)
    DEFAULT_WINDOW.hits.clear()
    run(_reset())
    admin, a, _ = run(make_users())

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/bench/run", json={}, headers=a)).status_code == 403     # kun ejeren
            r = await c.post("/api/bench/run", json={"tasks": ["reason-speed", "code-read", "memory-recall", "reason-trap"],
                                                      "label": "test"}, headers=admin)
            assert r.status_code == 200, r.text
            res = {x["id"]: x for x in r.json()["results"]}
            assert res["reason-speed"]["ok"] and res["code-read"]["ok"] and res["memory-recall"]["ok"], res
            assert not res["reason-trap"]["ok"]                                  # forkert svar tæller som ikke bestået
            s = r.json()["summary"]
            assert s["tasks"] == 4 and s["passed"] == 3 and s["cost_dkk"] == 0
            # Testopgaver og testminde er ryddet op; kørslen er gemt
            assert (await c.get("/api/jobs", headers=admin)).json() == []
            assert "ZEBRA" not in str((await c.get("/api/memory", headers=admin)).json())
            hist = (await c.get("/api/bench", headers=admin)).json()
            assert hist["runs"][0]["label"] == "test" and len(hist["tasks"]) == len(B.TASKS)
    run(scenario())
