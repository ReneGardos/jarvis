"""Shared runtime – the database side: TaskManager, TaskQueue, WorkerManager, JobCheckpointManager, RetryManager,
RecoveryManager, ApprovalManager and HealthMonitor in one small module on the existing Postgres.

* Queue = rows in infra_tasks. Claiming uses `FOR UPDATE SKIP LOCKED` on Postgres, so several workers (the Mac
  launchd worker, the API process, a cron tick) never take the same task.
* Every attempt is appended to `history`; progress is stored in `checkpoint` and survives crashes.
* A worker that dies leaves a stale heartbeat → `recover_stale()` re-queues the task (or fails it when attempts are used).
* HIGH-risk tasks create a normal `Approval` row (agent = "infra:<worker>") – the same approval inbox as the agents.
"""
from __future__ import annotations

import asyncio
import logging
import os
import socket
import time
from datetime import datetime, timezone

from sqlalchemy import or_, select

from app.db.models import Approval, InfraTask, Setting
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session
from app.infra import runtime as R
from app.infra import zerocost
from app.infra.registry import CancelledByUser, TaskContext, get

log = logging.getLogger("jarvis.infra")
WORKER_ID = f"{socket.gethostname()[:40]}:{os.getpid()}"
HEARTBEAT_EVERY_S = 20
_ME: dict = {"workers": None, "serverless": False}       # what this process drains (for worker health during long tasks)
MAX_HISTORY = 30


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() if d else None


def public(t: InfraTask) -> dict:
    return {"id": t.id, "kind": t.kind, "worker": t.worker, "title": t.title, "status": t.status, "risk": t.risk,
            "risk_name": R.RISK_NAME.get(t.risk, str(t.risk)), "payload": t.payload, "result": t.result, "error": t.error,
            "error_kind": t.error_kind, "attempts": t.attempts, "max_attempts": t.max_attempts, "run_after": _iso(t.run_after),
            "checkpoint": t.checkpoint or {}, "history": t.history or [], "approval_id": t.approval_id,
            "created_at": _iso(t.created_at), "updated_at": _iso(t.updated_at), "started_at": _iso(t.started_at),
            "finished_at": _iso(t.finished_at), "heartbeat_at": _iso(t.heartbeat_at)}


def _move(t: InfraTask, dst: str) -> None:
    R.check_transition(t.status, dst)
    t.status = dst


def _hist(t: InfraTask, entry: dict) -> None:
    t.history = (list(t.history or []) + [entry])[-MAX_HISTORY:]


# ------------------------------------------------------------------ TaskManager
async def enqueue(db, user_id: int, kind: str, payload: dict | None = None, *, title: str = "", idempotency_key: str = "",
                  run_after: datetime | None = None, approved: bool = False, user_policy: dict | None = None) -> tuple[InfraTask, bool]:
    """Create (or find) a task. Returns (task, created). Same idempotency key → the existing task, never a duplicate.
    `db` must be a session scoped to `user_id` (or a system session)."""
    spec = get(kind)
    payload = dict(payload or {})
    if spec.validate:
        payload = spec.validate(payload)
    for svc in spec.services:
        zerocost.require(svc)
    key = R.idempotency_key(kind, payload, idempotency_key)
    existing = await db.scalar(select(InfraTask).where(InfraTask.user_id == user_id, InfraTask.idempotency_key == key))
    if existing:
        return existing, False
    trusted = bool(spec.trusted and spec.trusted(user_policy or {}, payload))
    t = InfraTask(user_id=user_id, kind=kind, worker=spec.worker, title=(title or spec.description)[:200], status=R.CREATED,
                  risk=spec.risk, payload=payload, idempotency_key=key, max_attempts=spec.max_attempts, run_after=run_after,
                  checkpoint={}, history=[], approved=approved or trusted)
    db.add(t)
    await db.flush()
    if R.needs_approval(spec.risk, trusted=t.approved):
        a = Approval(user_id=user_id, agent=f"infra:{spec.worker}", tool=kind, args={"task_id": t.id, **_short(payload)},
                     risk=spec.risk, reason="Høj risiko – kræver dit ja", summary=f"{t.title}"[:1000])
        db.add(a)
        await db.flush()
        t.approval_id = a.id
        _move(t, R.WAITING_APPROVAL)
    else:
        _move(t, R.QUEUED)
    await db.commit()
    await _audit(db, user_id, "infra.enqueue", f"#{t.id} {kind}", t.status)
    await db.refresh(t)                       # updated_at is set by the database (onupdate) – load it, no lazy IO later
    if t.status == R.WAITING_APPROVAL:
        await _notify(user_id, "Jarvis beder om godkendelse", t.title, level="warning")
    return t, True


