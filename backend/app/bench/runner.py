"""Kører benchmark-opgaverne gennem den rigtige opgavemotor og gemmer resultatet (sidste 20 kørsler pr. bruger)."""
from __future__ import annotations

import time
from datetime import datetime, timezone

from sqlalchemy import delete, select

from app.bench.suite import MEMORY_CODE, PREFIX, BenchTask, evaluate, summarize
from app.db.models import Job, Memory, Setting
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session

KEEP = 20


def _key(user_id: int) -> str:
    return f"bench:{user_id}"


async def run_one(user_id: int, task: BenchTask, *, timeout_s: int = 60) -> dict:
    from app.memory.service import memory_service
    from app.orchestration import service
    mem_id = None
    async with user_session(SessionLocal, user_id) as db:
        if task.needs == "memory":
            m = await memory_service.add(db, "fact", f"Brugerens benchmark-kode er {MEMORY_CODE}", importance=0.9,
                                         tags=["benchmark"], source="user")
            mem_id = m.id
        lim = await service.limits_for(db, task.agent)
        j = Job(goal=PREFIX + task.goal, agent=task.agent, timeout_s=min(lim.timeout_s, timeout_s),
                max_attempts=lim.max_attempts, qa=False, steps=[], log=[], pending_approvals=[], guidance=[],
                guidance_applied=0)
        db.add(j)
        await db.commit()
        job_id = j.id
    t0 = time.monotonic()
    err = ""
    try:
        job = await service.run_job(user_id, job_id)
        status, result, steps, attempts = job.status, job.result or "", job.steps or [], job.attempts or 0
        err = job.error or ""
    except Exception as e:  # noqa: BLE001
        status, result, steps, attempts, err = "failed", "", [], 0, f"{type(e).__name__}: {e}"[:300]
    seconds = round(time.monotonic() - t0, 1)
    ok, note = evaluate(task, status, result, steps)
    async with user_session(SessionLocal, user_id) as db:
        use = await service.job_usage(db, job_id)
        await db.execute(delete(Job).where(Job.id == job_id))         # testopgaven skal ikke fylde i Live/historikken
        if mem_id:
            await db.execute(delete(Memory).where(Memory.id == mem_id))
        await db.commit()
    return {"id": task.id, "category": task.category, "agent": task.agent, "ok": ok, "note": note or err[:200],
            "status": status, "seconds": seconds, "attempts": attempts, "calls": use["calls"],
            "tokens": use["tokens_in"] + use["tokens_out"], "cost_dkk": use["cost_dkk"], "models": use["models"],
            "answer": result[:400]}


async def save(user_id: int, rows: list[dict], label: str = "") -> dict:
    run = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "label": label[:60],
           "summary": summarize(rows), "results": rows}
    async with system_session(SessionLocal) as db:
        s = await db.get(Setting, _key(user_id))
        hist = list((s.value or {}).get("runs", [])) if s else []
        hist = [run, *hist][:KEEP]
        if s:
            s.value = {"runs": hist}
        else:
            db.add(Setting(key=_key(user_id), value={"runs": hist}))
        await db.commit()
    return run


async def history(user_id: int) -> list[dict]:
    async with system_session(SessionLocal) as db:
        s = await db.scalar(select(Setting).where(Setting.key == _key(user_id)))
        return list((s.value or {}).get("runs", [])) if s else []
