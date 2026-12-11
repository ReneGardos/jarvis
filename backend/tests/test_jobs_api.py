"""Trin 4 over HTTP mod rigtig Postgres: persistente jobs, QA, annullering, genoptagelse, agent-registret og isolation."""
import asyncio
import os
from datetime import datetime, timedelta, timezone

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import update  # noqa: E402

from app.db.models import Job  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session  # noqa: E402
from app.orchestration import service  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811  (fixture genbruges)


class FakeModels:
    """Falsk model pr. agent. 'qa' svarer som kvalitetskontrollant."""

    def __init__(self, work=None, qa=None):
        self.work = work or (lambda msgs: "Her er planen: mandag kl. 9 tilbud, tirsdag opfølgning.")
        self.qa = qa or (lambda msgs: '{"ok": true, "issues": [], "summary": "Dækker målet"}')
        self.calls = {"work": 0, "qa": 0}

    def factory(self, db, agent):
        async def llm(messages, tier, json_mode):
            if "Du planlægger en opgave" in messages[0]["content"]:       # plan-trinnet (tælles ikke som arbejde)
                self.plans = getattr(self, "plans", 0) + 1
                return '{"trin": ["Lav udkast", "Tjek mod målet"]}'
            if agent == "qa" and "kvalitetskontrollant" in messages[-1]["content"]:
                self.calls["qa"] += 1
                r = self.qa(messages)
            else:
                self.calls["work"] += 1
                r = self.work(messages)
            return await r if asyncio.iscoroutine(r) else r
        return llm


@pytest.fixture()
def fake(monkeypatch):
    f = FakeModels()
    monkeypatch.setattr(service, "llm_factory", f.factory)
    return f


def test_job_runs_with_qa_and_is_private(users, fake):
    admin, a, b = users

    async def scenario():
        async with client() as c:
            r = await c.post("/api/jobs", json={"goal": "Lav en ugeplan", "agent": "planning"}, headers=a)
            assert r.status_code == 200, r.text
            j = r.json()
            assert j["status"] == "succeeded" and j["attempts"] == 1 and j["review"]["ok"] is True
            assert [x["to"] for x in j["log"]] == ["running", "reviewing", "succeeded"]
            assert fake.calls == {"work": 1, "qa": 1}
            # B ser hverken jobbet i listen eller via id
            assert (await c.get("/api/jobs", headers=b)).json() == []
            assert (await c.get(f"/api/jobs/{j['id']}", headers=b)).status_code == 404
            assert (await c.post(f"/api/jobs/{j['id']}/cancel", headers=b)).status_code == 404
            assert len((await c.get("/api/jobs", headers=a)).json()) == 1
    run(scenario())


def test_tool_steps_are_persisted(users, fake):
    _, a, _ = users
    replies = iter(['{"tool": "current_time", "args": {}}', "Klokken er tjekket."])
    fake.work = lambda m: next(replies)

    async def scenario():
        async with client() as c:
            j = (await c.post("/api/jobs", json={"goal": "Hvad er klokken?", "agent": "planning", "qa": False},
                              headers=a)).json()
            assert j["steps"][0]["kind"] == "plan" and j["steps"][0]["plan"] == ["Lav udkast", "Tjek mod målet"]
            tools = [s for s in j["steps"] if s.get("kind") not in ("llm", "plan")]
            spans = [s for s in j["steps"] if s.get("kind") == "llm"]
            assert j["status"] == "succeeded" and tools[0]["tool"] == "current_time" and tools[0]["ok"]
            assert "ms" in tools[0] and len(spans) == 2 and all(isinstance(s["ms"], int) for s in spans)
            full = (await c.get(f"/api/jobs/{j['id']}", headers=a)).json()
            assert full["usage"]["calls"] == 0          # falsk model registrerer intet forbrug – ingen opdigtede tal
    run(scenario())


def test_qa_rejection_triggers_one_repair_round(users, fake):
    _, a, _ = users
    fake.work = lambda m: "v2 med deadline" if "Kvalitetskontrollen" in m[-1]["content"] else "v1"
    fake.qa = lambda m: ('{"ok": true, "issues": []}' if "v2 med deadline" in m[-1]["content"]
                         else '{"ok": false, "issues": ["Mangler deadline"]}')

    async def scenario():
        async with client() as c:
            j = (await c.post("/api/jobs", json={"goal": "Plan", "agent": "planning"}, headers=a)).json()
            assert j["status"] == "succeeded" and j["result"] == "v2 med deadline" and fake.calls["qa"] == 2
    run(scenario())