def _short(payload: dict) -> dict:
    """Approval args shown in the app: no huge blobs, no secrets."""
    out = {}
    for k, v in list(payload.items())[:12]:
        if any(s in k.lower() for s in ("token", "secret", "password", "cookie")):
            continue
        out[k] = v if isinstance(v, (int, float, bool)) or v is None else str(v)[:300]
    return out


async def approve_from_approval(db, approval: Approval) -> dict:
    """Called by the existing approval endpoint (services/assistant.execute_approval) for agent='infra:*'."""
    t = await db.get(InfraTask, int((approval.args or {}).get("task_id") or 0))
    if not t or t.approval_id != approval.id:
        approval.status = "failed"
        approval.result = {"ok": False, "error": "Opgaven findes ikke længere"}
        await db.commit()
        return approval.result
    if t.status == R.WAITING_APPROVAL:
        t.approved = True
        _move(t, R.QUEUED)
        t.run_after = None
    approval.status = "executed"
    approval.result = {"ok": True, "task_id": t.id, "status": t.status, "note": "Godkendt – opgaven er sat i kø"}
    approval.decided_at = _now()
    await db.commit()
    return approval.result


async def reject_from_approval(db, approval: Approval) -> None:
    t = await db.get(InfraTask, int((approval.args or {}).get("task_id") or 0))
    if t and t.approval_id == approval.id and t.status == R.WAITING_APPROVAL:
        _move(t, R.CANCELLED)
        t.finished_at = _now()
        t.error = "Afvist af brugeren"
        await db.commit()


async def control(db, t: InfraTask, action: str) -> InfraTask:
    """User control: cancel / pause / resume / retry. Raises InvalidTransition for impossible moves."""
    if action == "cancel":
        if t.status in R.TERMINAL:
            raise R.InvalidTransition("Opgaven er allerede afsluttet")
        if t.status == R.RUNNING:
            t.cancel_requested = True          # the running worker stops at its next checkpoint
        else:
            _move(t, R.CANCELLED)
            t.finished_at = _now()
        if t.approval_id:                     # keep the approval inbox honest: a cancelled task no longer waits for anyone
            a = await db.get(Approval, t.approval_id)
            if a and a.status == "pending":
                a.status, a.decided_at = "rejected", _now()
    elif action == "pause":
        if t.status == R.RUNNING:
            raise R.InvalidTransition("En kørende opgave kan ikke sættes på pause – annullér den eller vent")
        _move(t, R.PAUSED)
    elif action == "resume":
        if t.status != R.PAUSED:
            raise R.InvalidTransition("Opgaven er ikke på pause")
        _move(t, R.QUEUED)
    elif action == "retry":
        if t.status not in (R.FAILED, R.CANCELLED):
            raise R.InvalidTransition("Kun fejlede eller annullerede opgaver kan prøves igen")
        if t.error_kind == "uncertain":
            raise R.InvalidTransition("Det er uvist, om handlingen allerede er sket. Tjek selv først, og opret derefter en ny opgave.")
        _move(t, R.QUEUED)
        t.attempts, t.error, t.error_kind, t.cancel_requested, t.run_after = 0, "", "", False, None
    else:
        raise ValueError("Ukendt handling")
    await db.commit()
    await _audit(db, t.user_id, f"infra.{action}", f"#{t.id} {t.kind}", t.status)
    await db.refresh(t)
    return t


