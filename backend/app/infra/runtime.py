"""Shared infrastructure runtime – the pure part (no database, no network), so it can be tested in isolation.

One runtime serves all six engines (computer, phone, google, social, media, cloud). It is deliberately separate from
the LLM agent jobs in app/orchestration (those carry a *goal* for an agent); infra tasks carry a *kind + payload* for
a deterministic handler – render this video, publish this post, fetch these Search Console rows.

Lifecycle:

created ─► queued ─► running ─► completed
              ▲         │ │ │
              │         │ │ ├─► waiting_approval ─► queued (approved) / cancelled (rejected)
              │         │ │ ├─► retrying ─► queued   (transient error, attempts left; run_after = backoff)
              │         │ │ └─► failed               (permanent error or attempts used up)
              │         │ └───► paused ─► queued     (user)
              └─────────┴─────── crashed worker: running with a stale heartbeat → queued (checkpoint kept)
Any non-terminal state ─► cancelled.
"""
from __future__ import annotations

import hashlib
import json
import random
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

CREATED = "created"
QUEUED = "queued"
RUNNING = "running"
WAITING_APPROVAL = "waiting_approval"
PAUSED = "paused"
RETRYING = "retrying"
FAILED = "failed"
COMPLETED = "completed"
CANCELLED = "cancelled"

ALL = (CREATED, QUEUED, RUNNING, WAITING_APPROVAL, PAUSED, RETRYING, FAILED, COMPLETED, CANCELLED)
TERMINAL = frozenset({FAILED, COMPLETED, CANCELLED})
OPEN = frozenset(ALL) - TERMINAL

TRANSITIONS: dict[str, frozenset[str]] = {
    CREATED: frozenset({QUEUED, WAITING_APPROVAL, CANCELLED}),
    QUEUED: frozenset({RUNNING, PAUSED, CANCELLED, WAITING_APPROVAL}),
    RUNNING: frozenset({COMPLETED, FAILED, RETRYING, WAITING_APPROVAL, PAUSED, CANCELLED, QUEUED}),
    WAITING_APPROVAL: frozenset({QUEUED, CANCELLED}),
    PAUSED: frozenset({QUEUED, CANCELLED}),
    RETRYING: frozenset({QUEUED, RUNNING, CANCELLED, PAUSED, FAILED}),
    FAILED: frozenset({QUEUED}),          # manual retry
    CANCELLED: frozenset({QUEUED}),       # manual retry
    COMPLETED: frozenset(),
}

WORKERS = ("computer", "phone", "google", "social", "media", "cloud")

# Risk levels (prompt §12). Same numbers as app.core.policy.Risk where they overlap: READ=0 … HIGH needs approval.
LOW, MEDIUM, HIGH = 0, 2, 3
RISK_NAME = {LOW: "LOW", MEDIUM: "MEDIUM", HIGH: "HIGH"}


class InvalidTransition(ValueError):
    pass


def can_transition(src: str, dst: str) -> bool:
    return dst in TRANSITIONS.get(src, frozenset())


def check_transition(src: str, dst: str) -> None:
    if not can_transition(src, dst):
        raise InvalidTransition(f"Invalid transition {src} → {dst}")


# ------------------------------------------------------------------ errors
class TaskError(Exception):
    """Raised by handlers. `permanent=True` → never retried (bad input, revoked/denied authorization, unsupported)."""
    kind = "transient"

    def __init__(self, message: str, *, permanent: bool = False, user_message: str = ""):
        super().__init__(message)
        self.permanent = permanent
        self.user_message = user_message or message
        if permanent and type(self).kind == "transient":
            self.kind = "permanent"


class PermanentError(TaskError):
    kind = "permanent"

    def __init__(self, message: str, user_message: str = ""):
        super().__init__(message, permanent=True, user_message=user_message)


class AuthError(PermanentError):
    """401/403 or a revoked grant – retrying would only hammer the provider."""
    kind = "auth"


class Unsupported(PermanentError):
    """The platform/hardware honestly cannot do this. Never reported as success."""
    kind = "unsupported"


class ZeroCostBlocked(PermanentError):
    kind = "zero_cost"


class NeedsApproval(Exception):
    """A handler discovers mid-run that the next step is HIGH risk. The task waits for the user, keeping its checkpoint."""

    def __init__(self, summary: str, details: dict | None = None):
        super().__init__(summary)
        self.summary = summary
        self.details = details or {}


