"""Agent-firmaet arbejder sammen, end-to-end mod rigtig Postgres med falsk model:
direktøren spørger bogholderen (team_ask, kører med det samme), skriver på tavlen, uddelegerer en opgave,
og når bogholderen er færdig, går rapporten tilbage til direktøren."""
import json
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.orchestration import service  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811

INVOICES = [{"nr": 1001, "kunde": "c1", "dato": "2026-01-01", "status": "sendt", "linjer": [{"antal": 10, "pris": 400}]}]
CUSTOMERS = [{"id": "c1", "navn": "Byg ApS", "email": "byg@x.dk"}]


class Firm:
    """Falsk model pr. agent-type, med manuskript for direktør og bogholder."""

    def __init__(self):
        self.seen: list[tuple[str, str]] = []
        self.boss = iter([
            '{"tool": "team_ask", "args": {"spørgsmål": [{"agent": "bogholder", "opgave": "Hvor mange ubetalte fakturaer har vi?"}]}}',
            '{"tool": "board_post", "args": {"tekst": "Beslutning: rykker til Byg ApS i dag", "type": "decision"}}',
            '{"tool": "team_delegate", "args": {"agent": "Bogholder", "opgave": "Skriv en venlig rykker til Byg ApS for faktura 1001"}}',
            "Bogholderen skriver rykkeren. Prioriteter: 1) rykker 2) ugeplan 3) leads.",
        ])
        self.followup = iter(["Rykkeren er klar til René. Næste: ugeplan."])

    def factory(self, db, agent):
        async def llm(messages, tier, json_mode):
            sys_, last = messages[0]["content"], messages[-1]["content"]
            if "Du planlægger en opgave" in sys_:
                return '{"trin": ["Find fakta", "Handl", "Rapportér"]}'
            if agent == "qa":
                return '{"ok": true, "issues": [], "summary": "ok"}'
            self.seen.append((agent, sys_))
            if agent == "bookkeeping":
                user = next(m["content"] for m in messages if m["role"] == "user")
                if "Du er spurgt af" in user:                       # team_ask (inline, ingen plan)
                    if not any("Værktøjsresultat for business_overview" in m["content"] for m in messages):
                        return '{"tool": "business_overview", "args": {}}'
                    data = next(m["content"] for m in messages if "Værktøjsresultat for business_overview" in m["content"])
                    assert '"nr": 1001' in data
                    return "Vi har 1 ubetalt faktura: #1001 Byg ApS på 5.000 kr."
                return "Rykker skrevet til Byg ApS (kladde)."
            if agent == "executive":
                if "Rapport fra Bogholder" in json.dumps(messages, ensure_ascii=False):
                    return next(self.followup)
                return next(self.boss)
            return "ok"
        return llm


@pytest.fixture()
def firm(monkeypatch):
    f = Firm()
    monkeypatch.setattr(service, "llm_factory", f.factory)
    return f


