"""Trin 9: serverless-hjerteslag – hvornår en automation er forfalden, og at endpointet kræver hemmeligheden."""
import os
from datetime import datetime, timedelta, timezone

import pytest

pytest.importorskip("apscheduler")
pytest.importorskip("fastapi")

from app.services.automation import is_due  # noqa: E402

NOW = datetime(2026, 12, 4, 7, 5, tzinfo=timezone.utc)   # 08:05 i København


def test_is_due_catches_up_once_and_respects_last_run():
    daily8 = "0 8 * * *"                                   # kl. 08:00 dansk tid
    assert is_due(daily8, NOW - timedelta(days=1), None, NOW)                       # i går → i dag kl. 8 er passeret
    assert not is_due(daily8, NOW - timedelta(minutes=4), None, NOW)                # kørte kl. 08:01
    assert not is_due(daily8, None, NOW - timedelta(minutes=2), NOW)                # oprettet efter kl. 8
    assert is_due("*/15 * * * *", NOW - timedelta(minutes=20), None, NOW)
    assert not is_due("not a cron", None, None, NOW)


def test_to_uafhaengige_noegler_og_ingen_svage(monkeypatch):
    from app.api.routes import cron
    from app.core import config
    s = config.get_settings()
    monkeypatch.setattr(s, "cron_secret", "a" * 40)
    monkeypatch.setattr(s, "cron_secret_clock", "b" * 40)
    assert cron._authorized("Bearer " + "a" * 40) and cron._authorized("Bearer " + "b" * 40)
    assert not cron._authorized("Bearer " + "c" * 40) and not cron._authorized(None) and not cron._authorized("Bearer ")
    monkeypatch.setattr(s, "cron_secret_clock", "kort")                    # for svag → tæller ikke
    assert not cron._authorized("Bearer kort") and cron._authorized("Bearer " + "a" * 40)
    monkeypatch.setattr(s, "cron_secret", "")
    monkeypatch.setattr(s, "cron_secret_clock", "")
    assert not cron._authorized("Bearer ") and not cron._authorized(None)


if os.environ.get("TEST_DATABASE_URL"):
    from test_tenant_api import client, run, users  # noqa: E402,F401,F811
    from app.core import config

    def test_tick_requires_strong_secret_and_runs_due_automations(users, monkeypatch):
        _, a, _ = users

        async def scenario():
            async with client() as c:
                monkeypatch.setattr(config.get_settings(), "cron_secret", "")
                assert (await c.get("/api/cron/tick")).status_code == 401            # slået fra uden hemmelighed
                monkeypatch.setattr(config.get_settings(), "cron_secret", "kort")
                assert (await c.get("/api/cron/tick", headers={"Authorization": "Bearer kort"})).status_code == 401
                secret = "s" * 40
                monkeypatch.setattr(config.get_settings(), "cron_secret", secret)
                assert (await c.get("/api/cron/tick", headers={"Authorization": "Bearer forkert"})).status_code == 401
                # A's automation (hvert minut) er forfalden
                r = await c.post("/api/automations", json={"name": "Husk vand", "kind": "notify", "cron": "* * * * *",
                                                           "config": {"message": "Drik vand", "channels": ["dashboard"]}}, headers=a)
                assert r.status_code == 200, r.text
                from sqlalchemy import update
                from app.db.models import Automation
                from app.db.session import SessionLocal
                from app.db.tenant import system_session
                async with system_session(SessionLocal) as db:
                    await db.execute(update(Automation).values(created_at=datetime.now(timezone.utc) - timedelta(minutes=5)))
                    await db.commit()
                out = (await c.post("/api/cron/tick", headers={"Authorization": f"Bearer {secret}"})).json()
                assert out["automations_due"] == 1 and out["automations_run"] == 1 and out["skipped"] is False
                notes = (await c.get("/api/notifications", headers=a)).json()
                assert any("Drik vand" in (n.get("body") or "") for n in notes)
                # Lige kørt → ikke forfalden igen inden for samme minut
                again = (await c.post("/api/cron/tick", headers={"Authorization": f"Bearer {secret}"})).json()
                assert again["automations_run"] == 0
        run(scenario())