class Uncertain(PermanentError):
    """The request may or may not have taken effect (timeout after sending a publish). Never auto-retried – the
    user must check, so a post is never published twice."""
    kind = "uncertain"


def classify_http(status: int) -> str:
    """'ok' | 'auth' | 'permanent' | 'transient' for an HTTP status from an external API."""
    if 200 <= status < 300:
        return "ok"
    if status in (401, 403):
        return "auth"
    if status in (408, 425, 429) or status >= 500:
        return "transient"
    return "permanent"


def classify_exception(exc: BaseException) -> tuple[str, bool]:
    """(error_kind, retryable). Unknown exceptions are transient (network blips, timeouts) – bounded by max_attempts."""
    if isinstance(exc, TaskError):
        return exc.kind, not exc.permanent
    name = type(exc).__name__
    if name in ("ValueError", "TypeError", "KeyError", "PermissionError", "NotImplementedError"):
        return "permanent", False
    return "transient", True


# ------------------------------------------------------------------ retry
def backoff_seconds(attempt: int, *, base: float = 5.0, cap: float = 900.0, rng: random.Random | None = None) -> float:
    """Exponential backoff with full jitter: uniform(0, min(cap, base·2^(attempt-1))). attempt starts at 1."""
    r = rng or random
    ceiling = min(cap, base * (2 ** max(0, attempt - 1)))
    return round(r.uniform(ceiling / 2, ceiling), 2)    # "equal jitter": never 0, never above the cap


def next_run(attempt: int, now: datetime | None = None, **kw) -> datetime:
    return (now or datetime.now(timezone.utc)) + timedelta(seconds=backoff_seconds(attempt, **kw))


def should_retry(attempts: int, max_attempts: int, retryable: bool) -> bool:
    return retryable and attempts < max_attempts


# ------------------------------------------------------------------ idempotency
def idempotency_key(kind: str, payload: dict, explicit: str = "") -> str:
    """Same kind + same payload → same key → the second enqueue returns the first task instead of running twice.
    An explicit key from the caller (e.g. an iPhone Shortcut's request id) wins."""
    if explicit:
        clean = "".join(ch for ch in str(explicit) if ch.isalnum() or ch in "-_:.")[:64]
        if clean:
            return f"x:{clean}"
    blob = json.dumps({"k": kind, "p": payload}, sort_keys=True, default=str, ensure_ascii=False)
    return "h:" + hashlib.sha256(blob.encode()).hexdigest()[:40]


# ------------------------------------------------------------------ heartbeat / recovery
HEARTBEAT_STALE_S = 120


def is_stale(heartbeat_at: datetime | None, now: datetime | None = None, stale_s: int = HEARTBEAT_STALE_S) -> bool:
    if heartbeat_at is None:
        return True
    if heartbeat_at.tzinfo is None:
        heartbeat_at = heartbeat_at.replace(tzinfo=timezone.utc)
    return ((now or datetime.now(timezone.utc)) - heartbeat_at).total_seconds() > stale_s


def needs_approval(risk: int, *, trusted: bool = False) -> bool:
    """HIGH risk always waits for the user unless a narrowly scoped policy (per platform/action) trusts it."""
    return risk >= HIGH and not trusted


@dataclass
class Execution:
    """One attempt, stored in the task's history list (TaskExecution entity)."""
    attempt: int
    started: str
    finished: str = ""
    outcome: str = ""         # completed / retrying / failed / waiting_approval / cancelled / paused / crashed
    error: str = ""

    def as_dict(self) -> dict:
        return {"attempt": self.attempt, "started": self.started, "finished": self.finished, "outcome": self.outcome,
                "error": self.error[:500]}


def public_error(exc: BaseException) -> str:
    """Never leak secrets/tokens into task rows: keep the message short and strip anything that looks like a credential."""
    import re
    msg = getattr(exc, "user_message", "") or str(exc) or type(exc).__name__
    msg = re.sub(r"(?i)(bearer\s+|token[=:]\s*|key[=:]\s*|secret[=:]\s*|password[=:]\s*)\S+", r"\1[hidden]", msg)
    msg = re.sub(r"ya29\.[\w\-.]+", "[hidden]", msg)          # Google access tokens
    return msg[:500]