# ------------------------------------------------------------------ TaskQueue / WorkerManager
async def claim(workers: tuple[str, ...] | None = None, *, allow_local_only: bool = True) -> InfraTask | None:
    """Take the oldest runnable task. Skips kinds that need the Mac when running serverless."""
    from app.infra.registry import all_specs
    kinds = [s.kind for s in all_specs() if (workers is None or s.worker in workers) and (allow_local_only or not s.local_only)]
    if not kinds:
        return None
    async with system_session(SessionLocal) as db:
        now = _now()
        q = (select(InfraTask).where(InfraTask.status.in_((R.QUEUED, R.RETRYING)), InfraTask.kind.in_(kinds),
                                     or_(InfraTask.run_after.is_(None), InfraTask.run_after <= now))
             .order_by(InfraTask.id).limit(1))
        if db.bind.dialect.name == "postgresql":
            q = q.with_for_update(skip_locked=True)
        t = await db.scalar(q)
        if not t:
            return None
        _move(t, R.RUNNING)
        t.attempts += 1
        t.locked_by, t.heartbeat_at, t.started_at = WORKER_ID, now, t.started_at or now
        _hist(t, R.Execution(attempt=t.attempts, started=now.isoformat()).as_dict())
        await db.commit()
        return t


async def claim_id(task_id: int) -> bool:
    """Claim one specific queued task (used to run it right away inside a request)."""
    async with system_session(SessionLocal) as db:
        q = select(InfraTask).where(InfraTask.id == task_id, InfraTask.status.in_((R.QUEUED, R.RETRYING)))
        if db.bind.dialect.name == "postgresql":
            q = q.with_for_update(skip_locked=True)
        t = await db.scalar(q)
        if not t:
            return False
        now = _now()
        _move(t, R.RUNNING)
        t.attempts += 1
        t.locked_by, t.heartbeat_at, t.started_at, t.run_after = WORKER_ID, now, t.started_at or now, None
        _hist(t, R.Execution(attempt=t.attempts, started=now.isoformat()).as_dict())
        await db.commit()
        return True


async def run_now(user_id: int, kind: str, payload: dict, *, title: str = "", key: str = "") -> dict:
    """Do the job now, in this request, through the same durable runtime (history, retries, errors) – no worker or Mac
    needed. Only for kinds that can run on the server (not local_only). Returns the task as public()."""
    spec = get(kind)
    if spec.local_only:
        raise R.Unsupported(f"{kind} kræver Jarvis til Mac")
    async with system_session(SessionLocal) as db:
        t, _ = await enqueue(db, user_id, kind, payload, title=title, idempotency_key=key or f"now-{time.time_ns()}")
        await db.commit()
        tid = t.id
    if await claim_id(tid):
        await run(tid)
    async with system_session(SessionLocal) as db:
        return public(await db.get(InfraTask, tid))


async def run(task_id: int) -> str:
    """Run one claimed task to its next resting state. Returns the new status."""
    async with system_session(SessionLocal) as db:
        t = await db.get(InfraTask, task_id)
        if not t or t.status != R.RUNNING:
            return t.status if t else "missing"
        spec = get(t.kind)
        user_id, attempt = t.user_id, t.attempts

    async def save(cp: dict) -> None:
        async with system_session(SessionLocal) as s:
            row = await s.get(InfraTask, task_id)
            if row:
                row.checkpoint, row.heartbeat_at = cp, _now()
                await s.commit()

    async def cancelled() -> bool:
        async with system_session(SessionLocal) as s:
            row = await s.get(InfraTask, task_id)
            return bool(row and row.cancel_requested)

    ctx = TaskContext(task_id=task_id, user_id=user_id, kind=t.kind, payload=dict(t.payload or {}), checkpoint=dict(t.checkpoint or {}),
                      attempt=attempt, approved=bool(t.approved), _save=save, _cancelled=cancelled)
    beat = asyncio.create_task(_heartbeat(task_id))
    outcome, result, exc = "completed", None, None
    try:
        for svc in spec.services:
            zerocost.require(svc)
        result = await asyncio.wait_for(spec.fn(ctx), timeout=spec.timeout_s)
    except CancelledByUser:
        outcome = "cancelled"
    except R.NeedsApproval as e:
        outcome, exc = "waiting_approval", e
    except asyncio.TimeoutError as e:
        outcome, exc = "error", R.TaskError(f"Tidsgrænsen på {spec.timeout_s} s blev nået")
        exc.__cause__ = e
    except Exception as e:  # noqa: BLE001 – every failure is recorded on the task, never swallowed
        outcome, exc = "error", e
    finally:
        beat.cancel()
    return await _finish(task_id, spec, ctx, outcome, result, exc)


