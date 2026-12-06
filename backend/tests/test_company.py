"""4.4 agent-virksomhed: katalog, signaler, proaktiv vækning, autonomi og regninger."""
import asyncio
import os
from datetime import datetime, timedelta, timezone

import pytest

from app.core.policy import Decision, PolicyConfig, Risk, autonomous_ok, evaluate
from app.services import company as C
from app.tools.framework import Tool, ToolContext, ToolRegistry

NOW = datetime(2026, 12, 7, 9, 0, tzinfo=timezone.utc)   # mandag


def _docs():
    return {
        "business.customers": [{"id": "c1", "navn": "Byg ApS", "email": "byg@x.dk", "oprettet": "2026-10-01"},
                               {"id": "c2", "navn": "Lone Jensen"}],
        "business.employees": [{"id": "e1", "navn": "Mia", "timeloen": 180}, {"id": "e2", "navn": "Ali"}],
        "business.invoices": [
            {"nr": 1001, "kunde": "c1", "dato": "2026-11-01", "status": "sendt", "linjer": [{"tekst": "Rengøring", "antal": 10, "pris": 400}]},
            {"nr": 1002, "kunde": "c2", "dato": "2026-12-05", "status": "sendt", "linjer": [{"tekst": "x", "antal": 1, "pris": 100}]},
            {"nr": 1003, "kunde": "c2", "dato": "2026-11-30", "status": "kladde", "linjer": [{"tekst": "x", "antal": 1, "pris": 100}]},
        ],
        "business.jobs": [{"id": "j1", "kunde": "c1", "dato": "2026-12-08", "status": "planlagt", "medarbejder": ""},
                          {"id": "j2", "kunde": "c1", "dato": "2026-12-20", "status": "planlagt", "medarbejder": ""},
                          {"id": "j3", "kunde": "c2", "dato": "2026-12-01", "status": "udført", "medarbejder": "e1"}],
        "tasks": [{"id": "t1", "title": "Ring til revisor", "due": "2026-12-06T10:00:00Z", "done": False},
                  {"id": "t2", "title": "Færdig", "due": "2026-12-01T10:00:00Z", "done": True}],
        "bills": [{"id": "b1", "kreditor": "Ørsted", "beloeb": 1234.5, "forfald": "2026-12-09", "status": "ubetalt"},
                  {"id": "b2", "kreditor": "TDC", "beloeb": 299, "forfald": "2027-01-20", "status": "ubetalt"}],
    }


# ------------------------------------------------------------------ katalog
def test_catalog_covers_every_post_and_uses_real_agents_and_tools():
    from app.agents.definitions import AGENTS
    keys = [d.key for d in C.DEPARTMENTS]
    assert len(keys) == len(set(keys)) >= 20
    assert {d.group for d in C.DEPARTMENTS} <= set(C.GROUPS)
    for d in C.DEPARTMENTS:
        assert d.base_agent in AGENTS, d.key
        assert d.autonomy in C.AUTONOMY
    for k in ("direktor", "salg", "marketing", "kundeservice", "bogholder", "drift", "hr", "jura", "it", "sekretaer"):
        assert k in C.BY_KEY
    assert not AGENTS["secretary"].routable and AGENTS["personal"].routable
    a = AGENTS["assistant"]                 # chattens generelle agent: bred værktøjskasse + team
    assert not a.routable and a.max_steps >= 12 and {"web_search", "mail_send", "team_ask", "business_overview"} <= set(a.tools)


def test_contacts_are_normalized_for_the_autonomy_guard():
    assert C.norm_contact("+45 12 34 56 78") == C.norm_contact("12345678") == C.norm_contact("004512345678") == "12345678"
    assert C.norm_contact(" Kunde@X.dk ") == "kunde@x.dk"
    assert C.norm_contact("+4612345678") == "+4612345678"


def test_department_of_matches_old_team_agents():
    assert C.department_of("Økonomi", "Bogholder").key == "bogholder"
    assert C.department_of("CEO", "Min chef").key == "direktor"
    assert C.department_of("", "Helt egen") is None


