"""Motor for persistente opgaver: timeout, nye forsøg, annullering, QA-gennemgang og genoptagelse efter genstart.

Motoren kender ikke databasen. Den arbejder på en `JobRecord` og får to callbacks:
  persist(record)      – gemmer tilstanden (DB i drift, en dict i tests)
  cancel_requested()   – spørger lageret om brugeren har bedt om annullering (fra en anden request/proces)
"""
from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from app.orchestration import states as S
from app.orchestration.qa import Verdict


# Pause: et mærke i job.guidance (som ikke er en del af JobRecord, så en kørende proces aldrig overskriver det)
# sammen med cancel_requested. Ingen databasemigration nødvendig.
PAUSE_MARK = "pause"


def is_pause(guidance) -> bool:
    """Er der bedt om pause (og ikke fortsat siden)? Seneste ønske gælder. Ren funktion."""
    for g in reversed(list(guidance or [])):
        if isinstance(g, dict) and g.get(PAUSE_MARK) in (True, False):
            return g[PAUSE_MARK] is True
    return False


class JobCancelled(Exception):
    pass


class LoopDetected(Exception):
    """Agenten kalder det samme værktøj med de samme argumenter igen og igen – stop i stedet for at brænde tid af."""


LOOP_LIMIT = 3


def _step_key(step: dict) -> str:
    import json
    return step.get("tool", "") + "|" + json.dumps(step.get("args", {}), sort_keys=True, default=str)[:500]


def progress_feedback(steps: list[dict]) -> str:
    """Til et job der blev afbrudt: fortæl agenten hvad der allerede er gjort, så den ikke gentager det
    (samme idé som 'durable execution' – udført arbejde bevares)."""
    done = [s for s in steps if s.get("tool") and s.get("kind") != "llm" and s.get("ok")]
    if not done:
        return ""
    lines = [f"- {s['tool']}({', '.join(f'{k}={str(v)[:60]}' for k, v in (s.get('args') or {}).items())})" for s in done[-15:]]
    return ("Opgaven blev afbrudt og genoptages. Disse trin er allerede udført med succes – gentag dem ikke, "
            "fortsæt derfra:\n" + "\n".join(lines))


@dataclass
class RunOutput:
    text: str
    steps: list[dict] = field(default_factory=list)
    pending_approvals: list[int] = field(default_factory=list)


@dataclass
class JobRecord:
    id: int | None
    goal: str
    agent: str
    status: str = S.QUEUED
    attempts: int = 0
    max_attempts: int = 2
    timeout_s: int = 45
    qa: bool = True
    repair_rounds: int = 1
    repairs_used: int = 0
    steps: list[dict] = field(default_factory=list)
    result: str = ""
    error: str = ""
    review: dict | None = None
    pending_approvals: list[int] = field(default_factory=list)
    started_at: datetime | None = None
    finished_at: datetime | None = None
    heartbeat_at: datetime | None = None
    log: list[dict] = field(default_factory=list)


def now() -> datetime:
    return datetime.now(timezone.utc)


# (record, feedback, should_stop, on_step) -> RunOutput
AgentRunner = Callable[[JobRecord, str, Callable[[], Awaitable[bool]], Callable[[dict], Awaitable[None]]],
                       Awaitable[RunOutput]]
Reviewer = Callable[[str, str, list[dict]], Awaitable[Verdict]]


