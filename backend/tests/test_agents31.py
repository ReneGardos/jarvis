"""3.1: tilstande, navngivne agenter, styring undervejs, websideovervågning og GitHub-spejder."""
import asyncio
import os
from datetime import datetime, timezone

import pytest

from app.llm.base import ModelSpec
from app.llm.router import choose, normalize_mode
from app.orchestration.service import STEER_PREFIX, steerable, with_instructions
from app.services import scout, watch


# ------------------------------------------------------------------ tilstande (rene)
def _models():
    return [ModelSpec("ollama", "small", "local_small"), ModelSpec("ollama", "large", "local_large"),
            ModelSpec("openai_compatible", "oss-20b", "cloud", cost_in=1, cost_out=3, api_key="k"),
            ModelSpec("openai_compatible", "oss-120b", "cloud", cost_in=2, cost_out=8, api_key="k"),
            ModelSpec("anthropic", "sonnet", "cloud", cost_in=20, cost_out=100, api_key="k")]


ALL = {"ollama:small", "ollama:large", "openai_compatible:oss-20b", "openai_compatible:oss-120b", "anthropic:sonnet"}
CLOUD_ONLY = {"openai_compatible:oss-20b", "openai_compatible:oss-120b"}


def test_cheap_mode_prefers_local_then_cheapest_cloud():
    d = choose(_models(), "Analysér vores strategi for næste år grundigt", available=ALL, cloud_spent=0,
               cloud_budget=100, mode="cheap")
    assert d.spec.model == "small" and "billigst" in d.reason
    d = choose(_models(), "Hej", available=CLOUD_ONLY, cloud_spent=0, cloud_budget=100, mode="cheap")
    assert d.spec.model == "oss-20b"


def test_best_mode_picks_strongest_cloud_within_budget():
    d = choose(_models(), "Hej", available=ALL, cloud_spent=0, cloud_budget=100, mode="best")
    assert d.spec.model == "sonnet" and "mest kapabel" in d.reason
    d = choose(_models(), "Hej", available=CLOUD_ONLY, cloud_spent=0, cloud_budget=100, mode="best")
    assert d.spec.model == "oss-120b"
    # budget brugt → aldrig cloud, men stadig et svar
    d = choose(_models(), "Hej", available=ALL, cloud_spent=100, cloud_budget=100, mode="best")
    assert d.spec.model == "large"


def test_balanced_is_default_and_internal_calls_untouched():
    assert normalize_mode("x") == "balanced" and normalize_mode(None) == "balanced"
    d = choose(_models(), "Hej", available=ALL, cloud_spent=0, cloud_budget=100, mode="best",
               preferred_tier="local_small")
    assert d.spec.model == "small"     # intern klassifikation bruger altid den lille model


# ------------------------------------------------------------------ styring og instruktioner (rene)
def test_steerable_injects_new_guidance_once_and_keeps_it():
    queue = [["Skriv på engelsk"], [], []]
    seen = []

    async def llm(messages, tier, json_mode):
        seen.append([m["content"] for m in messages])
        return "ok"

    async def pending():
        return queue.pop(0)

    async def go():
        call = steerable(llm, pending)
        msgs = [{"role": "user", "content": "Opgave"}]
        await call(msgs, None, False)
        await call(msgs, None, False)
        await call(msgs, None, True)     # json-kald (fx klassifikation) får ingen instrukser
    asyncio.run(go())
    assert any(STEER_PREFIX in c for c in seen[0])
    assert sum(STEER_PREFIX in c for c in seen[1]) == 1        # stadig med – men ikke dobbelt
    assert len(queue) == 1


def test_with_instructions():
    assert with_instructions("Lav tilbud") == "Lav tilbud"
    out = with_instructions("Lav tilbud", "Tilbudsskriver", "Altid ex. moms. Kort og præcist.")
    assert "Tilbudsskriver" in out and "ex. moms" in out and out.endswith("Opgave: Lav tilbud")


# ------------------------------------------------------------------ overvågning (rene)
def test_watch_first_visit_only_saves_baseline():
    cfg, msg = watch.check({"url": "https://x.dk"}, "Pris: 100 kr\nLager: 3")
    assert msg is None and cfg["last_hash"]


def test_watch_ignores_clock_noise_but_reports_real_changes():
    cfg, _ = watch.check({"url": "https://x.dk"}, "Opdateret 10:42\nPris: 100 kr")
    cfg, msg = watch.check(cfg, "Opdateret 11:03\nPris: 100 kr")
    assert msg is None
    cfg, msg = watch.check(cfg, "Opdateret 11:05\nPris: 89 kr")
    assert msg and "+ Pris: 89 kr" in msg and "- Pris: 100 kr" in msg


