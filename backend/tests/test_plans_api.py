"""Planer på serveren mod rigtig Postgres: planlægning, trin som egne opgaver, afhængigheder, samlet svar,
ingen dobbelte trin ved samtidige skub, stop af hele planen, fejlede trin, hjerteslaget og isolation."""
import asyncio
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import select  # noqa: E402

from app.db.models import Job, User  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session  # noqa: E402
from app.orchestration import plans, service  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811

PLAN = ('{"goal":"Priser og tilbud","steps":[{"id":"s1","agent":"research","task":"Find konkurrenternes priser"},'
        '{"id":"s2","agent":"research","task":"Find åbningstider"},'
        '{"id":"s3","agent":"business","task":"Lav et tilbud ud fra priserne","depends":["s1"]}]}')


class Fake:
    def __init__(self, plan=PLAN, fail=(), replan='{"goal":"","steps":[]}'):
        self.plan, self.fail, self.goals, self.planned = plan, set(fail), [], 0
        self.replan, self.replanned = replan, 0
        self.challenged, self.final_inputs = 0, []

    def factory(self, db, agent):
        async def llm(messages, tier, json_mode):
            sys_ = messages[0]["content"]
            if sys_.startswith("Du er JARVIS-manageren på serveren") and "GENPLANLÆGNING" in sys_:
                self.replanned += 1
                return self.replan
            if sys_.startswith("Du er JARVIS-manageren på serveren"):
                self.planned += 1
                return self.plan
            if sys_.startswith("Du er Jarvis. Skriv det endelige svar"):
                self.final_inputs.append(messages[-1]["content"])
                return "Samlet svar: konkurrenterne tager 350–425 kr., og tilbuddet er lavet."
            if sys_.startswith("Du er en kritisk kollega"):
                self.challenged += 1
                return '{"issues": ["Tilbuddet nævner ikke, om prisen er med moms"]}'
            if "Du planlægger en opgave" in sys_:
                return '{"trin": ["Gør det"]}'
            if agent == "qa" and "kvalitetskontrollant" in messages[-1]["content"]:
                return '{"ok": true, "issues": [], "summary": "ok"}'
            goal = messages[-1]["content"]
            self.goals.append((agent, goal))
            if agent in self.fail:
                raise RuntimeError("Alle AI-modeller er travle lige nu")
            return {"research": "Konkurrenterne tager 350–425 kr.", "business": "Tilbud: 395 kr. pr. besøg."}.get(agent, "Færdig.")
        return llm


@pytest.fixture()
def fake(monkeypatch):
    f = Fake()
    monkeypatch.setattr(service, "llm_factory", f.factory)
    return f


async def uid(email):
    async with system_session(SessionLocal) as s:
        return await s.scalar(select(User.id).where(User.email == email))


async def children(parent_id):
    async with system_session(SessionLocal) as s:
        rows = (await s.scalars(select(Job).order_by(Job.id))).all()
        return [j for j in rows if any(isinstance(x, dict) and x.get("from_job") == parent_id for x in (j.log or []))]


def test_plan_koerer_til_ende_med_afhaengigheder_og_samlet_svar(users, fake):
    _, a, b = users

    async def scenario():
        async with client() as c:
            p = (await c.post("/api/plans", json={"goal": "Undersøg konkurrenternes priser og lav derefter et tilbud"}, headers=a)).json()
            assert p["status"] == "queued" and p["agent"] == "plan"
            assert (await c.post(f"/api/jobs/{p['id']}/advance", headers=b)).status_code == 404     # B kan ikke skubbe A's plan
            ran = []
            for _ in range(10):
                r = await c.post(f"/api/jobs/{p['id']}/advance", headers=a)
                assert r.status_code == 200, r.text
                d = r.json()
                ran.append(d["ran"])
                if d["job"]["terminal"]:
                    break
            j = d["job"]
            assert j["status"] == "succeeded" and j["result"].startswith("Samlet svar") and j["review"]["ok"] is True
            assert [s["status"] for s in j["steps"]] == ["done", "done", "done"] and fake.planned == 1
            assert fake.challenged == 1 and j["review"]["challenge"] == ["Tilbuddet nævner ikke, om prisen er med moms"]
            assert "Indvendinger fra gennemgangen" in fake.final_inputs[-1] and "moms" in fake.final_inputs[-1]
            kids = await children(p["id"])
            assert len(kids) == 3 and all(k.status == "succeeded" for k in kids)               # hvert trin præcis én gang
            assert [x for x in ran if x] == [k.id for k in kids]
            s3 = next(k for k in kids if k.agent == "business")
            assert "Konkurrenterne tager 350–425 kr." in s3.goal                                # resultatet fra s1 fulgte med
            live = (await c.get("/api/jobs/live", headers=a)).json()
            assert sorted(e for e in live["edges"] if e[0] == p["id"]) == sorted([p["id"], k.id] for k in kids)
            assert (await c.get(f"/api/jobs/{p['id']}", headers=b)).status_code == 404
            assert (await c.get("/api/jobs/live", headers=b)).json()["recent"] == []
    run(scenario())