# ------------------------------------------------------------------ signaler
def test_signals_find_what_needs_action():
    sigs = C.signals(_docs(), NOW)
    kinds = {s["kind"]: s for s in sigs}
    assert kinds["invoice_overdue"]["count"] == 1 and "#1001" in kinds["invoice_overdue"]["detail"]
    assert "5.000 kr." in kinds["invoice_overdue"]["title"]
    assert kinds["invoice_draft_old"]["count"] == 1
    assert kinds["jobs_unassigned"]["count"] == 1               # kun inden for 7 dage
    assert kinds["jobs_uninvoiced"]["count"] == 1
    assert kinds["tasks_overdue"]["count"] == 1
    assert kinds["bill_due"]["count"] == 1 and "Ørsted" in kinds["bill_due"]["detail"]
    assert kinds["customer_missing_email"]["count"] == 1
    assert kinds["employee_missing_wage"]["count"] == 1
    assert kinds["no_new_customers"]["dept"] == "salg"
    assert sigs[0]["severity"] == "high"                        # vigtigst først
    assert C.signals({}, NOW) == []


def test_routing_and_wake_selection_respects_cooldown_budget_and_busy():
    sigs = C.signals(_docs(), NOW)
    agents = [{"id": 2, "dept": "bogholder", "watches": ["invoice_overdue", "bill_due"], "proactive": True},
              {"id": 3, "dept": "drift", "watches": [], "proactive": True},
              {"id": 4, "dept": "salg", "watches": [], "proactive": False},
              {"id": 5, "dept": "hr", "watches": [], "proactive": True, "stopped": True},
              {"id": 1, "dept": "direktor", "watches": ["*"], "proactive": True}]   # direktøren til sidst (som i wake_user)
    picks = C.pick_wakes(agents, sigs, {}, NOW, busy={3}, max_wakes=5)
    ids = {a["id"]: s for a, s in picks}
    assert set(ids) == {1, 2}                                    # 3 er optaget, 4 er ikke proaktiv, 5 har brugt budget
    assert all(s["severity"] == "high" for s in ids[1])          # direktøren ser kun det alvorlige
    assert {s["kind"] for s in ids[2]} >= {"invoice_overdue", "bill_due"}
    # håndteret for nylig → ikke igen; efter TTL → igen
    handled = {f"2|{s['key']}": NOW.isoformat() for s in ids[2]}
    assert not any(a["id"] == 2 for a, _ in C.pick_wakes(agents[0:1], sigs, handled, NOW + timedelta(hours=7)))
    assert C.pick_wakes(agents[0:1], sigs, handled, NOW + C.SIGNAL_TTL + timedelta(hours=1))
    # cooldown
    a = {**agents[0], "last_wake": (NOW - timedelta(hours=1)).isoformat()}
    assert C.pick_wakes([a], sigs, {}, NOW) == []


def test_wake_goal_states_autonomy_rules():
    sigs = C.signals(_docs(), NOW)[:2]
    g = C.wake_goal("Bogholder", "Økonomi", "Ingen glemte fakturaer", sigs, "suggest")
    assert "kun læse og foreslå" in g and sigs[0]["title"] in g and "René" in g
    assert "Betalinger" in C.wake_goal("X", "Y", "Z", sigs, "auto")


# ------------------------------------------------------------------ regninger
def test_parse_bill_finds_fi_amount_and_due_date():
    t = "Ørsted\nAt betale: 1.234,50 kr.\nSidste rettidige betalingsdag 09-12-2026\n+71<000012345678901+87654321<"
    b = C.parse_bill(t)
    assert b == {"fi": "+71<000012345678901+87654321<", "beloeb": 1234.5, "forfald": "2026-12-09"}
    assert C.parse_bill("Hej, tak for sidst") == {}
    assert C.parse_bill("Beløb 299 kr, forfald 1.2.27")["forfald"] == "2027-02-01"


# ------------------------------------------------------------------ autonomi
def test_policy_autonomy_levels():
    suggest, assist, auto = (PolicyConfig(autonomy=x) for x in ("suggest", "assist", "auto"))
    e = lambda risk, cfg: evaluate(actor="agent", agent="x", tool="t", risk=risk, tainted=False, config=cfg).decision  # noqa: E731
    assert e(Risk.WRITE_LOCAL, suggest) == Decision.APPROVE
    assert e(Risk.READ, suggest) == Decision.ALLOW
    assert e(Risk.WRITE_LOCAL, assist) == Decision.ALLOW
    assert e(Risk.EXTERNAL, auto) == Decision.APPROVE           # vagten på værktøjet afgør
    assert autonomous_ok(Risk.EXTERNAL, auto) and not autonomous_ok(Risk.EXTERNAL, assist)
    assert not autonomous_ok(Risk.CONSEQUENTIAL, auto)            # betalinger/køb aldrig autonomt


