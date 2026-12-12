"""Uddelegering giver aldrig mere frihed og vasker aldrig ubetroet indhold (rene funktioner)."""
import pytest

from app.core.policy import Decision, PolicyConfig, Risk, evaluate, stricter


def test_stricter_is_the_most_restrictive():
    assert stricter("auto", "suggest") == "suggest" and stricter("suggest", "auto") == "suggest"
    assert stricter("assist", "auto") == "assist" and stricter("auto", "auto") == "auto"
    assert stricter(None, "auto") == "assist" and stricter("hack", "auto") == "assist"   # ukendt = standard, aldrig mere


def test_tainted_writes_need_approval_even_with_auto():
    cfg = PolicyConfig(autonomy="auto")
    assert evaluate(actor="agent", agent="x", tool="file_write", risk=Risk.WRITE_LOCAL, tainted=True, config=cfg).decision == Decision.APPROVE
    assert evaluate(actor="agent", agent="x", tool="file_write", risk=Risk.WRITE_LOCAL, tainted=False, config=cfg).decision == Decision.ALLOW


def test_delegation_limits_from_log():
    pytest.importorskip("sqlalchemy")
    try:
        from app.orchestration.service import delegation_limits
    except ImportError:
        pytest.skip("kræver serverens afhængigheder")
    assert delegation_limits(None) == ("", False)
    assert delegation_limits([{"to": "queued", "cap": "auto"}]) == ("auto", False)
    assert delegation_limits([{"cap": "assist", "tainted": True}, {"cap": "suggest"}]) == ("suggest", True)
    assert delegation_limits([{"to": "running"}, "tekst"]) == ("", False)