def test_model_failure_is_reported_honestly(users, fake):
    _, a, _ = users

    def boom(m):
        raise RuntimeError("Ingen model tilgængelig")
    fake.work = boom

    async def scenario():
        async with client() as c:
            j = (await c.post("/api/jobs", json={"goal": "Plan", "agent": "planning"}, headers=a)).json()
            assert j["status"] == "failed" and "Ingen model" in j["error"] and j["attempts"] == 2 and j["result"] == ""
            # Prøv igen virker når modellen er tilbage
            fake.work = lambda m: "nu virker det"
            j2 = (await c.post(f"/api/jobs/{j['id']}/retry", headers=a)).json()
            assert j2["status"] == "succeeded" and j2["attempts"] == 1
            assert (await c.post(f"/api/jobs/{j['id']}/retry", headers=a)).status_code == 409   # succes er endelig
    run(scenario())


def test_timeout_is_enforced(users, fake):
    _, a, _ = users

    async def slow(m):
        await asyncio.sleep(30)
    fake.work = slow

    async def scenario():
        async with client() as c:
            assert (await c.put("/api/agent-registry/planning", json={"timeout_s": 5, "max_attempts": 1},
                                headers=a)).status_code == 200
            j = (await c.post("/api/jobs", json={"goal": "Plan", "agent": "planning"}, headers=a)).json()
            assert j["status"] == "timed_out" and "5 s" in j["error"]
    run(scenario())


def test_cancel_running_job_from_another_request(users, fake):
    _, a, _ = users
    gate = asyncio.Event()
    started = asyncio.Event()

    async def blocking(m):
        started.set()
        await gate.wait()
        return '{"tool": "current_time", "args": {}}'
    fake.work = blocking

    async def scenario():
        gate.clear()
        async with client() as c:
            create = asyncio.create_task(c.post("/api/jobs", json={"goal": "Lang opgave", "agent": "planning"},
                                                headers=a))
            await asyncio.wait_for(started.wait(), 10)
            jid = (await c.get("/api/jobs", headers=a)).json()[0]["id"]
            r = await c.post(f"/api/jobs/{jid}/cancel", headers=a)
            assert r.status_code == 200 and r.json()["cancel_requested"] is True
            gate.set()
            j = (await create).json()
            assert j["status"] == "cancelled" and j["result"] == ""
            assert (await c.post(f"/api/jobs/{jid}/cancel", headers=a)).status_code == 409
    run(scenario())


def test_queued_job_can_be_cancelled_and_retried(users, fake):
    _, a, _ = users

    async def scenario():
        async with client() as c:
            j = (await c.post("/api/jobs", json={"goal": "Plan", "agent": "planning", "run": False}, headers=a)).json()
            assert j["status"] == "queued" and fake.calls["work"] == 0
            assert (await c.post(f"/api/jobs/{j['id']}/cancel", headers=a)).json()["status"] == "cancelled"
            assert (await c.post(f"/api/jobs/{j['id']}/retry", headers=a)).json()["status"] == "succeeded"
    run(scenario())


def test_job_interrupted_by_restart_is_resumed(users, fake):
    _, a, _ = users

    async def scenario():
        async with client() as c:
            j = (await c.post("/api/jobs", json={"goal": "Plan", "agent": "planning", "run": False}, headers=a)).json()
            # Simulér at serverinstansen døde midt i jobbet: status running, gammelt hjerteslag
            async with system_session(SessionLocal) as db:
                await db.execute(update(Job).where(Job.id == j["id"]).values(
                    status="running", attempts=1, heartbeat_at=datetime.now(timezone.utc) - timedelta(minutes=10)))
                await db.commit()
            listed = (await c.get("/api/jobs", headers=a)).json()
            assert listed[0]["status"] == "queued"
            done = (await c.post(f"/api/jobs/{j['id']}/run", headers=a)).json()
            assert done["status"] == "succeeded"
            assert any(x.get("note") == "genoptaget efter afbrydelse" for x in done["log"])
    run(scenario())