def test_samtidige_skub_starter_aldrig_et_trin_to_gange(users, fake):
    async def scenario():
        u = await uid("a@jarvis.test")
        async with system_session(SessionLocal) as s:
            j = plans.new_plan("Undersøg priser og lav et tilbud")
            j.user_id = u
            s.add(j)
            await s.commit()
            pid = j.id
        await asyncio.gather(*(plans.advance(u, pid) for _ in range(4)))
        kids = await children(pid)
        assert sorted(k.agent for k in kids) == ["research", "research"]                    # s1 og s2 – ikke flere
        assert fake.planned == 1
        claims = await asyncio.gather(*(plans.claim_child(u, pid) for _ in range(4)))
        got = [x for x in claims if x is not None]
        assert len(got) == len(set(got)) <= 2                                                # ingen trin to gange
    run(scenario())


def test_stop_stopper_hele_planen_og_dens_trin(users, fake):
    _, a, _ = users

    async def scenario():
        u = await uid("a@jarvis.test")
        async with client() as c:
            p = (await c.post("/api/plans", json={"goal": "Undersøg priser og lav et tilbud"}, headers=a)).json()
            await plans.advance(u, p["id"])                                                  # planlagt, trin i kø
            r = await c.post(f"/api/jobs/{p['id']}/cancel", headers=a)
            assert r.status_code == 200 and r.json()["status"] == "cancelled", r.text
            kids = await children(p["id"])
            assert kids and all(k.status == "cancelled" for k in kids)
            steps = r.json()["steps"]
            assert next(s for s in steps if s["id"] == "s3")["status"] == "skipped"
    run(scenario())


def test_fejlet_trin_springer_afhaengige_over_og_svaret_siger_det(users, monkeypatch):
    f = Fake()
    f.fail = {"research"}
    monkeypatch.setattr(service, "llm_factory", f.factory)
    _, a, _ = users

    async def scenario():
        async with client() as c:
            p = (await c.post("/api/plans", json={"goal": "Undersøg priser og lav et tilbud"}, headers=a)).json()
            for _ in range(10):
                d = (await c.post(f"/api/jobs/{p['id']}/advance", headers=a)).json()
                if d["job"]["terminal"]:
                    break
            j = d["job"]
            assert j["status"] == "failed" and j["error"] == "Ingen af planens trin lykkedes"
            st = {s["id"]: s["status"] for s in j["steps"]}
            assert st == {"s1": "failed", "s2": "failed", "s3": "skipped"}
            assert j["review"]["ok"] is False and len(j["review"]["issues"]) == 3
            assert not any(agent == "business" for agent, _ in f.goals)                     # det afhængige trin kørte aldrig
            assert f.replanned == 1 and j["review"]["replans"] == 1                         # én ny vej blev forsøgt – ingen fandtes
            assert any("ingen anden vej" in (x.get("note") or "") for x in j["log"])
    run(scenario())


def test_fejlet_trin_faar_en_ny_plan_for_resten(users, monkeypatch):
    """Master-prompt §2/§11: fejler et trin, lægger kernen en anden vej for det, der mangler, i stedet for at give op."""
    f = Fake(replan='{"goal":"Tilbud uden research","steps":[{"id":"s1","agent":"business",'
                    '"task":"Lav tilbuddet ud fra et forsigtigt skøn over markedsprisen"}]}')
    f.fail = {"research"}
    monkeypatch.setattr(service, "llm_factory", f.factory)
    _, a, _ = users

    async def scenario():
        async with client() as c:
            p = (await c.post("/api/plans", json={"goal": "Undersøg priser og lav et tilbud"}, headers=a)).json()
            for _ in range(14):
                d = (await c.post(f"/api/jobs/{p['id']}/advance", headers=a)).json()
                if d["job"]["terminal"]:
                    break
            j = d["job"]
            assert j["status"] == "succeeded", j                       # delvist eller helt færdig – ikke opgivet
            st = {s["id"]: s for s in j["steps"]}
            new = [s for sid, s in st.items() if sid.startswith("r1_")]
            assert len(new) == 1 and new[0]["agent"] == "business" and new[0]["status"] == "done"
            assert any(st[x].get("replaced") for x in ("s1", "s2")) and st["s3"]["status"] == "skipped"
            assert any(agent == "business" for agent, _ in f.goals) and f.replanned == 1
            assert any("ny plan for resten" in (x.get("note") or "") for x in j["log"])
    run(scenario())


