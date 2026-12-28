"""Health Intelligence: deterministic, explainable weekly synthesis of user-entered health data.

This module deliberately does not diagnose, prescribe, change plans, or call an LLM.
It only reports observations with explicit data coverage.
"""
from __future__ import annotations

from datetime import date, timedelta
from statistics import mean


def _day(row: dict) -> date | None:
    try:
        return date.fromisoformat(str(row.get("dato") or "")[:10])
    except (TypeError, ValueError):
        return None


def _number(value) -> float | None:
    try:
        n = float(str(value).replace(",", "."))
        return n if n == n and abs(n) != float("inf") else None
    except (TypeError, ValueError):
        return None


def analyze(items: list[dict] | None, today: date) -> dict:
    """Summarize the last 7 days without inferring missing values or exposing restricted metrics."""
    rows = [x for x in (items or []) if isinstance(x, dict)]
    profile = next((x for x in rows if x.get("id") == "profil"), None)
    if not profile:
        return {"status": "insufficient_data", "period_days": 7, "coverage": {}, "metrics": {}, "observations": [], "next_actions": [{"id": "profile", "title": "Udfyld din profil", "detail": "Så kan Jarvis tilpasse beregninger og planer.", "page": "profil"}],
                "message": "Start med ét trin. Jarvis guider dig videre herfra."}

    special = set(profile.get("saerligt") or [])
    age = _number(profile.get("alder"))
    if age is not None and age < 18 or special.intersection({"spis", "gravid"}):
        return {"status": "restricted", "period_days": 7, "coverage": {}, "metrics": {}, "observations": [], "next_actions": [],
                "message": "Et samlet præstationsoverblik er ikke tilgængeligt med de nuværende sikkerhedsindstillinger."}

    start = today - timedelta(days=6)
    recent = [x for x in rows if (d := _day(x)) is not None and start <= d <= today]
    previous_start = start - timedelta(days=7)
    previous = [x for x in rows if (d := _day(x)) is not None and previous_start <= d < start]
    sleep_rows = [x for x in recent if x.get("slags") == "soevn" and _number(x.get("timer")) is not None]
    workout_rows = [x for x in recent if x.get("slags") == "traening"]
    food_rows = [x for x in recent if x.get("slags") == "mad" and isinstance(x.get("n"), list) and len(x["n"]) >= 2]

    metrics = {}
    coverage = {
        "sleep_days": len({ _day(x) for x in sleep_rows }),
        "training_sessions": len(workout_rows),
        "food_entries": len(food_rows),
        "food_days": len({_day(x) for x in food_rows}),
    }
    observations = []

    # Compare only two complete, separate weeks with enough logged data.
    previous_sleep = [x for x in previous if x.get("slags") == "soevn" and _number(x.get("timer")) is not None]
    previous_sleep_days = len({_day(x) for x in previous_sleep})
    if coverage["sleep_days"] >= 3 and previous_sleep_days >= 3:
        old_sleep = round(mean(_number(x["timer"]) for x in previous_sleep), 1)
        new_sleep = round(mean(_number(x["timer"]) for x in sleep_rows), 1)
        metrics["previous_average_sleep_hours"] = old_sleep
        metrics["sleep_change_hours"] = round(new_sleep - old_sleep, 1)
        if abs(new_sleep - old_sleep) >= 0.5:
            direction = "mere" if new_sleep > old_sleep else "mindre"
            observations.append({
                "id": "sleep_week_comparison", "title": "Du har registreret " + direction + " søvn end ugen før",
                "detail": f"Gennemsnittet ændrede sig fra {old_sleep} til {new_sleep} timer pr. nat.",
                "source": "user_logged_sleep_two_weeks", "confidence": "descriptive",
            })

    previous_workouts = [x for x in previous if x.get("slags") == "traening"]
    if coverage["training_sessions"] > 0 and previous_workouts:
        metrics["previous_training_sessions"] = len(previous_workouts)
        metrics["training_change_sessions"] = coverage["training_sessions"] - len(previous_workouts)
        if abs(metrics["training_change_sessions"]) >= 2:
            direction = "flere" if metrics["training_change_sessions"] > 0 else "færre"
            observations.append({
                "id": "training_week_comparison", "title": "Du har registreret " + direction + " træningspas",
                "detail": f"{coverage['training_sessions']} pas denne uge mod {len(previous_workouts)} ugen før.",
                "source": "user_logged_training_two_weeks", "confidence": "descriptive",
            })
    if coverage["sleep_days"] >= 3:
        avg_sleep = round(mean(_number(x["timer"]) for x in sleep_rows), 1)
        metrics["average_sleep_hours"] = avg_sleep
        if avg_sleep < 6.5:
            observations.append({
                "id": "sleep_below_reference", "title": "Søvnen har været kort",
                "detail": f"Registreret gennemsnit: {avg_sleep} timer på {coverage['sleep_days']} dage.",
                "source": "user_logged_sleep", "confidence": "descriptive",
            })

    if coverage["training_sessions"]:
        metrics["training_sessions"] = coverage["training_sessions"]
        if coverage["training_sessions"] >= 4 and coverage["sleep_days"] >= 3 and metrics.get("average_sleep_hours", 99) < 6.5:
            observations.append({
                "id": "training_sleep_overlap", "title": "Træning og søvn bør ses samlet",
                "detail": "Der er registreret mindst fire træningspas og kort gennemsnitlig søvn i samme uge. Overvej selv at vurdere belastning og restitution.",
                "source": "user_logged_training_and_sleep", "confidence": "descriptive",
            })

    if coverage["food_days"] >= 3:
        protein_by_day = {}
        for row in food_rows:
            d = _day(row)
            protein = _number(row["n"][1])
            if d is not None and protein is not None and protein >= 0:
                protein_by_day[d] = protein_by_day.get(d, 0.0) + protein
        if len(protein_by_day) >= 3:
            metrics["average_logged_protein_g"] = round(mean(protein_by_day.values()), 1)
            metrics["protein_logged_days"] = len(protein_by_day)

    next_actions = []
    if coverage["sleep_days"] < 3:
        next_actions.append({"id": "sleep", "title": "Registrér søvn", "detail": "Et par flere registreringer gør ugeoverblikket mere brugbart.", "page": "ro"})
    if coverage["training_sessions"] == 0:
        next_actions.append({"id": "training", "title": "Registrér træning", "detail": "Log et pas eller markér dagen som hvile.", "page": "traening"})
    if coverage["food_days"] < 3:
        next_actions.append({"id": "food", "title": "Skriv et måltid ned", "detail": "Registreret mad giver et bedre billede af dine vaner.", "page": "kost"})
    if not next_actions:
        next_actions.append({"id": "progress", "title": "Se din udvikling", "detail": "Sammenlign dine registreringer over tid.", "page": "udvikling"})
    next_actions = next_actions[:3]

    if not observations and not metrics:
        message = "Der er endnu ikke nok registreringer til et samlet ugeoverblik."
    else:
        message = "Overblikket beskriver registrerede data – ikke en diagnose eller en automatisk ændring af din plan."

    return {
        "status": "ready" if metrics else "insufficient_data",
        "period_days": 7,
        "from": start.isoformat(),
        "to": today.isoformat(),
        "coverage": coverage,
        "metrics": metrics,
        "observations": observations,
        "next_actions": next_actions,
        "message": message,
    }