def test_watch_focus_on_keyword():
    page = "\n".join([f"linje {i}" for i in range(30)] + ["Udbud: tagrenovering", "Frist 1/2"])
    cfg, _ = watch.check({"url": "u", "contains": "udbud"}, page)
    cfg, msg = watch.check(cfg, page.replace("linje 5\n", "linje 5 ændret\n"))    # langt fra søgeordet
    assert msg is None
    _, msg = watch.check(cfg, page.replace("tagrenovering", "facaderenovering"))
    assert msg and "facaderenovering" in msg


# ------------------------------------------------------------------ GitHub-spejder (rene)
NOW = datetime(2026, 12, 4, tzinfo=timezone.utc)


def _repo(name, stars, pushed="2026-11-20T00:00:00Z", **kw):
    return {"full_name": name, "html_url": f"https://github.com/{name}", "stargazers_count": stars,
            "pushed_at": pushed, "description": kw.pop("description", ""), "topics": kw.pop("topics", []), **kw}


def test_scout_ranks_relevant_active_projects_first():
    items = scout.rank([
        _repo("a/mcp-tools", 3000, topics=["mcp"]),
        _repo("b/old-thing", 50000, pushed="2023-01-01T00:00:00Z"),
        _repo("c/tiny", 20, topics=["agents"]),
        _repo("d/archived", 9000, archived=True),
        _repo("e/fork", 9000, fork=True),
        _repo("a/mcp-tools", 3000, topics=["mcp"]),
    ], now=NOW)
    names = [i["name"] for i in items]
    assert names[0] == "a/mcp-tools" and "c/tiny" not in names and "d/archived" not in names
    assert "e/fork" not in names and names.count("a/mcp-tools") == 1
    assert items[0]["area"].startswith("Flere værktøjer")


def test_scout_skips_seen_and_digest_is_readable():
    items = scout.rank([_repo("x/voice", 800, description="Whisper speech")], seen={"x/voice"}, now=NOW)
    assert items == []
    items = scout.rank([_repo("x/voice", 800, description="Whisper speech")], now=NOW)
    text = scout.digest(items)
    assert "x/voice" in text and "tale" in text.lower()
    assert scout.digest([]).startswith("Ingen")
    assert "pushed:>" in scout.query_for("mcp", now=NOW)


# ------------------------------------------------------------------ over HTTP mod rigtig Postgres
needs_pg = pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="Kræver TEST_DATABASE_URL (Postgres)")

if os.environ.get("TEST_DATABASE_URL"):
    from test_jobs_api import fake  # noqa: F401  (fixture genbruges)
    from test_tenant_api import client, run, users  # noqa: F401


@needs_pg
def test_custom_agent_mode_and_isolation(users, fake):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            r = await c.post("/api/custom-agents", json={"name": "Tilbudsskriver", "base_agent": "planning",
                                                         "instructions": "Skriv altid priser ex. moms.",
                                                         "mode": "cheap"}, headers=a)
            assert r.status_code == 200, r.text
            ca = r.json()
            assert (await c.post("/api/custom-agents", json={"name": "Tilbudsskriver", "base_agent": "planning"},
                                 headers=a)).status_code == 409
            assert (await c.post("/api/custom-agents", json={"name": "X", "base_agent": "findes-ikke"},
                                 headers=a)).status_code == 400
            assert (await c.get("/api/custom-agents", headers=b)).json() == []
            fake.work = lambda m: "Tilbud: 10.000 kr ex. moms" if "ex. moms" in m[-1]["content"] else "forkert"
            j = (await c.post("/api/jobs", json={"goal": "Tilbud på tag", "custom_agent_id": ca["id"], "qa": False},
                              headers=a)).json()
            assert j["status"] == "succeeded" and j["result"].startswith("Tilbud") and j["custom_agent_id"] == ca["id"]
            assert (await c.post("/api/jobs", json={"goal": "x", "custom_agent_id": ca["id"]},
                                 headers=b)).status_code == 404
            assert (await c.get("/api/mode", headers=a)).json()["mode"] == "balanced"
            assert (await c.put("/api/mode", json={"mode": "best"}, headers=a)).json()["mode"] == "best"
            assert (await c.get("/api/mode", headers=a)).json()["mode"] == "best"
            assert (await c.get("/api/mode", headers=b)).json()["mode"] == "balanced"
            assert (await c.put("/api/mode", json={"mode": "turbo"}, headers=a)).status_code == 400
    run(scenario())


