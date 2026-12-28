"""Tests for the explainable Health Intelligence weekly synthesis."""
from datetime import date, timedelta

from app.sundhed.intelligence import analyze


TODAY = date(2026, 12, 28)


def row(kind, days_ago, **values):
    return {"id": f"{kind}:{days_ago}", "slags": kind, "dato": (TODAY - timedelta(days=days_ago)).isoformat(), **values}


def test_missing_profile_returns_no_inferred_metrics():
    result = analyze([row("soevn", 0, timer=5)], TODAY)
    assert result["status"] == "insufficient_data"
    assert result["metrics"] == {}


def test_restricted_profile_does_not_expose_metrics():
    for profile in (
        {"id": "profil", "alder": 17},
        {"id": "profil", "alder": 30, "saerligt": ["gravid"]},
        {"id": "profil", "alder": 30, "saerligt": ["spis"]},
    ):
        result = analyze([profile, row("soevn", 0, timer=5)], TODAY)
        assert result["status"] == "restricted"
        assert result["metrics"] == {}
        assert result["observations"] == []


def test_weekly_summary_requires_coverage_and_reports_sleep_training_overlap():
    profile = {"id": "profil", "alder": 30, "saerligt": []}
    data = [profile]
    data += [row("soevn", d, timer=5.5) for d in (0, 1, 2, 3)]
    data += [row("traening", d, min=45) for d in (0, 1, 3, 5)]
    result = analyze(data, TODAY)
    assert result["status"] == "ready"
    assert result["metrics"]["average_sleep_hours"] == 5.5
    assert result["metrics"]["training_sessions"] == 4
    assert {x["id"] for x in result["observations"]} == {"sleep_below_reference", "training_sleep_overlap"}
    assert all(x["source"] and x["confidence"] == "descriptive" for x in result["observations"])


def test_food_summary_uses_only_logged_days_and_ignores_invalid_values():
    profile = {"id": "profil", "alder": 30}
    data = [profile]
    data += [row("mad", d, n=[500, 20, 40, 10, 3]) for d in (0, 1, 2)]
    data += [row("mad", 3, n=[500, "not-a-number", 40, 10, 3])]
    result = analyze(data, TODAY)
    assert result["metrics"]["average_logged_protein_g"] == 20
    assert result["metrics"]["protein_logged_days"] == 3


def test_future_and_old_records_are_excluded():
    profile = {"id": "profil", "alder": 30}
    data = [profile, row("soevn", 8, timer=4), row("soevn", 0, timer=8)]
    result = analyze(data, TODAY)
    assert result["coverage"]["sleep_days"] == 1
    assert "average_sleep_hours" not in result["metrics"]


def test_week_over_week_comparison_requires_two_weeks_of_sleep_data():
    profile = {"id": "profil", "alder": 30}
    data = [profile]
    data += [row("soevn", d, timer=7.5) for d in (7, 8, 9, 10)]
    data += [row("soevn", d, timer=6.0) for d in (0, 1, 2, 3)]
    result = analyze(data, TODAY)
    assert result["metrics"]["previous_average_sleep_hours"] == 7.5
    assert result["metrics"]["sleep_change_hours"] == -1.5
    assert any(x["id"] == "sleep_week_comparison" for x in result["observations"])
