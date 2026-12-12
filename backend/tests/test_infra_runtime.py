"""Shared infra runtime (pure part): states, retries with backoff+jitter, error classes, idempotency, zero-cost policy,
hardware-aware decisions and the handler registry. No database, no network."""
import random
from datetime import datetime, timedelta, timezone

import pytest

from app.infra import monitor, registry, zerocost
from app.infra import runtime as R


def test_lifecycle_has_every_required_state_and_valid_moves():
    for s in ("created", "queued", "running", "waiting_approval", "paused", "retrying", "failed", "completed", "cancelled"):
        assert s in R.ALL
    assert R.can_transition(R.QUEUED, R.RUNNING) and R.can_transition(R.RUNNING, R.WAITING_APPROVAL)
    assert R.can_transition(R.WAITING_APPROVAL, R.QUEUED) and R.can_transition(R.RETRYING, R.RUNNING)
    assert R.can_transition(R.RUNNING, R.QUEUED)                    # crash recovery
    assert not R.TRANSITIONS[R.COMPLETED]                           # completed is final
    with pytest.raises(R.InvalidTransition):
        R.check_transition(R.COMPLETED, R.QUEUED)
    with pytest.raises(R.InvalidTransition):
        R.check_transition(R.PAUSED, R.RUNNING)                     # must be resumed (queued) first


def test_backoff_is_exponential_bounded_and_jittered():
    rng = random.Random(1)
    vals = [R.backoff_seconds(a, base=5, cap=300, rng=rng) for a in range(1, 10)]
    for a, v in enumerate(vals, 1):
        ceiling = min(300, 5 * 2 ** (a - 1))
        assert ceiling / 2 <= v <= ceiling
    assert max(vals) <= 300
    assert len({R.backoff_seconds(3, rng=random.Random(s)) for s in range(10)}) > 1      # jitter
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    assert now + timedelta(seconds=2.5) <= R.next_run(1, now, base=5, rng=rng) <= now + timedelta(seconds=5)


def test_errors_classified_permanent_vs_transient():
    assert R.classify_exception(R.TaskError("net")) == ("transient", True)
    assert R.classify_exception(R.AuthError("401")) == ("auth", False)            # never retry a revoked grant
    assert R.classify_exception(R.Uncertain("?")) == ("uncertain", False)         # never retry a maybe-published post
    assert R.classify_exception(R.Unsupported("x")) == ("unsupported", False)
    assert R.classify_exception(ValueError("bad")) == ("permanent", False)
    assert R.classify_exception(ConnectionError("x")) == ("transient", True)
    assert [R.classify_http(s) for s in (200, 401, 403, 404, 429, 503)] == ["ok", "auth", "auth", "permanent", "transient", "transient"]
    assert R.should_retry(1, 3, True) and not R.should_retry(3, 3, True) and not R.should_retry(1, 3, False)


def test_idempotency_keys():
    a = R.idempotency_key("social.publish", {"post_id": 1, "platform": "facebook"})
    b = R.idempotency_key("social.publish", {"platform": "facebook", "post_id": 1})
    c = R.idempotency_key("social.publish", {"post_id": 2, "platform": "facebook"})
    assert a == b != c and a.startswith("h:")
    assert R.idempotency_key("x", {}, "req-42/../;drop") == "x:req-42..drop"


def test_secrets_never_reach_task_rows():
    e = R.TaskError("failed with Bearer ya29.a0AfH6SMBx and token=abc123 password: hunter2")
    msg = R.public_error(e)
    assert "ya29" not in msg and "abc123" not in msg and "hunter2" not in msg


def test_heartbeat_staleness_and_approval_rule():
    now = datetime.now(timezone.utc)
    assert R.is_stale(None) and R.is_stale(now - timedelta(seconds=500), now) and not R.is_stale(now - timedelta(seconds=10), now)
    assert R.needs_approval(R.HIGH) and not R.needs_approval(R.HIGH, trusted=True) and not R.needs_approval(R.MEDIUM)