def test_company_agents_collaborate_end_to_end(users, firm):
    _, a, b = users

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/company/hire", json={"keys": ["direktor", "bogholder"]}, headers=a)).json()["count"] == 2
            for col, data in (("business.invoices", INVOICES), ("business.customers", CUSTOMERS)):
                assert (await c.put(f"/api/sync/{col}", json={"base_rev": 0, "data": data}, headers=a)).status_code == 200
            agents = {x["department"]: x for x in (await c.get("/api/custom-agents", headers=a)).json()}
            boss, books = agents["direktor"], agents["bogholder"]

            j = (await c.post("/api/jobs", json={"goal": "Morgenmøde: hvad gør vi i dag?", "custom_agent_id": boss["id"], "qa": False},
                              headers=a)).json()
            assert j["status"] == "succeeded", j
            tools = [s for s in j["steps"] if s.get("kind") not in ("llm", "plan")]
            assert [s["tool"] for s in tools] == ["team_ask", "board_post", "team_delegate"] and all(s["ok"] for s in tools)
            # direktøren kendte firmaet (kontekst + arbejdsmetode)
            boss_sys = next(s for ag, s in firm.seen if ag == "executive")
            assert "Kolleger: Bogholder" in boss_sys and "Arbejdsmetode" in boss_sys and "team_ask" in boss_sys
            # bogholderen svarede med rigtige tal fra Firma
            assert any(ag == "bookkeeping" and "Du er Bogholder" in s for ag, s in firm.seen)

            ov = (await c.get("/api/company", headers=a)).json()
            kinds = [(p["agent"], p["kind"]) for p in ov["board"]]
            assert ("Direktør", "decision") in kinds and ("Direktør", "result") in kinds
            assert len(ov["history"]) == 14 and ov["history"][-1]["jobs"] >= 1
            queued = [x for x in ov["activity"] if x["status"] == "queued" and x["custom_agent_id"] == books["id"]]
            assert len(queued) == 1

            # bogholderen kører den uddelegerede opgave → rapporten går tilbage til direktøren
            d = (await c.post(f"/api/jobs/{queued[0]['id']}/run", headers=a)).json()
            assert d["status"] == "succeeded" and d["log"][0]["from_agent"] == boss["id"] and d["log"][0]["depth"] == 1
            follow = [x for x in (await c.get("/api/jobs", headers=a)).json()
                      if x["custom_agent_id"] == boss["id"] and x["status"] == "queued"]
            assert len(follow) == 1 and "Rapport fra Bogholder" in follow[0]["goal"]
            f = (await c.post(f"/api/jobs/{follow[0]['id']}/run", headers=a)).json()
            assert f["status"] == "succeeded" and "Rykkeren er klar" in f["result"]

            det = (await c.get(f"/api/company/agents/{books['id']}", headers=a)).json()
            assert det["jobs"] and any(p["kind"] == "result" for p in det["board"])
            assert (await c.post("/api/company/board", json={"text": "Husk: ingen rabatter i december"}, headers=a)).json()["agent"] == "René"
            # isolation: B ser intet
            assert (await c.get("/api/company", headers=b)).json()["board"] == []
            assert (await c.get(f"/api/company/agents/{books['id']}", headers=b)).status_code == 404
    run(scenario())


def test_delegation_never_grants_more_freedom(users, firm, monkeypatch):
    """Master-prompt §13: en agent kan ikke omgå rettighederne ved at bede en kollega. Direktøren har standard-frihed (assist),
    bogholderen må handle selv (auto): både spørgsmålet (team_ask) og den uddelegerede opgave køres med 'assist'."""
    from sqlalchemy import update as sa_update

    from app.db.models import CustomAgent
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    from app.tools import framework
    seen: list[tuple[str, str, bool]] = []
    real = framework.ToolContext

    def spy(*args, **kw):
        ctx = real(*args, **kw)
        seen.append((ctx.agent, ctx.policy.autonomy, ctx.tainted))
        return ctx
    monkeypatch.setattr(framework, "ToolContext", spy)
    _, a, _ = users

    async def scenario():
        async with client() as c:
            await c.post("/api/company/hire", json={"keys": ["direktor", "bogholder"]}, headers=a)
            for col, data in (("business.invoices", INVOICES), ("business.customers", CUSTOMERS)):
                await c.put(f"/api/sync/{col}", json={"base_rev": 0, "data": data}, headers=a)
            agents = {x["department"]: x for x in (await c.get("/api/custom-agents", headers=a)).json()}
            boss, books = agents["direktor"], agents["bogholder"]
            async with system_session(SessionLocal) as s:
                await s.execute(sa_update(CustomAgent).where(CustomAgent.id == boss["id"]).values(autonomy="assist"))
                await s.execute(sa_update(CustomAgent).where(CustomAgent.id == books["id"]).values(autonomy="auto"))
                await s.commit()
            j = (await c.post("/api/jobs", json={"goal": "Morgenmøde", "custom_agent_id": boss["id"], "qa": False}, headers=a)).json()
            assert j["status"] == "succeeded", j
            asked = [x for x in seen if x[0] == "bookkeeping"]
            assert asked and all(aut == "assist" for _, aut, _ in asked), seen       # team_ask: aldrig 'auto'
            queued = [x for x in (await c.get("/api/jobs", headers=a)).json()
                      if x["custom_agent_id"] == books["id"] and x["status"] == "queued"]
            seen.clear()
            d = (await c.post(f"/api/jobs/{queued[0]['id']}/run", headers=a)).json()
            assert d["log"][0]["cap"] == "assist"
            assert [aut for ag, aut, _ in seen if ag == "bookkeeping"] == ["assist"], seen    # uddelegeret: heller ikke 'auto'
    run(scenario())