async def _finish(task_id: int, spec, ctx: TaskContext, outcome: str, result, exc) -> str:
    async with system_session(SessionLocal) as db:
        t = await db.get(InfraTask, task_id)
        now = _now()
        hist = list(t.history or [])
        last = dict(hist[-1]) if hist else {"attempt": t.attempts, "started": now.isoformat()}
        last["finished"] = now.isoformat()
        t.checkpoint = ctx.checkpoint
        t.locked_by, t.heartbeat_at = "", now
        notify = None
        if outcome == "completed":
            _move(t, R.COMPLETED)
            t.result = result if isinstance(result, dict) else {"value": result}
            if ctx._log:
                t.result = {**t.result, "log": ctx._log[-20:]}
            t.error, t.error_kind, t.finished_at = "", "", now
            last["outcome"] = R.COMPLETED
            if ctx.payload.get("notify"):
                notify = ("Opgave færdig", t.title, "info")
        elif outcome == "cancelled":
            _move(t, R.CANCELLED)
            t.finished_at, t.error = now, "Annulleret af brugeren"
            last["outcome"] = R.CANCELLED
        elif outcome == "waiting_approval":
            a = Approval(user_id=t.user_id, agent=f"infra:{t.worker}", tool=t.kind, args={"task_id": t.id, **(exc.details or {})},
                         risk=R.HIGH, reason="Næste trin har høj risiko", summary=exc.summary[:1000])
            db.add(a)
            await db.flush()
            t.approval_id, t.approved = a.id, False
            _move(t, R.WAITING_APPROVAL)
            last["outcome"] = R.WAITING_APPROVAL
            notify = ("Jarvis beder om godkendelse", exc.summary, "warning")
        else:
            kind, retryable = R.classify_exception(exc)
            t.error, t.error_kind = R.public_error(exc), kind
            last["error"] = t.error
            if R.should_retry(t.attempts, t.max_attempts, retryable):
                _move(t, R.RETRYING)
                t.run_after = R.next_run(t.attempts, now)
                last["outcome"] = R.RETRYING
            else:
                _move(t, R.FAILED)
                t.finished_at = now
                last["outcome"] = R.FAILED
                notify = ("Opgave fejlede" if kind != "uncertain" else "Tjek venligst: uvist om handlingen skete", f"{t.title}: {t.error}", "error")
        hist[-1:] = [R.Execution(**{k: last.get(k, "") for k in ("attempt", "started", "finished", "outcome", "error")}).as_dict()]
        t.history = hist[-MAX_HISTORY:]
        await db.commit()
        status, uid = t.status, t.user_id
        if outcome == "error":
            log.warning("infra task #%s %s → %s (%s)", t.id, t.kind, status, t.error_kind)
    if notify:
        await _notify(uid, *notify)
    return status


async def _heartbeat(task_id: int) -> None:
    try:
        while True:
            await asyncio.sleep(HEARTBEAT_EVERY_S)
            async with system_session(SessionLocal) as s:
                row = await s.get(InfraTask, task_id)
                if not row or row.status != R.RUNNING:
                    return
                row.heartbeat_at = _now()
                await s.commit()
            await _register_worker(_ME["workers"], _ME["serverless"])
    except asyncio.CancelledError:
        return
    except Exception as e:  # noqa: BLE001
        log.warning("heartbeat failed for #%s: %s", task_id, e)


# ------------------------------------------------------------------ RecoveryManager
async def recover_stale(now: datetime | None = None) -> int:
    """Tasks whose worker died (Mac restart, crash, kill -9): re-queue with checkpoint kept, or fail when attempts are used."""
    now = now or _now()
    n = 0
    users: dict[int, int] = {}
    async with system_session(SessionLocal) as db:
        rows = (await db.scalars(select(InfraTask).where(InfraTask.status == R.RUNNING))).all()
        for t in rows:
            if not R.is_stale(t.heartbeat_at, now):
                continue
            hist = list(t.history or [])
            if hist:
                hist[-1] = {**hist[-1], "finished": now.isoformat(), "outcome": "crashed"}
            t.history = hist
            t.locked_by = ""
            if t.cancel_requested:
                _move(t, R.CANCELLED)
                t.finished_at = now
            elif t.attempts >= t.max_attempts:
                _move(t, R.FAILED)
                t.error, t.error_kind, t.finished_at = "Arbejderen stoppede midt i opgaven flere gange", "crashed", now
            else:
                _move(t, R.QUEUED)
            n += 1
            users[t.user_id] = users.get(t.user_id, 0) + 1
        await db.commit()
    for uid, k in users.items():           # tell the user about work that was interrupted (Mac asleep, restart, crash)
        await _notify(uid, "Afbrudte opgaver genoptages", f"{k} opgave(r) blev afbrudt og fortsætter nu fra seneste checkpoint.")
    return n