class JobEngine:
    def __init__(self, runner: AgentRunner, reviewer: Reviewer | None,
                 persist: Callable[[JobRecord], Awaitable[None]], cancel_requested: Callable[[], Awaitable[bool]],
                 pause_requested: Callable[[], Awaitable[bool]] | None = None):
        self.runner, self.reviewer, self.persist, self.cancel_requested = runner, reviewer, persist, cancel_requested
        self.pause_requested = pause_requested

    async def _stop(self, rec: JobRecord, note: str) -> None:
        """Stop efter brugerens ønske: pause (arbejdet bevares og kan fortsættes) eller annullering."""
        if self.pause_requested and await self.pause_requested():
            await self._to(rec, S.PAUSED, "sat på pause af brugeren")
        else:
            await self._to(rec, S.CANCELLED, note)

    async def _to(self, rec: JobRecord, dst: str, note: str = "") -> None:
        S.check_transition(rec.status, dst)
        rec.log.append({"at": now().isoformat(), "from": rec.status, "to": dst, **({"note": note} if note else {})})
        rec.status = dst
        rec.heartbeat_at = now()
        if dst in S.TERMINAL or dst == S.WAITING_APPROVAL:
            rec.finished_at = now()
        await self.persist(rec)

    async def run(self, rec: JobRecord, feedback: str = "") -> JobRecord:
        if rec.status != S.QUEUED:
            raise S.InvalidTransition(f"Kun ventende opgaver kan startes (status: {rec.status})")
        if await self.cancel_requested():
            await self._stop(rec, "annulleret før start")
            return rec
        rec.started_at = rec.started_at or now()
        rec.finished_at = None
        if not feedback and rec.steps:
            feedback = progress_feedback(rec.steps)
        await self._to(rec, S.RUNNING)
        while True:
            rec.attempts += 1
            await self.persist(rec)

            async def should_stop() -> bool:
                return await self.cancel_requested()

            async def on_step(step: dict) -> None:
                step.setdefault("at", now().isoformat())
                rec.steps.append(step)
                rec.heartbeat_at = now()
                await self.persist(rec)
                if step.get("kind") != "llm":
                    key = _step_key(step)
                    if sum(1 for s in rec.steps if s.get("kind") != "llm" and _step_key(s) == key) >= LOOP_LIMIT:
                        raise LoopDetected(f"Agenten gentog {step.get('tool')} med de samme argumenter {LOOP_LIMIT} gange")

            try:
                out = await asyncio.wait_for(self.runner(rec, feedback, should_stop, on_step), timeout=rec.timeout_s)
            except JobCancelled:
                await self._stop(rec, "annulleret af brugeren")
                return rec
            except LoopDetected as e:            # et nyt forsøg ville gentage løkken – stop ærligt
                rec.error = str(e)
                await self._to(rec, S.FAILED, rec.error)
                return rec
            except (asyncio.TimeoutError, TimeoutError):
                rec.error = f"Tidsgrænsen på {rec.timeout_s} s blev overskredet (forsøg {rec.attempts})"
                # Lange opgaver prøves ikke forfra efter en timeout: to forsøg ville overskride serverens grænse
                # pr. kald og efterlade opgaven som "arbejder" for evigt. Brugeren kan trykke Prøv igen.
                if rec.timeout_s < 120 and await self._retry(rec):
                    continue
                await self._to(rec, S.TIMED_OUT, rec.error)
                return rec
            except Exception as e:  # noqa: BLE001 – fejlen gemmes og vises ærligt
                rec.error = f"{type(e).__name__}: {str(e)[:500]}"
                if await self._retry(rec):
                    continue
                await self._to(rec, S.FAILED, rec.error)
                return rec

            rec.result, rec.error = out.text, ""
            if out.pending_approvals:
                rec.pending_approvals = list(out.pending_approvals)
                await self._to(rec, S.WAITING_APPROVAL, f"{len(out.pending_approvals)} handling(er) venter på godkendelse")
                return rec
            if not (rec.qa and self.reviewer):
                await self._to(rec, S.SUCCEEDED)
                return rec

            await self._to(rec, S.REVIEWING)
            if await self.cancel_requested():
                await self._stop(rec, "annulleret under gennemgang")
                return rec
            try:
                verdict = await asyncio.wait_for(self.reviewer(rec.goal, rec.result, rec.steps), timeout=rec.timeout_s)
            except Exception as e:  # noqa: BLE001 – QA der ikke kan køre, er ikke en godkendelse
                verdict = Verdict(False, [f"QA kunne ikke gennemføres: {type(e).__name__}"], "")
            rec.review = verdict.as_dict()
            if verdict.ok:
                await self._to(rec, S.SUCCEEDED, verdict.summary)
                return rec
            if rec.repairs_used < rec.repair_rounds:
                rec.repairs_used += 1
                feedback = "Kvalitetskontrollen fandt disse problemer – ret dem:\n- " + "\n- ".join(verdict.issues)
                await self._to(rec, S.RUNNING, "reparationsrunde")
                continue
            await self._to(rec, S.REVIEW_FAILED, "; ".join(verdict.issues)[:500])
            return rec

    async def _retry(self, rec: JobRecord) -> bool:
        if await self.cancel_requested():
            return False
        if rec.attempts >= rec.max_attempts:
            return False
        await self._to(rec, S.RETRYING, rec.error)
        await self._to(rec, S.RUNNING, f"forsøg {rec.attempts + 1}")
        return True


def recover(rec: JobRecord, *, stale_after: timedelta = timedelta(minutes=3), at: datetime | None = None) -> str | None:
    """Kaldes ved opstart/listning: et job der står som aktivt, men hvis proces er død (ingen hjerteslag),
    sættes i kø igen hvis der er forsøg tilbage, ellers markeres det som fejlet. Returnerer ny status eller None."""
    at = at or now()
    if rec.status not in S.ACTIVE:
        return None
    if rec.heartbeat_at and at - rec.heartbeat_at < stale_after:
        return None
    dst = S.QUEUED if rec.attempts < rec.max_attempts else S.FAILED
    note = "genoptaget efter afbrydelse" if dst == S.QUEUED else "afbrudt (serveren genstartede) – ingen forsøg tilbage"
    rec.log.append({"at": at.isoformat(), "from": rec.status, "to": dst, "note": note})
    rec.status = dst
    if dst == S.FAILED:
        rec.error, rec.finished_at = note, at
    return dst


def reset_for_retry(rec: JobRecord) -> None:
    """Manuel 'prøv igen' fra brugeren: kun fra en afsluttet, ikke-succesfuld tilstand."""
    S.check_transition(rec.status, S.QUEUED)
    if rec.status not in S.RETRYABLE:
        raise S.InvalidTransition(f"Kan ikke prøve igen fra {rec.status}")
    rec.log.append({"at": now().isoformat(), "from": rec.status, "to": S.QUEUED, "note": "prøv igen"})
    rec.status = S.QUEUED
    rec.attempts, rec.repairs_used, rec.error, rec.review = 0, 0, "", None
    rec.finished_at = None