@needs_pg
def test_steering_reaches_the_agent_mid_run(users, fake):  # noqa: F811
    from sqlalchemy import func, select

    from app.db.models import Job
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    _, a, _ = users
    calls = []

    async def work(m):
        calls.append(m[-1]["content"])
        if len(calls) == 1:
            # Mens agenten arbejder, sender brugeren en ny instruks (som POST /steer gør)
            async with system_session(SessionLocal) as s:
                jid = await s.scalar(select(func.max(Job.id)))
                job = await s.get(Job, jid)
                job.guidance = [{"at": "nu", "text": "Kun tre punkter"}]
                await s.commit()
            return '{"tool": "current_time", "args": {}}'
        return "Tre punkter" if any(STEER_PREFIX in x["content"] for x in m) else "Mange punkter"
    fake.work = work

    async def scenario():
        async with client() as c:
            j = (await c.post("/api/jobs", json={"goal": "Lav en plan", "agent": "planning", "qa": False},
                              headers=a)).json()
            assert j["status"] == "succeeded" and j["result"] == "Tre punkter", j
            assert any(s.get("kind") == "steer" for s in j["steps"])
            # afsluttede opgaver kan ikke styres
            assert (await c.post(f"/api/jobs/{j['id']}/steer", json={"text": "mere"}, headers=a)).status_code == 409
            q = (await c.post("/api/jobs", json={"goal": "Senere", "agent": "planning", "run": False},
                              headers=a)).json()
            r = await c.post(f"/api/jobs/{q['id']}/steer", json={"text": "Husk budget"}, headers=a)
            assert r.status_code == 200 and r.json()["pending_guidance"] == 1
    run(scenario())


@needs_pg
def test_routine_runs_agent_job_and_web_watch_validates(users, fake):  # noqa: F811
    _, a, _ = users
    fake.work = lambda m: "Ugens plan er klar"

    async def scenario():
        async with client() as c:
            r = await c.post("/api/automations", json={"name": "Mandagsplan", "kind": "agent_job", "cron": "0 7 * * 1",
                                                       "config": {"agent": "planning", "goal": "Lav ugeplan"}},
                             headers=a)
            assert r.status_code == 200, r.text
            aid = r.json()["id"]
            assert (await c.post(f"/api/automations/{aid}/run", headers=a)).status_code == 200
            items = (await c.get("/api/automations", headers=a)).json()["items"]
            it = next(x for x in items if x["id"] == aid)
            assert it["last_status"] == "ok" and "Ugens plan" in it["last_output"]
            assert "web_watch" in (await c.get("/api/automations", headers=a)).json()["kinds"]
            # SSRF: interne adresser afvises ærligt som fejl
            r = await c.post("/api/automations", json={"name": "Intern", "kind": "web_watch", "cron": "0 * * * *",
                                                       "config": {"url": "http://127.0.0.1/admin"}}, headers=a)
            wid = r.json()["id"]
            await c.post(f"/api/automations/{wid}/run", headers=a)
            items = (await c.get("/api/automations", headers=a)).json()["items"]
            assert next(x for x in items if x["id"] == wid)["last_status"] == "error"
    run(scenario())


def test_groq_compound_parsing():
    from app.tools.web import parse_compound
    data = {"choices": [{"message": {"content": "BR18 kræver 0,30 W/m²K for ydervægge [1].",
                                     "executed_tools": [{"type": "search", "search_results": {"results": [
                                         {"title": "BR18 §250", "url": "https://bygningsreglementet.dk/x", "content": "U-værdi 0,30"},
                                         {"title": "dublet", "url": "https://bygningsreglementet.dk/x"},
                                         {"title": "ond", "url": "javascript:alert(1)"}]}}]}}]}
    out = parse_compound(data)
    assert out["answer"].startswith("BR18") and [s["url"] for s in out["sources"]] == ["https://bygningsreglementet.dk/x"]
    links = parse_compound({"choices": [{"message": {"content": "Se [DR](https://dr.dk/nyheder) og https://tv2.dk."}}]})
    assert [s["url"] for s in links["sources"]] == ["https://dr.dk/nyheder", "https://tv2.dk"]
    assert parse_compound({}) == {"answer": "", "sources": []}
