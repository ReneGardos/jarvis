"""ENGINE SIX – Mac Server & Cloud Engine: health, resources, local models, backups and periodic jobs.

The Mac is the primary server (docker-compose + launchd, see mac/server/ and docs/MAC_SERVER.md). Free cloud services
are only used for what they genuinely do: GitHub Actions for bounded scheduled jobs/CI (the existing cron-tick
workflow), GitHub Pages for the static app. No always-on free cloud compute is assumed; heavy kinds are `local_only`
and simply wait in the queue while the Mac is away, then resume.
"""
from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

from app.infra import monitor
from app.infra import runtime as R
from app.infra.registry import TaskContext, handler


async def service_checks() -> dict:
    """HealthMonitor: database, Ollama, Qdrant – each checked for real, independently."""
    import httpx
    from sqlalchemy import text

    from app.core.config import get_settings
    from app.db.session import SessionLocal
    s = get_settings()
    out: dict = {}
    t = time.monotonic()
    try:
        async with SessionLocal() as db:
            await db.execute(text("select 1"))
        out["database"] = {"ok": True, "ms": round((time.monotonic() - t) * 1000)}
    except Exception as e:  # noqa: BLE001
        out["database"] = {"ok": False, "error": type(e).__name__}
    async with httpx.AsyncClient(timeout=3) as c:
        try:
            r = await c.get(f"{s.ollama_url}/api/tags")
            models = [m.get("name") for m in (r.json().get("models") or [])] if r.status_code == 200 else []
            out["ollama"] = {"ok": r.status_code == 200, "models": models}
        except Exception as e:  # noqa: BLE001
            out["ollama"] = {"ok": False, "error": type(e).__name__, "models": []}
        try:
            r = await c.get(f"{s.qdrant_url}/collections", headers={"api-key": s.qdrant_api_key})
            out["qdrant"] = {"ok": r.status_code == 200}
        except Exception as e:  # noqa: BLE001
            out["qdrant"] = {"ok": False, "error": type(e).__name__}
    return out


def model_table(models: list[str], snap: dict) -> list[dict]:
    """Which installed local models fit in RAM right now (hardware-aware model choice)."""
    out = []
    for m in models:
        ok, why = monitor.model_fits(snap, m)
        out.append({"model": m, "ram_gb": monitor.model_ram_gb(m), "fits_now": ok, "note": why})
    return out


@handler("cloud.health", worker="cloud", risk=R.LOW, description="Tjek serverens sundhed og ressourcer", timeout_s=60)
async def health(ctx: TaskContext) -> dict:
    snap = monitor.snapshot().as_dict()
    svc = await service_checks()
    return {"resources": snap, "services": svc, "models": model_table(svc.get("ollama", {}).get("models", []), snap)}


@handler("cloud.backup", worker="cloud", risk=R.MEDIUM, description="Krypteret backup af databasen", timeout_s=900, max_attempts=2,
         local_only=True)
async def backup(ctx: TaskContext) -> dict:
    from app.services.backup import run_backup
    try:
        return await run_backup()
    except FileNotFoundError as e:
        raise R.Unsupported("pg_dump mangler på denne maskine – kør backup i Docker (./mac/server/backup-jarvis.sh)") from e


# ------------------------------------------------------------------ Scheduler: periodic infra jobs (idempotent per period)
_last_periodic = 0.0


async def periodic(now: datetime | None = None) -> dict:
    """Called from the infra drain at most once a minute. Uses idempotency keys per period, so several workers or a
    restart never create duplicates."""
    global _last_periodic
    if time.monotonic() - _last_periodic < 60:
        return {"skipped": True}
    _last_periodic = time.monotonic()
    from sqlalchemy import select

    from app.db.models import GoogleProperty
    from app.db.session import SessionLocal
    from app.db.tenant import system_session, user_session
    from app.infra.service import enqueue
    now = now or datetime.now(timezone.utc)
    week = now.strftime("%G-W%V")
    made = 0
    async with system_session(SessionLocal) as db:
        props = (await db.execute(select(GoogleProperty.id, GoogleProperty.user_id, GoogleProperty.last_sync_at)
                                  .where(GoogleProperty.active.is_(True)))).all()
    # Telefoner findes af sig selv: hvert 10. minut spørger brugerens computere, hvilke Android-telefoner de ser.
    from app.db.models import Device
    from app.services import devices as dv
    async with system_session(SessionLocal) as db:
        devs = (await db.execute(select(Device.user_id, Device.capabilities, Device.last_seen_at)
                                 .where(Device.status == "active", Device.platform.notin_(("ios", "android", "cloud"))))).all()
    slot = now.strftime("%Y%m%d%H") + str(now.minute // 10)
    for uid in sorted({u for u, caps, seen in devs if "android_discover" in (caps or []) and dv.is_online(seen, now)}):
        async with user_session(SessionLocal, uid) as db:
            _, created = await enqueue(db, uid, "phone.android.discover", {}, idempotency_key=f"adisc-{slot}", title="Find telefoner")
            made += int(created)
    for pid, uid, last in props:
        if last and now - last < timedelta(days=7):
            continue
        async with user_session(SessionLocal, uid) as db:
            _, created = await enqueue(db, uid, "google.sync", {"property_id": pid, "notify": True, "week": week},
                                       idempotency_key=f"gsync-{pid}-{week}", title="Ugentlig Google-rapport")
            made += int(created)
    return {"enqueued": made}
