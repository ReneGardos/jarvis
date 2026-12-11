"""System-overblikket: rene vurderinger."""
from datetime import datetime, timedelta, timezone

from app.services import syshealth as H

NOW = datetime(2026, 12, 11, 16, 0, tzinfo=timezone.utc)


def test_hjerteslag():
    assert H.heartbeat_status(None, NOW)["tone"] == "warn"
    ok = H.heartbeat_status({"at": (NOW - timedelta(minutes=12)).isoformat(), "errors": []}, NOW)
    assert ok == {"tone": "ok", "text": "Kørte for 12 min. siden", "at": (NOW - timedelta(minutes=12)).isoformat()}
    late = H.heartbeat_status({"at": (NOW - timedelta(minutes=95)).isoformat()}, NOW)
    assert late["tone"] == "bad" and "95 min." in late["text"]
    err = H.heartbeat_status({"at": NOW.isoformat(), "errors": ["planer"]}, NOW)
    assert err["tone"] == "warn" and "planer" in err["text"]
    assert H.heartbeat_status({"at": "ikke en dato"}, NOW)["tone"] == "warn"
    assert H.tick_errors({"reminders": "ok", "company": "fejl: TimeoutError", "plan_steps_run": [12, "fejl: X"], "automations_run": 2}) == ["agent-firmaet", "planer"]


def test_opgaver():
    r = lambda st, hb=0, fin=None: {"status": st, "heartbeat_at": NOW - timedelta(minutes=hb), "finished_at": fin}
    ok = H.jobs_status([r("running", 1), r("queued"), r("succeeded", fin=NOW - timedelta(hours=2)), r("waiting_approval")], NOW)
    assert ok["tone"] == "ok" and ok["text"] == "1 arbejder · 1 i kø · 1 færdige det seneste døgn" and ok["waiting"] == 1
    stale = H.jobs_status([r("running", 9)], NOW)
    assert stale["tone"] == "warn" and stale["stale"] == 1
    many = H.jobs_status([r("failed", fin=NOW - timedelta(hours=1))] * 4 + [r("succeeded", fin=NOW)], NOW)
    assert many["tone"] == "warn" and many["failed_24h"] == 4
    old = H.jobs_status([r("failed", fin=NOW - timedelta(days=3))] * 5, NOW)
    assert old["tone"] == "ok" and old["failed_24h"] == 0


def test_computere():
    assert H.devices_status([], NOW)["tone"] == "idle"
    d = H.devices_status([{"status": "active", "last_seen_at": NOW - timedelta(minutes=1), "name": "MacBook"},
                          {"status": "active", "last_seen_at": NOW - timedelta(hours=3), "name": "iMac"},
                          {"status": "revoked", "last_seen_at": NOW, "name": "Gammel"}], NOW)
    assert d == {"tone": "ok", "text": "1 af 2 online (MacBook)", "online": 1, "total": 2}
    off = H.devices_status([{"status": "active", "last_seen_at": None, "name": "MacBook"}], NOW)
    assert off["tone"] == "warn" and "tænd computeren" in off["text"]