def test_agent_registry_limits_and_real_metrics(users, fake):
    _, a, b = users

    async def scenario():
        async with client() as c:
            reg = {x["key"]: x for x in (await c.get("/api/agent-registry", headers=a)).json()}
            assert reg["planning"]["metrics"] is None                      # ingen jobs → ingen tal
            assert reg["qa"]["limits"]["qa"] is False                       # QA anmelder ikke sig selv
            assert (await c.put("/api/agent-registry/planning", json={"max_steps": 99}, headers=a)).status_code == 422
            assert (await c.put("/api/agent-registry/nope", json={}, headers=a)).status_code == 404
            await c.post("/api/jobs", json={"goal": "Plan", "agent": "planning"}, headers=a)
            m = {x["key"]: x for x in (await c.get("/api/agent-registry", headers=a)).json()}["planning"]["metrics"]
            assert m["jobs"] == 1 and m["succeeded"] == 1 and m["success_rate"] == 1.0
            # B's tal er hans egne
            assert {x["key"]: x for x in (await c.get("/api/agent-registry", headers=b)).json()}["planning"]["metrics"] is None
            # Slå agenten fra → kan ikke startes; B påvirkes ikke
            await c.put("/api/agent-registry/planning", json={"enabled": False}, headers=a)
            assert (await c.post("/api/jobs", json={"goal": "x", "agent": "planning"}, headers=a)).status_code == 403
            assert (await c.post("/api/jobs", json={"goal": "x", "agent": "planning"}, headers=b)).status_code == 200
            assert (await c.post("/api/jobs", json={"goal": "x", "agent": "hacker"}, headers=a)).status_code == 400
    run(scenario())


def test_loop_is_stopped_honestly(users, fake):
    _, a, _ = users
    fake.work = lambda m: '{"tool": "current_time", "args": {}}'      # kalder samme værktøj i det uendelige

    async def scenario():
        async with client() as c:
            j = (await c.post("/api/jobs", json={"goal": "x", "agent": "planning", "qa": False}, headers=a)).json()
            assert j["status"] == "failed" and "gentog current_time" in j["error"] and j["attempts"] == 1
    run(scenario())


def test_live_overblik_er_privat_og_sparer_data_naar_intet_er_aendret(users, fake):
    _, a, b = users

    async def scenario():
        async with client() as c:
            done = (await c.post("/api/jobs", json={"goal": "Lav en ugeplan", "agent": "planning"}, headers=a)).json()
            q = (await c.post("/api/jobs", json={"goal": "Senere", "agent": "planning", "run": False}, headers=a)).json()
            r = await c.get("/api/jobs/live", headers=a)
            assert r.status_code == 200, r.text
            s = r.json()
            assert [x["id"] for x in s["active"]] == [q["id"]] and s["active"][0]["status"] == "queued"
            assert [x["id"] for x in s["recent"]] == [done["id"]] and s["recent"][0]["status"] == "succeeded"
            assert s["queued"] == 1 and s["working"] == 0 and s["counts"]["succeeded"] == 1
            assert s["day"]["hours"] == 24 and s["day"]["calls"] == 0 and s["day"]["models"] == []     # falsk model → intet forbrug bogført
            assert s["active"][0]["calls"] == 0 and s["active"][0]["tokens"] == 0
            # samme version → næsten tomt svar; ny tilstand → nyt billede
            assert (await c.get(f"/api/jobs/live?v={s['version']}", headers=a)).json() == {"unchanged": True, "version": s["version"]}
            await c.post(f"/api/jobs/{q['id']}/cancel", headers=a)
            s2 = (await c.get(f"/api/jobs/live?v={s['version']}", headers=a)).json()
            assert "unchanged" not in s2 and s2["active"] == [] and s2["version"] != s["version"]
            # B ser intet af A's arbejde
            sb = (await c.get("/api/jobs/live", headers=b)).json()
            assert sb["active"] == [] and sb["recent"] == [] and sb["queued"] == 0
            assert (await c.get("/api/jobs/live")).status_code == 401
    run(scenario())
