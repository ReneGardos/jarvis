"""Trin 4: tilstandsmaskine, motor (timeout, retry, annullering, QA, godkendelse) og genoptagelse – uden database."""
import asyncio
from datetime import timedelta

import pytest

from app.orchestration import states as S
from app.orchestration.engine import JobCancelled, JobEngine, JobRecord, RunOutput, now, recover, reset_for_retry
from app.orchestration.qa import Verdict, parse_verdict, review, steps_digest


class Store:
    def __init__(self):
        self.saved, self.cancel = [], False

    async def persist(self, rec):
        self.saved.append(rec.status)

    async def cancelled(self):
        return self.cancel


def engine(runner, reviewer=None, store=None):
    store = store or Store()
    return JobEngine(runner, reviewer, store.persist, store.cancelled), store


def job(**kw):
    return JobRecord(id=1, goal="Lav en plan", agent="planning", **kw)


def run(c):
    return asyncio.run(c)


# ---------------------------------------------------------------- tilstandsmaskine
def test_transitions_are_whitelisted():
    assert S.can_transition(S.QUEUED, S.RUNNING)
    assert not S.can_transition(S.QUEUED, S.SUCCEEDED)
    assert not S.can_transition(S.SUCCEEDED, S.QUEUED)       # succes er endelig
    for t in S.TERMINAL - {S.SUCCEEDED}:
        assert S.TRANSITIONS[t] == {S.QUEUED}                 # kun 'prøv igen'
    with pytest.raises(S.InvalidTransition):
        S.check_transition(S.CANCELLED, S.RUNNING)
    assert set(S.TRANSITIONS) == set(S.ALL)


# ---------------------------------------------------------------- motor
def test_success_without_qa():
    async def runner(rec, fb, stop, step):
        await step({"tool": "task_list", "ok": True})
        return RunOutput("Plan klar")
    e, st = engine(runner)
    r = run(e.run(job(qa=False)))
    assert (r.status, r.result, r.attempts, len(r.steps)) == (S.SUCCEEDED, "Plan klar", 1, 1)
    assert st.saved[-1] == S.SUCCEEDED and r.finished_at


def test_only_queued_jobs_can_start():
    e, _ = engine(None)
    with pytest.raises(S.InvalidTransition):
        run(e.run(job(status=S.SUCCEEDED)))


def test_timeout_then_retry_then_timed_out():
    calls = []

    async def runner(rec, fb, stop, step):
        calls.append(1)
        await asyncio.sleep(5)
    e, _ = engine(runner)
    r = run(e.run(job(timeout_s=0.05, max_attempts=2, qa=False)))
    assert r.status == S.TIMED_OUT and len(calls) == 2 and r.attempts == 2
    assert [x["to"] for x in r.log] == [S.RUNNING, S.RETRYING, S.RUNNING, S.TIMED_OUT]


def test_error_retries_and_recovers():
    calls = []

    async def runner(rec, fb, stop, step):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("model nede")
        return RunOutput("ok nu")
    e, _ = engine(runner)
    r = run(e.run(job(qa=False)))
    assert r.status == S.SUCCEEDED and r.attempts == 2 and r.error == ""


def test_error_without_attempts_left_fails_honestly():
    async def runner(rec, fb, stop, step):
        raise RuntimeError("model nede")
    e, _ = engine(runner)
    r = run(e.run(job(max_attempts=1, qa=False)))
    assert r.status == S.FAILED and "model nede" in r.error


def test_cancel_during_run():
    st = Store()

    async def runner(rec, fb, stop, step):
        st.cancel = True
        if await stop():
            raise JobCancelled()
        return RunOutput("må ikke nås")
    e, _ = engine(runner, store=st)
    r = run(e.run(job(qa=False)))
    assert r.status == S.CANCELLED and r.result == ""


def test_cancel_before_start_and_no_retry_after_cancel():
    st = Store()
    st.cancel = True
    e, _ = engine(None, store=st)
    assert run(e.run(job())).status == S.CANCELLED

    st2 = Store()

    async def runner(rec, fb, stop, step):
        st2.cancel = True
        raise RuntimeError("fejl")
    e2, _ = engine(runner, store=st2)
    r = run(e2.run(job(max_attempts=5, qa=False)))
    assert r.status == S.FAILED and r.attempts == 1        # annullering stopper nye forsøg