def test_ugyldig_plan_giver_et_trin_med_assistenten(users, monkeypatch):
    f = Fake(plan='{"steps":[{"agent":"computer","task":"Slet filer"}]}')
    monkeypatch.setattr(service, "llm_factory", f.factory)
    _, a, _ = users

    async def scenario():
        async with client() as c:
            p = (await c.post("/api/plans", json={"goal": "Hjælp mig med noget"}, headers=a)).json()
            d = (await c.post(f"/api/jobs/{p['id']}/advance", headers=a)).json()
            assert [s["agent"] for s in d["job"]["steps"]] == ["assistant"] and f.planned == 2   # ét genforsøg, så reserven
    run(scenario())


def test_hjerteslaget_skubber_planer_naar_appen_er_lukket(users, fake):
    _, a, _ = users

    async def scenario():
        async with client() as c:
            p = (await c.post("/api/plans", json={"goal": "Undersøg priser og lav et tilbud"}, headers=a)).json()
        for _ in range(6):
            await plans.run_waiting(budget_s=60, max_children=3)
        async with client() as c:
            j = (await c.get(f"/api/jobs/{p['id']}", headers=a)).json()
        assert j["status"] == "succeeded" and len(await children(p["id"])) == 3
    run(scenario())


def test_pause_og_fortsaet_for_opgave_i_koe_og_for_plan(users, fake):
    _, a, b = users

    async def scenario():
        u = await uid("a@jarvis.test")
        async with client() as c:
            # almindelig opgave i kø
            j = (await c.post("/api/jobs", json={"goal": "Lav en ugeplan", "agent": "planning", "run": False}, headers=a)).json()
            assert (await c.post(f"/api/jobs/{j['id']}/pause", headers=b)).status_code == 404
            r = await c.post(f"/api/jobs/{j['id']}/pause", headers=a)
            assert r.status_code == 200 and r.json()["status"] == "paused", r.text
            assert (await c.post(f"/api/jobs/{j['id']}/pause", headers=a)).status_code == 409
            assert [x["id"] for x in (await c.get("/api/jobs/live", headers=a)).json()["active"]] == [j["id"]]
            r = await c.post(f"/api/jobs/{j['id']}/continue", headers=a)
            assert r.status_code == 200 and r.json()["status"] == "succeeded", r.text
            assert (await c.post(f"/api/jobs/{j['id']}/continue", headers=a)).status_code == 409
            # plan: pause → ingen nye trin, heller ikke fra hjerteslaget; fortsæt → færdig
            p = (await c.post("/api/plans", json={"goal": "Undersøg priser og lav et tilbud"}, headers=a)).json()
            await plans.advance(u, p["id"])
            before = len(await children(p["id"]))
            r = await c.post(f"/api/jobs/{p['id']}/pause", headers=a)
            assert r.json()["status"] == "paused", r.text
            d = (await c.post(f"/api/jobs/{p['id']}/advance", headers=a)).json()
            assert d["job"]["status"] == "paused" and d["ran"] is None
            await plans.run_waiting(budget_s=30)
            kids = await children(p["id"])
            assert len(kids) == before and all(k.status == "queued" for k in kids)       # intet kørte under pausen
            assert (await c.post(f"/api/jobs/{p['id']}/continue", headers=a)).json()["status"] == "waiting_steps"
            for _ in range(8):
                d = (await c.post(f"/api/jobs/{p['id']}/advance", headers=a)).json()
                if d["job"]["terminal"]:
                    break
            assert d["job"]["status"] == "succeeded" and len(await children(p["id"])) == 3
    run(scenario())


BLEND = ('{"goal":"Ny kunde","steps":[{"id":"s1","agent":"research","task":"Find Byg ApS\' adresse"},'
         '{"id":"s2","agent":"app","task":"Opret Byg ApS som kunde","depends":["s1"]},'
         '{"id":"s3","agent":"business","task":"Skriv en velkomstmail til kunden","depends":["s2"]}]}')


