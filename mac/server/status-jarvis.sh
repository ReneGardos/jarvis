#!/usr/bin/env bash
# Viser tjenester, sundhed, arbejdere og kø – og de seneste hændelser fra loggen.
QUIET=1 source "$(dirname "$0")/common.sh"
echo "== Tjenester"
compose ps --format 'table {{.Service}}\t{{.State}}\t{{.Health}}' 2>/dev/null || echo "Docker kører ikke"
echo; echo "== API"
curl -fsS -m 5 http://127.0.0.1:8000/api/health 2>/dev/null || echo "Backend svarer ikke"
echo; echo "== Arbejdere og kø"
compose exec -T backend python - <<'PY' 2>/dev/null || echo "(kan ikke læse køen – kører backend?)"
import asyncio
from sqlalchemy import func, select
from app.db.models import InfraTask
from app.db.session import SessionLocal
from app.db.tenant import system_session
from app.infra.service import workers_status
async def main():
    for w in await workers_status():
        print(f"  {'online ' if w['online'] else 'OFFLINE'} {w['id']}  sidst {w['at'][:19]}")
    async with system_session(SessionLocal) as db:
        rows = (await db.execute(select(InfraTask.status, func.count()).group_by(InfraTask.status))).all()
    print("  " + ("  ".join(f"{s}={n}" for s, n in rows) or "ingen opgaver"))
asyncio.run(main())
PY
echo; echo "== Mac"
pmset -g 2>/dev/null | grep -E " sleep|autorestart|womp" || true
df -h "$JARVIS_ROOT" | tail -1
echo; echo "== Seneste hændelser ($LOG)"
tail -n 8 "$LOG" 2>/dev/null || true
