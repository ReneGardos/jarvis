"""Agent-firma (paperclip-mønstret), læring af løsninger (agent-zero) og plan før udførelse (AFlow)."""
import asyncio

from app.orchestration import learn


def test_solution_text_and_block():
    steps = [{"kind": "plan", "tool": "plan"}, {"kind": "llm", "tool": "planning"}, {"tool": "calendar_list", "ok": True},
             {"tool": "calendar_list", "ok": True}, {"tool": "task_create", "ok": False}, {"tool": "task_create", "ok": True}]
    assert learn.tools_used(steps) == ["calendar_list", "task_create"]
    t = learn.solution_text("Lav  en\nugeplan", steps, "Planen er klar med 5 punkter")
    assert t.startswith("Løsning på: Lav en ugeplan | Fremgang: calendar_list → task_create")
    assert len(t) <= 500
    assert learn.solution_text("x", [], "") .count("svaret direkte") == 1
    b = learn.solutions_block(["andet", t, t, t, t])
    assert b.count("- Løsning på") == 3 and learn.solutions_block(["andet"]) == ""


def test_parse_plan_variants():
    assert learn.parse_plan('Her: {"trin": ["Find kunder", "Skriv tilbud"]}') == ["Find kunder", "Skriv tilbud"]
    assert learn.parse_plan("1. Søg efter priser\n2) Sammenlign\n- Skriv rapport") == ["Søg efter priser", "Sammenlign", "Skriv rapport"]
    assert learn.parse_plan("") == []
    assert len(learn.parse_plan('{"trin": ' + str([f"trin {i}" for i in range(10)]).replace("'", '"') + "}")) == 6
    assert "1. A" in learn.plan_task("Mål", ["A", "B"]) and learn.plan_task("Mål", []) == "Mål"


def test_make_plan_uses_llm_and_survives_errors():
    async def ok(msgs, tier, json_mode):
        assert tier == "cheap" and json_mode and "calendar_list" in msgs[0]["content"]
        return '{"trin": ["Tjek kalender", "Opret opgaver"]}'

    async def bad(msgs, tier, json_mode):
        raise RuntimeError("model nede")
    assert asyncio.run(learn.make_plan(ok, "Planlæg ugen", ["calendar_list"])) == ["Tjek kalender", "Opret opgaver"]
    assert asyncio.run(learn.make_plan(bad, "Planlæg ugen", [])) == []


def test_org_tree_and_budget():
    members = [{"id": 1, "name": "CEO", "reports_to": None}, {"id": 2, "name": "Research", "reports_to": 1},
               {"id": 3, "name": "Bogholder", "reports_to": 1}, {"id": 4, "name": "Løkke A", "reports_to": 5}, {"id": 5, "name": "Løkke B", "reports_to": 4},
               {"id": 6, "name": "Forældreløs", "reports_to": 99}]
    roots = learn.org_tree(members)
    names = sorted(r["name"] for r in roots)
    assert "CEO" in names and "Forældreløs" in names and "Løkke A" in names and "Løkke B" in names
    ceo = next(r for r in roots if r["name"] == "CEO")
    assert sorted(x["name"] for x in ceo["team"]) == ["Bogholder", "Research"]
    assert learn.budget_state(5, 0)["stop"] is False and learn.budget_state(5, 0)["pct"] is None
    assert learn.budget_state(50, 100) == {"budget_dkk": 100, "spent_dkk": 50, "pct": 50.0, "stop": False}
    assert learn.budget_state(100, 100)["stop"] is True


def test_member_stats_activity_totals():
    from datetime import datetime, timedelta, timezone
    from types import SimpleNamespace as N
    t0 = datetime(2026, 12, 5, 10, tzinfo=timezone.utc)
    jobs = [N(status="succeeded", started_at=t0, finished_at=t0 + timedelta(seconds=40)),
            N(status="failed", started_at=t0, finished_at=t0 + timedelta(seconds=20)),
            N(status="waiting_approval", started_at=t0, finished_at=None), N(status="queued", started_at=None, finished_at=None)]
    s = learn.member_stats(jobs)
    assert s == {"total": 4, "done": 1, "success_rate": 0.5, "avg_seconds": 30, "active": 2, "waiting": 1}
    assert learn.member_stats([])["success_rate"] is None
    act = learn.activity([("Boligjæger", 7, "Find huse", [{"at": "2026-12-05T10:00:00", "to": "running"}, {"at": "2026-12-05T10:05:00", "to": "succeeded"}]),
                          ("Direktør", 8, "Overblik", [{"at": "2026-12-05T10:03:00", "to": "queued", "note": "uddelegeret"}])])
    assert [a["to"] for a in act] == ["succeeded", "queued", "running"] and act[1]["member"] == "Direktør"
    tot = learn.team_totals([{"stats": s, "budget": {"spent_dkk": 1.5}}, {"stats": {"active": 1, "waiting": 0, "done": 3}, "budget": {"spent_dkk": 2}}])
    assert tot == {"agents": 2, "active": 3, "waiting": 1, "done": 4, "spent_dkk": 3.5}