# ------------------------------------------------------------------ drain (called by scheduler / cron tick / launchd worker)
async def drain(budget_s: float = 30.0, *, workers: tuple[str, ...] | None = None, max_tasks: int = 20) -> dict:
    from app.core.config import get_settings
    serverless = get_settings().serverless
    started = time.monotonic()
    out = {"worker": WORKER_ID, "recovered": 0, "ran": [], "serverless": serverless}
    _ME.update(workers=workers, serverless=serverless)
    await _register_worker(workers, serverless)
    try:
        out["recovered"] = await recover_stale()
    except Exception as e:  # noqa: BLE001
        out["recovered"] = f"fejl: {type(e).__name__}"
    try:
        from app.infra.engines.cloud import periodic
        out["periodic"] = await periodic()
    except Exception as e:  # noqa: BLE001
        out["periodic"] = f"fejl: {type(e).__name__}"
    while time.monotonic() - started < budget_s and len(out["ran"]) < max_tasks:
        t = await claim(workers, allow_local_only=not serverless)
        if not t:
            break
        status = await run(t.id)
        out["ran"].append({"id": t.id, "kind": t.kind, "status": status})
        await _register_worker(workers, serverless)
    return out


async def _register_worker(workers, serverless: bool) -> None:
    """WorkerManager health: every drain records that this worker is alive (shown in the Infrastructure Center)."""
    try:
        async with system_session(SessionLocal) as db:
            row = await db.get(Setting, "infra_workers")
            val = dict(row.value) if row else {}
            val[WORKER_ID] = {"at": _now().isoformat(), "workers": list(workers or R.WORKERS), "serverless": serverless,
                              "host": socket.gethostname()[:60]}
            cutoff = time.time() - 7 * 86400
            val = {k: v for k, v in val.items() if datetime.fromisoformat(v["at"]).timestamp() > cutoff}
            if row:
                row.value = val
            else:
                db.add(Setting(key="infra_workers", value=val))
            await db.commit()
    except Exception as e:  # noqa: BLE001
        log.warning("could not register worker: %s", e)


async def workers_status(stale_s: int = 180) -> list[dict]:
    async with system_session(SessionLocal) as db:
        row = await db.get(Setting, "infra_workers")
    now = _now()
    out = []
    for wid, v in sorted(((row.value if row else {}) or {}).items()):
        at = datetime.fromisoformat(v["at"])
        out.append({"id": wid, **v, "online": (now - at).total_seconds() < stale_s})
    return out


async def stats(db, user_id: int) -> dict:
    """Queue length, active and failed tasks per worker for one user."""
    from sqlalchemy import func
    rows = (await db.execute(select(InfraTask.worker, InfraTask.status, func.count()).where(InfraTask.user_id == user_id)
                             .group_by(InfraTask.worker, InfraTask.status))).all()
    per: dict[str, dict] = {w: {} for w in R.WORKERS}
    for w, s, n in rows:
        per.setdefault(w, {})[s] = n
    total = lambda *ss: sum(v.get(s, 0) for v in per.values() for s in ss)  # noqa: E731
    return {"per_worker": per, "queue": total(R.QUEUED, R.RETRYING), "active": total(R.RUNNING),
            "waiting_approval": total(R.WAITING_APPROVAL), "failed": total(R.FAILED), "completed": total(R.COMPLETED)}


# ------------------------------------------------------------------ AuditLogger / EventBus
async def _audit(db, user_id: int, action: str, target: str, decision: str = "") -> None:
    try:
        from app.services.audit import audit
        await audit(db, "infra", action, target, decision, user_id=user_id)
    except Exception as e:  # noqa: BLE001
        log.warning("audit failed: %s", e)


async def _notify(user_id: int, title: str, body: str, level: str = "info") -> None:
    try:
        from app.services.notify import notify
        async with user_session(SessionLocal, user_id) as db:
            await notify(db, title, body[:500], level=level, link="#infrastruktur", channels=("dashboard",))
    except Exception as e:  # noqa: BLE001
        log.warning("notify failed: %s", e)