def test_blandet_plan_appen_udfoerer_sit_trin(users, monkeypatch):
    _, a, b = users
    f = Fake(plan=BLEND)
    monkeypatch.setattr(service, "llm_factory", f.factory)
    seen = []
    orig = f.factory

    def spy(db, agent):
        inner = orig(db, agent)

        async def llm(messages, tier, json_mode):
            if messages[0]["content"].startswith("Du er JARVIS-manageren på serveren"):
                seen.append(messages[0]["content"])
            return await inner(messages, tier, json_mode)
        return llm
    monkeypatch.setattr(service, "llm_factory", spy)

    async def scenario():
        async with client() as c:
            # uden device må planlæggeren ikke bruge appen: "app" findes ikke i listen → ét trin med assistenten
            p0 = (await c.post("/api/plans", json={"goal": "Find Byg ApS og opret dem som kunde"}, headers=a)).json()
            d0 = (await c.post(f"/api/jobs/{p0['id']}/advance", headers=a)).json()
            assert "- app:" not in seen[-1] and [s["agent"] for s in d0["job"]["steps"]] == ["assistant"]
            p = (await c.post("/api/plans", json={"goal": "Find Byg ApS og opret dem som kunde, og skriv en velkomstmail", "device": True}, headers=a)).json()
            for _ in range(6):
                d = (await c.post(f"/api/jobs/{p['id']}/advance", headers=a)).json()
                if any(s["status"] == "device" for s in d["job"]["steps"]):
                    break
            assert "- app: Udføres i brugerens app" in seen[-1]
            steps = d["job"]["steps"]
            assert [s["status"] for s in steps] == ["done", "device", "pending"] and d["job"]["status"] == "waiting_steps"
            assert "Konkurrenterne tager" in steps[1]["brief"]                                        # s1's resultat følger med til appen
            assert not [k for k in await children(p["id"]) if k.agent == "app"]                    # ingen server-opgave til app-trinnet
            url = f"/api/plans/{p['id']}/device-step"
            assert (await c.post(url, json={"step": "s2", "device": "tlf", "claim": True}, headers=b)).status_code == 404   # B kan ikke
            assert (await c.post(url, json={"step": "s2", "device": "tlf", "claim": True}, headers=a)).status_code == 200
            assert (await c.post(url, json={"step": "s2", "device": "pc", "claim": True}, headers=a)).status_code == 409    # anden enhed
            assert (await c.post(url, json={"step": "s1", "device": "tlf", "ok": True, "result": "x"}, headers=a)).status_code == 409
            r = await c.post(url, json={"step": "s2", "device": "tlf", "ok": True, "result": "Kunden Byg ApS er oprettet (id 7)"}, headers=a)
            assert r.status_code == 200, r.text
            assert [s["status"] for s in r.json()["job"]["steps"]] == ["done", "done", "running"]       # s3 startede med det samme
            assert (await c.post(url, json={"step": "s2", "device": "tlf", "ok": True, "result": "igen"}, headers=a)).status_code == 409
            for _ in range(6):
                d = (await c.post(f"/api/jobs/{p['id']}/advance", headers=a)).json()
                if d["job"]["terminal"]:
                    break
            assert d["job"]["status"] == "succeeded" and d["job"]["review"]["device"] is True
            biz = next(k for k in await children(p["id"]) if k.agent == "business")
            assert "Kunden Byg ApS er oprettet (id 7)" in biz.goal                                    # appens resultat følger med videre
            # stop en plan, mens et app-trin venter → trinnet springes over, og appen kan ikke aflevere bagefter
            q = (await c.post("/api/plans", json={"goal": "Find Byg ApS og opret dem som kunde, og skriv en velkomstmail", "device": True}, headers=a)).json()
            for _ in range(6):
                d = (await c.post(f"/api/jobs/{q['id']}/advance", headers=a)).json()
                if any(s["status"] == "device" for s in d["job"]["steps"]):
                    break
            stopped = (await c.post(f"/api/jobs/{q['id']}/cancel", headers=a)).json()
            assert stopped["status"] == "cancelled" and stopped["steps"][1]["status"] == "skipped"
            assert (await c.post(f"/api/plans/{q['id']}/device-step", json={"step": "s2", "device": "tlf", "ok": True, "result": "x"}, headers=a)).status_code == 409
    run(scenario())