def test_autonomous_send_only_when_guard_allows():
    reg = ToolRegistry()
    sent = []

    async def send(ctx, a):
        sent.append(a["to"])
        return {"sent": True}

    async def guard(ctx, a):
        return (a["to"] == "kunde@x.dk", "kendt" if a["to"] == "kunde@x.dk" else "ukendt")

    reg.register(Tool("send", "send", {"to": ""}, Risk.EXTERNAL, send, auto_ok=guard))
    reg.register(Tool("pay", "betal", {}, Risk.CONSEQUENTIAL, send, auto_ok=guard))
    audits, approvals = [], []

    async def audit(**kw):
        audits.append(kw["decision"])

    async def ask(ctx, tool, args, reason):
        approvals.append(tool.name)
        return len(approvals)

    def ctx(level):
        return ToolContext(policy=PolicyConfig(autonomy=level), audit=audit, request_approval=ask)

    r = asyncio.run(reg.execute(ctx("auto"), "send", {"to": "kunde@x.dk"}))
    assert r["ok"] and r["result"] == {"sent": True} and "allow_auto" in audits
    r = asyncio.run(reg.execute(ctx("auto"), "send", {"to": "fremmed@x.dk"}))
    assert r.get("pending_approval")
    r = asyncio.run(reg.execute(ctx("assist"), "send", {"to": "kunde@x.dk"}))
    assert r.get("pending_approval")
    r = asyncio.run(reg.execute(ctx("auto"), "pay", {"to": "kunde@x.dk"}))
    assert r.get("pending_approval")
    assert sent == ["kunde@x.dk"] and approvals == ["send", "send", "pay"]


# ------------------------------------------------------------------ HTTP (Postgres, kører i CI)
needs_pg = pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="Kræver TEST_DATABASE_URL (Postgres)")


@needs_pg
def test_hire_company_overview_and_proactive_wake():
    from test_tenant_api import _reset, client, make_users, run
    from app.core.ratelimit import DEFAULT_WINDOW
    DEFAULT_WINDOW.hits.clear()
    run(_reset())
    _, a, b = run(make_users())

    async def scenario():
        async with client() as c:
            cat = (await c.get("/api/company/catalog", headers=a)).json()
            assert len(cat["departments"]) >= 20
            r = await c.post("/api/company/hire", json={"keys": ["direktor", "bogholder", "drift"]}, headers=a)
            assert r.status_code == 200 and r.json()["count"] == 3, r.text
            assert (await c.post("/api/company/hire", json={"keys": ["bogholder"]}, headers=a)).json()["count"] == 0
            r = await c.post("/api/company/hire", json={"keys": ["salg"], "name": "Sælger Nord", "autonomy": "auto"}, headers=a)
            assert r.json()["created"][0]["name"] == "Sælger Nord"
            assert (await c.post("/api/company/hire", json={"keys": ["findes-ikke"]}, headers=a)).status_code == 400
            agents = (await c.get("/api/custom-agents", headers=a)).json()
            boss = next(x for x in agents if x["department"] == "direktor")
            assert all(x["reports_to"] == boss["id"] for x in agents if x["id"] != boss["id"])
            assert next(x for x in agents if x["name"] == "Sælger Nord")["autonomy"] == "auto"
            # data fra appen → signaler → proaktiv vækning
            docs = _docs()
            for col in ("business.invoices", "business.customers", "business.jobs", "bills"):
                assert (await c.put(f"/api/sync/{col}", json={"base_rev": 0, "data": docs[col]}, headers=a)).status_code == 200
            ov = (await c.get("/api/company", headers=a)).json()
            assert ov["kpi"]["agents"] == 4 and ov["kpi"]["signals"] >= 3 and ov["vacant"]
            w = (await c.post("/api/company/wake", headers=a)).json()
            assert w["queued"] >= 2
            # højst 3 pr. runde: direktøren (der kommer til sidst) kan nå med i næste runde – derefter intet nyt
            assert (await c.post("/api/company/wake", headers=a)).json()["queued"] <= 1
            assert (await c.post("/api/company/wake", headers=a)).json()["queued"] == 0     # cooldown/håndteret
            ov = (await c.get("/api/company", headers=a)).json()
            assert any("proaktiv" in str(x.get("goal", "")) or x["status"] == "queued" for x in ov["activity"])
            # isolation
            assert (await c.get("/api/company", headers=b)).json()["agents"] == []
            s = (await c.put("/api/company/settings", json={"paused": True, "trusted": ["Kunde@X.dk"]}, headers=a)).json()
            assert s["paused"] and s["trusted"] == ["kunde@x.dk"]
    run(scenario())
