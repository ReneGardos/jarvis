"""Tilstandsmaskine for persistente opgaver (jobs). Ren Python – ingen database – så den kan testes isoleret.

queued ─► running ─► reviewing ─► succeeded
   ▲         │  │         │  └────► review_failed   (QA fandt fejl, reparationsrunder brugt)
   │         │  │         └───────► running         (reparationsrunde)
   │         │  ├────────► waiting_approval ─► running (godkendt) / cancelled
   │         │  ├────────► retrying ─► running        (fejl/timeout, forsøg tilbage)
   │         │  ├────────► waiting_steps ─► running   (en plan venter på sine trin, derefter det samlede svar)
   │         │  ├────────► paused ─► queued           (brugeren satte på pause / fortsætter; også fra queued og waiting_steps)
   │         │  └────────► failed / timed_out / cancelled
   └─────────┴── genoptages efter genstart (running/reviewing/retrying → queued) og ved manuel retry
"""
from __future__ import annotations

QUEUED = "queued"
RUNNING = "running"
RETRYING = "retrying"
WAITING_APPROVAL = "waiting_approval"
REVIEWING = "reviewing"
PAUSED = "paused"                   # sat på pause af brugeren – intet arbejder på den, før den fortsættes
WAITING_STEPS = "waiting_steps"     # en plan hviler, mens dens trin kører som egne opgaver (orchestration/plan.py)
SUCCEEDED = "succeeded"
REVIEW_FAILED = "review_failed"
FAILED = "failed"
TIMED_OUT = "timed_out"
CANCELLED = "cancelled"

ALL = (QUEUED, RUNNING, RETRYING, WAITING_APPROVAL, REVIEWING, WAITING_STEPS, PAUSED, SUCCEEDED, REVIEW_FAILED, FAILED, TIMED_OUT,
       CANCELLED)
PAUSABLE = frozenset({QUEUED, RUNNING, RETRYING, REVIEWING, WAITING_STEPS})
TERMINAL = frozenset({SUCCEEDED, REVIEW_FAILED, FAILED, TIMED_OUT, CANCELLED})
ACTIVE = frozenset({RUNNING, RETRYING, REVIEWING})          # en proces arbejder på jobbet lige nu
RETRYABLE = frozenset({FAILED, TIMED_OUT, CANCELLED, REVIEW_FAILED})  # brugeren kan starte forfra

TRANSITIONS: dict[str, frozenset[str]] = {
    QUEUED: frozenset({RUNNING, CANCELLED, PAUSED}),
    RUNNING: frozenset({REVIEWING, SUCCEEDED, WAITING_APPROVAL, RETRYING, FAILED, TIMED_OUT, CANCELLED, QUEUED, WAITING_STEPS, PAUSED}),
    WAITING_STEPS: frozenset({RUNNING, CANCELLED, FAILED, QUEUED, PAUSED}),
    PAUSED: frozenset({QUEUED, CANCELLED}),
    RETRYING: frozenset({RUNNING, CANCELLED, QUEUED, FAILED, PAUSED}),
    WAITING_APPROVAL: frozenset({RUNNING, CANCELLED, QUEUED}),
    REVIEWING: frozenset({SUCCEEDED, REVIEW_FAILED, RUNNING, FAILED, CANCELLED, QUEUED, PAUSED}),
    SUCCEEDED: frozenset(),
    REVIEW_FAILED: frozenset({QUEUED}),
    FAILED: frozenset({QUEUED}),
    TIMED_OUT: frozenset({QUEUED}),
    CANCELLED: frozenset({QUEUED}),
}


class InvalidTransition(ValueError):
    pass


def can_transition(src: str, dst: str) -> bool:
    return dst in TRANSITIONS.get(src, frozenset())


def check_transition(src: str, dst: str) -> None:
    if not can_transition(src, dst):
        raise InvalidTransition(f"Ugyldig overgang {src} → {dst}")
