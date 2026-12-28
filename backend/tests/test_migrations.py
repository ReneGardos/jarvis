"""Migrationer mod rigtig Postgres: ny database, samtidige opstarter og opgradering af en 1.0-database med data."""
import asyncio
import os
import subprocess
import sys
from pathlib import Path

import pytest

pytest.importorskip("sqlalchemy")
pytest.importorskip("alembic")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import text  # noqa: E402
from sqlalchemy.ext.asyncio import create_async_engine  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.migrate import run_migrations  # noqa: E402

OWNED = ["approvals", "conversations", "messages", "memories", "projects", "tasks", "calendar_events", "documents",
         "research_items", "usage", "automations", "automation_runs", "notifications"]


def sql(*stmts, fetch=False):
    async def go():
        eng = create_async_engine(get_settings().database_url)
        out = []
        async with eng.begin() as c:
            for s in stmts:
                r = await c.execute(text(s))
                if fetch:
                    out.append(r.fetchall())
        await eng.dispose()
        return out
    return asyncio.run(go())


def wipe():
    sql("DROP SCHEMA public CASCADE", "CREATE SCHEMA public")


def columns(table):
    return {r[0] for r in sql(f"SELECT column_name FROM information_schema.columns WHERE table_name = '{table}'", fetch=True)[0]}


def test_fresh_database_and_idempotent_rerun():
    wipe()
    run_migrations()
    run_migrations()  # anden kørsel må ikke fejle
    assert sql("SELECT version_num FROM alembic_version", fetch=True)[0][0][0] == "0028"
    for t in OWNED:
        assert "user_id" in columns(t), t
    assert {"role", "status", "org_id"} <= columns("users")
    assert "name" in columns("assistants")
    assert {"status", "heartbeat_at", "cancel_requested"} <= columns("jobs")
    assert "max_steps" in columns("agent_settings")
    assert {"embedding", "embed_model"} <= columns("memories")
    assert {"stable_id", "bridge_id", "permission_level", "online"} <= columns("network_devices")
    assert {"level", "approval", "idempotency_key", "expires_at", "network_device_id", "control", "progress"} <= columns("device_actions")
    assert {"status", "controller", "device_seen_at"} <= columns("remote_sessions")
    assert {"code_hash", "secret_hash", "session_id", "seen_at"} <= columns("tv_links") and {"link_id", "dest", "body"} <= columns("tv_msgs")
    assert {"key", "fingerprint", "snooze_until", "data"} <= columns("recommendations") and "auto" in columns("assistant_skills")
    assert "definition" in columns("assistant_skill_versions") and {"event_key", "reasons"} <= columns("skill_executions")
    assert {"settings", "network", "last_scan_at"} <= columns("devices")


def test_concurrent_cold_starts_migrate_safely():
    """Tre samtidige opstarter som SEPARATE processer (som serverless-instanser). Alembics context/op er
    procesglobale, så tråde i samme proces ville ikke afspejle virkeligheden."""
    wipe()
    backend = Path(__file__).resolve().parents[1]
    code = "from app.db.migrate import run_migrations; run_migrations()"
    procs = [subprocess.Popen([sys.executable, "-c", code], cwd=backend, env=os.environ.copy(),
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for _ in range(3)]
    results = [(p.wait(timeout=180), p.stdout.read().decode()[-2000:]) for p in procs]
    assert all(rc == 0 for rc, _ in results), results
    assert sql("SELECT version_num FROM alembic_version", fetch=True)[0][0][0] == "0028"


def test_concurrent_first_start_creates_exactly_one_owner():
    """Flere instanser starter samtidig på en tom database: præcis én ejer, ingen instans vælter."""
    wipe()
    run_migrations()
    backend = Path(__file__).resolve().parents[1]
    code = ("import asyncio; from app.core.config import get_settings; from app.db.bootstrap import bootstrap; "
            "asyncio.run(bootstrap(get_settings()))")
    procs = [subprocess.Popen([sys.executable, "-c", code], cwd=backend, env=os.environ.copy(),
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for _ in range(4)]
    results = [(p.wait(timeout=180), p.stdout.read().decode()[-1500:]) for p in procs]
    assert all(rc == 0 for rc, _ in results), results
    assert sql("SELECT count(*) FROM users", fetch=True)[0] == [(1,)]
    assert sql("SELECT count(*) FROM assistants", fetch=True)[0] == [(1,)]
    wipe()


def test_upgrade_from_1_0_assigns_existing_data_to_owner():
    wipe()
    run_migrations()
    # Simulér en 1.0-database: fjern alt 3.0 tilføjede og stil versionen tilbage til 0001
    stmts = ["DROP TABLE assistants", "DROP TABLE auth_tokens",
             "ALTER TABLE calendar_events DROP CONSTRAINT uq_event_user_uid",
             "ALTER TABLE audit_log DROP COLUMN user_id"]
    stmts += [f"ALTER TABLE {t} DROP COLUMN user_id" for t in OWNED]
    stmts += ["ALTER TABLE users DROP COLUMN org_id", "DROP TABLE organizations",
              *[f"ALTER TABLE users DROP COLUMN {c}" for c in ("role", "status", "email_verified_at", "timezone",
                                                                "avatar_url", "preferences")],
              "ALTER TABLE calendar_events ADD CONSTRAINT uq_event_uid UNIQUE (uid)",
              "UPDATE alembic_version SET version_num = '0001'",
              # 1.0-data
              "INSERT INTO users (email, password_hash, display_name, language, failed_logins) VALUES ('rene@x.dk', 'h', 'René', 'da', 0)",
              "INSERT INTO tasks (title, notes, status, priority, reminded) VALUES ('Gammel opgave', '', 'todo', 2, false)",
              "INSERT INTO conversations (title, agent, summary, archived) VALUES ('Gammel samtale', 'main', '', false)"]
    sql(*stmts)
    assert "user_id" not in columns("tasks")

    run_migrations()

    (owner,), = sql("SELECT id FROM users WHERE email = 'rene@x.dk'", fetch=True)[0]
    assert sql("SELECT role, email_verified_at IS NOT NULL FROM users", fetch=True)[0] == [("super_admin", True)]
    assert sql("SELECT user_id FROM tasks", fetch=True)[0] == [(owner,)]
    assert sql("SELECT user_id FROM conversations", fetch=True)[0] == [(owner,)]
    assert sql("SELECT name FROM assistants WHERE user_id = %d" % owner, fetch=True)[0] == [("Jarvis",)]
    nullable = sql("SELECT is_nullable FROM information_schema.columns WHERE table_name='tasks' AND column_name='user_id'", fetch=True)[0]
    assert nullable == [("NO",)]
    uqs = {r[0] for r in sql("SELECT conname FROM pg_constraint WHERE conrelid = 'calendar_events'::regclass AND contype = 'u'", fetch=True)[0]}
    assert uqs == {"uq_event_user_uid"}
    wipe()  # efterlad en tom database til de næste tests
