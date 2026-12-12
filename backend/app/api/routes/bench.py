"""Benchmark (master-prompt §15): kør faste opgaver gennem de rigtige agenter og se succesrate, tid, gendannelse og pris."""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.deps import current_user, require_role
from app.bench import runner
from app.bench.suite import TASKS, select_tasks, summarize
from app.db.models import User

router = APIRouter(prefix="/api", tags=["benchmark"], dependencies=[Depends(require_role("super_admin"))])
BUDGET_S = 230          # Vercel stopper en kørsel efter ca. 5 min. – resten markeres som sprunget over


class RunIn(BaseModel):
    tasks: list[str] = Field(default_factory=list, max_length=20)
    full: bool = False
    label: str = Field(default="", max_length=60)


@router.get("/bench")
async def bench_overview(user: User = Depends(current_user)):
    return {"tasks": [{"id": t.id, "category": t.category, "agent": t.agent, "goal": t.goal, "quick": t.quick}
                      for t in TASKS],
            "runs": await runner.history(user.id)}


@router.post("/bench/run")
async def bench_run(body: RunIn, user: User = Depends(current_user)):
    chosen = select_tasks(body.tasks or None, full=body.full)
    if not chosen:
        raise HTTPException(400, "Ingen kendte opgaver valgt")
    start, rows = time.monotonic(), []
    for t in chosen:
        left = BUDGET_S - (time.monotonic() - start)
        if left < 25:
            rows.append({"id": t.id, "category": t.category, "agent": t.agent, "ok": False, "status": "skipped",
                         "note": "sprunget over – serverens tidsgrænse", "seconds": 0, "attempts": 0, "calls": 0,
                         "tokens": 0, "cost_dkk": 0.0, "models": [], "answer": ""})
            continue
        rows.append(await runner.run_one(user.id, t, timeout_s=int(min(60, left - 10))))
    run = await runner.save(user.id, rows, body.label)
    return {**run, "summary": summarize(rows)}
