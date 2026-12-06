"""Serverens 'watchers' (push når appen er lukket) – samme sager som appens proaktive motor."""
from datetime import datetime, timezone

from app.services.brief import watch_findings

NOW = datetime(2026, 12, 6, 8, 0, tzinfo=timezone.utc)


def test_watch_findings_from_synced_business_data():
    customers = [{"id": "c1", "navn": "Hansen"}, {"id": "c2", "navn": "Byg ApS"}]
    employees = [{"id": "e1", "navn": "Mette"}]
    jobs = [
        {"id": "j1", "dato": "2026-12-07", "status": "planlagt", "medarbejder": ""},
        {"id": "j2", "dato": "2026-11-20", "status": "udført", "medarbejder": "e1"},
        {"id": "j3", "dato": "2026-12-01", "status": "planlagt", "medarbejder": ""},   # fortid → ikke "snart"
    ]
    invoices = [
        {"nr": 1001, "kunde": "c1", "dato": "2026-11-10", "status": "sendt", "linjer": [{"antal": 2, "pris": 400}]},
        {"nr": 1002, "kunde": "c2", "dato": "2026-12-04", "status": "sendt", "linjer": [{"antal": 1, "pris": 100}]},
    ]
    f = {x["id"].split(":")[0]: x for x in watch_findings(customers, employees, jobs, invoices, NOW)}
    assert set(f) == {"assign", "invmonth", "remind", "route"}
    assert f["assign"]["text"].startswith("1 besøg")
    assert f["invmonth"]["id"] == "invmonth:2026-11"
    assert "Hansen" in f["remind"]["text"] and "1.000 kr." in f["remind"]["text"] and "18 dage" in f["remind"]["text"]
    # ingen medarbejdere → ingen fordeling; ingen data → ingen sager
    assert not any(x["id"].startswith("assign") for x in watch_findings(customers, [], jobs, invoices, NOW))
    assert watch_findings([], [], [], [], NOW) == []