def test_pending_approval_stops_and_waits():
    async def runner(rec, fb, stop, step):
        return RunOutput("Venter", pending_approvals=[7])
    e, _ = engine(runner, reviewer=lambda *a: None)
    r = run(e.run(job()))
    assert r.status == S.WAITING_APPROVAL and r.pending_approvals == [7]


def test_qa_rejects_then_repair_round_fixes():
    feedbacks = []

    async def runner(rec, fb, stop, step):
        feedbacks.append(fb)
        return RunOutput("v2" if fb else "v1")

    async def reviewer(goal, result, steps):
        return Verdict(result == "v2", [] if result == "v2" else ["mangler deadline"], "")
    e, _ = engine(runner, reviewer)
    r = run(e.run(job()))
    assert r.status == S.SUCCEEDED and r.result == "v2" and r.repairs_used == 1
    assert "mangler deadline" in feedbacks[1]


def test_qa_keeps_rejecting_gives_review_failed():
    async def runner(rec, fb, stop, step):
        return RunOutput("dårligt")

    async def reviewer(goal, result, steps):
        return Verdict(False, ["forkert"], "")
    e, _ = engine(runner, reviewer)
    r = run(e.run(job()))
    assert r.status == S.REVIEW_FAILED and r.review["issues"] == ["forkert"]


def test_qa_crash_is_not_an_approval():
    async def runner(rec, fb, stop, step):
        return RunOutput("x")

    async def reviewer(goal, result, steps):
        raise RuntimeError("qa nede")
    e, _ = engine(runner, reviewer)
    r = run(e.run(job(repair_rounds=0)))
    assert r.status == S.REVIEW_FAILED


# ---------------------------------------------------------------- genoptagelse
def test_recover_after_restart():
    rec = job(status=S.RUNNING, attempts=1, max_attempts=2)
    rec.heartbeat_at = now() - timedelta(minutes=10)
    assert recover(rec) == S.QUEUED and rec.status == S.QUEUED

    dead = job(status=S.REVIEWING, attempts=2, max_attempts=2)
    dead.heartbeat_at = now() - timedelta(minutes=10)
    assert recover(dead) == S.FAILED and "afbrudt" in dead.error

    alive = job(status=S.RUNNING, attempts=1)
    alive.heartbeat_at = now()
    assert recover(alive) is None                             # kører stadig et andet sted
    assert recover(job(status=S.SUCCEEDED)) is None


def test_recovered_job_runs_to_completion():
    rec = job(status=S.RUNNING, attempts=1, qa=False)
    rec.heartbeat_at = now() - timedelta(minutes=10)
    recover(rec)

    async def runner(r, fb, stop, step):
        return RunOutput("færdig")
    e, _ = engine(runner)
    assert run(e.run(rec)).status == S.SUCCEEDED


def test_manual_retry_only_from_unsuccessful_end_states():
    r = job(status=S.FAILED, attempts=2, error="x")
    reset_for_retry(r)
    assert (r.status, r.attempts, r.error) == (S.QUEUED, 0, "")
    with pytest.raises(S.InvalidTransition):
        reset_for_retry(job(status=S.SUCCEEDED))
    with pytest.raises(S.InvalidTransition):
        reset_for_retry(job(status=S.RUNNING))


# ---------------------------------------------------------------- QA-parser og runtime-integration
def test_verdict_parser_fails_closed():
    assert parse_verdict('{"ok": true, "issues": [], "summary": "fint"}').ok
    assert not parse_verdict('{"ok": true, "issues": ["men dog"]}').ok
    assert not parse_verdict("ja det ser godt ud").ok
    assert not parse_verdict('{"ok": "yes"}').ok
    assert "IKKE ok" in steps_digest([{"tool": "run_command", "ok": False, "error": "exit 1"}])


def test_review_sends_only_goal_result_and_tool_log():
    seen = {}

    async def llm(msgs, tier, js):
        seen["prompt"] = msgs[-1]["content"]
        return '{"ok": true, "issues": []}'
    v = run(review(llm, "MÅL", "RESULTAT", [{"tool": "fs_read", "ok": True}]))
    assert v.ok and "MÅL" in seen["prompt"] and "RESULTAT" in seen["prompt"] and "fs_read" in seen["prompt"]