def test_zero_cost_mode_blocks_paid_and_never_deletes():
    assert zerocost.enabled({}) and zerocost.enabled({"ZERO_COST_MODE": "true"}) and not zerocost.enabled({"ZERO_COST_MODE": "false"})
    ok, why = zerocost.service_allowed("e2b", zero_cost=True)
    assert not ok and "ZERO_COST_MODE" in why
    assert zerocost.service_allowed("e2b", zero_cost=False)[0]
    for free in ("ollama", "playwright", "ffmpeg", "search_console", "analytics_data", "adb"):
        assert zerocost.service_allowed(free, zero_cost=True)[0], free
    with pytest.raises(R.ZeroCostBlocked):
        zerocost.require("openart", zero_cost=True)
    assert not zerocost.service_allowed("totally-unknown")[0]          # unknown = not verified = not used
    for kind in ("openart", "phoneharness", "bland"):
        assert not zerocost.connector_allowed(kind, zero_cost=True)[0]
        assert zerocost.connector_allowed(kind, zero_cost=False)[0]
    assert zerocost.connector_allowed("gmail", zero_cost=True)[0] and zerocost.connector_allowed("composio", zero_cost=True)[0]
    rep = {r["service"]: r for r in zerocost.report(True)}
    assert rep["e2b"]["class"] == "paid" and not rep["e2b"]["active_allowed"] and rep["ffmpeg"]["class"] == "local"


def test_cost_policy_respects_zero_cost_mode(monkeypatch):
    pytest.importorskip("sqlalchemy")
    from app.llm import registry as LR
    monkeypatch.setattr(LR._settings, "ai_allow_paid_providers", True)
    monkeypatch.setattr(LR._settings, "cloud_budget_dkk_month", 500.0)
    monkeypatch.setattr(LR._settings, "zero_cost_mode", True)
    assert not LR.cost_policy().paid_enabled
    monkeypatch.setattr(LR._settings, "zero_cost_mode", False)
    assert LR.cost_policy().paid_enabled


def test_hardware_aware_decisions_for_m1_16gb():
    m1 = {"mem_total_gb": 16, "mem_available_gb": 7.0, "disk_free_gb": 50, "metal": True, "load_1m": 2.0, "cpu_count": 8}
    assert monitor.fits(m1, monitor.Need("render", 1.5))[0]
    ok, why = monitor.fits({**m1, "mem_available_gb": 3.0}, monitor.Need("SDXL", 6.0))
    assert not ok and "GB" in why
    assert not monitor.fits({**m1, "metal": False}, monitor.Need("comfy", 2, needs_gpu=True))[0]
    assert not monitor.fits({**m1, "load_1m": 40}, monitor.Need("x", 0.1))[0]
    assert monitor.pick_profile(m1)["name"] == "1080p"
    assert monitor.pick_profile({**m1, "mem_available_gb": 4})["name"] == "720p"
    assert monitor.pick_profile({**m1, "mem_available_gb": 1})["name"] == "preview"
    assert monitor.model_ram_gb("qwen2.5:7b-instruct") == 5.5 and monitor.model_ram_gb("nomic-embed-text") is None
    assert monitor.model_fits({**m1, "mem_available_gb": 9.0}, "qwen2.5:7b-instruct")[0]
    assert not monitor.model_fits(m1, "qwen2.5:7b-instruct")[0]            # 5.5 GB + 2.5 GB reserve > 7 GB free
    assert not monitor.model_fits({**m1, "mem_available_gb": 12.0}, "qwen2.5:14b-instruct")[0]
    snap = monitor.snapshot().as_dict()
    assert snap["cpu_count"] >= 1 and "ffmpeg" in snap["tools"]


def test_registry_has_all_six_workers_and_honest_risks():
    specs = {s.kind: s for s in registry.all_specs()}
    assert {s.worker for s in specs.values()} == set(R.WORKERS)
    assert specs["social.publish"].risk == R.HIGH and specs["phone.android.control"].risk == R.HIGH
    assert specs["computer.read"].risk == R.LOW and specs["computer.workflow"].local_only
    assert specs["media.render_video"].local_only and "ffmpeg" in specs["media.render_video"].services
    for s in specs.values():
        assert all(svc in zerocost.SERVICES for svc in s.services), s.kind
    with pytest.raises(R.Unsupported):
        registry.get("does.not.exist")
