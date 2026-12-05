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