def test_runtime_honours_should_stop_and_on_step():
    from app.agents.definitions import AgentDef
    from app.agents.runtime import run_agent
    from app.core.policy import Risk
    from app.tools.framework import Tool, ToolContext, ToolRegistry

    reg = ToolRegistry()

    async def handler(ctx, args):
        return {"t": "12:00"}
    reg.register(Tool("current_time", "tid", {}, Risk.READ, handler))
    replies = iter(['{"tool": "current_time", "args": {}}', "Klokken er 12"])

    async def llm(m, t, j):
        return next(replies)
    steps = []

    async def on_step(s):
        steps.append(s)
    res = run(run_agent(AgentDef("p", "P", "", "s", ["current_time"]), "tid?", [], ToolContext(), reg, llm,
                        on_step=on_step))
    assert res.text == "Klokken er 12" and steps[0]["tool"] == "current_time"

    async def stop():
        return True
    with pytest.raises(JobCancelled):
        run(run_agent(AgentDef("p", "P", "", "s", []), "x", [], ToolContext(), reg, llm, should_stop=stop))


def test_loop_guard_and_progress_feedback():
    from app.orchestration.engine import LoopDetected, progress_feedback  # noqa: F401

    async def runner(rec, fb, stop, step):
        for _ in range(5):
            await step({"tool": "fs_read", "args": {"path": "a.txt"}, "ok": True})
        return RunOutput("aldrig")
    e, _ = engine(runner)
    r = run(e.run(job(max_attempts=3, qa=False)))
    assert r.status == S.FAILED and "3 gange" in r.error and r.attempts == 1
    assert len([s for s in r.steps if s["tool"] == "fs_read"]) == 3

    fb = progress_feedback([{"tool": "task_create", "args": {"title": "Ring"}, "ok": True},
                            {"kind": "llm", "tool": "planning", "ok": True},
                            {"tool": "x", "ok": False}])
    assert "task_create(title=Ring)" in fb and "planning" not in fb and "x(" not in fb
    assert progress_feedback([]) == ""


def test_interrupted_job_resumes_with_completed_steps_in_context():
    seen = []

    async def runner(rec, fb, stop, step):
        seen.append(fb)
        return RunOutput("færdig")
    rec = job(status=S.RUNNING, attempts=1, qa=False)
    rec.steps = [{"tool": "task_create", "args": {"title": "Ring"}, "ok": True}]
    rec.heartbeat_at = now() - timedelta(minutes=10)
    recover(rec)
    e, _ = engine(runner)
    assert run(e.run(rec)).status == S.SUCCEEDED
    assert "gentag dem ikke" in seen[0] and "task_create" in seen[0]


# ---------------------------------------------------------------- pause
def test_pause_during_run_keeps_the_work_and_can_continue():
    from app.orchestration.engine import is_pause
    st = Store()
    paused = {"on": False}

    async def pause_requested():
        return paused["on"]

    async def runner(rec, fb, stop, step):
        await step({"tool": "web_search", "ok": True, "args": {"q": "priser"}})
        st.cancel, paused["on"] = True, True
        if await stop():
            raise JobCancelled()
        return RunOutput("må ikke nås")
    e = JobEngine(runner, None, st.persist, st.cancelled, pause_requested)
    r = run(e.run(job(qa=False)))
    assert r.status == S.PAUSED and len(r.steps) == 1 and r.result == ""
    assert r.status not in S.TERMINAL and r.status not in S.ACTIVE          # genoptages ikke af sig selv ved genstart
    assert recover(r) is None
    S.check_transition(S.PAUSED, S.QUEUED)                                   # "fortsæt"
    with pytest.raises(S.InvalidTransition):
        S.check_transition(S.PAUSED, S.RUNNING)                              # skal i kø først
    # fortsat: det gjorte arbejde følger med som fremdrift
    r.status, st.cancel, paused["on"] = S.QUEUED, False, False
    seen = {}

    async def runner2(rec, fb, stop, step):
        seen["fb"] = fb
        return RunOutput("færdig")
    r2 = run(JobEngine(runner2, None, st.persist, st.cancelled, pause_requested).run(r))
    assert r2.status == S.SUCCEEDED and "web_search" in seen["fb"]
    # pause-mærket: seneste ønske gælder
    assert is_pause([{"pause": True}]) is True and is_pause([{"pause": True}, {"text": "x"}, {"pause": False}]) is False
    assert is_pause([]) is False and is_pause(None) is False and is_pause([{"text": "pause"}]) is False


def test_cancel_still_cancels_when_no_pause_is_asked():
    st = Store()
    st.cancel = True

    async def no():
        return False
    assert run(JobEngine(None, None, st.persist, st.cancelled, no).run(job())).status == S.CANCELLED
    assert run(JobEngine(None, None, st.persist, st.cancelled, None).run(job())).status == S.CANCELLED
