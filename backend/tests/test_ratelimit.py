"""Rate limit: ventetid læses fra udbyderens svar, så Jarvis kan skifte model (ingen netværk)."""
from types import SimpleNamespace

from app.llm.ratelimit import rate_limit_wait


def _err(status, text="", headers=None):
    return SimpleNamespace(response=SimpleNamespace(status_code=status, text=text, headers=headers or {}))


def test_rate_limit_wait():
    assert rate_limit_wait(_err(429, "Rate limit reached … Please try again in 6.0525s.")) == 6.0525
    assert rate_limit_wait(_err(429, "try again in 1m2.5s")) == 62.5
    assert rate_limit_wait(_err(429, "", {"retry-after": "4"})) == 4.0
    assert rate_limit_wait(_err(429, "ingen tid")) == 10.0
    assert rate_limit_wait(_err(500, "boom")) is None
    assert rate_limit_wait(ValueError("x")) is None
