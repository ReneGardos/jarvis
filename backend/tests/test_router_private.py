"""Hul 2+4: egen AI-server for agenterne, privat tilstand og svartid i modelvalget."""
import pytest

from app.llm import costpolicy, router
from app.llm.base import ModelSpec

GROQ = ModelSpec("openai_compatible", "openai/gpt-oss-120b", tier="cloud", cost_in=1.2, cost_out=4.8, free=True,
                 base_url="https://api.groq.com/openai/v1", api_key="k")
GEM = ModelSpec("openai_compatible", "gemini-flash-latest", tier="cloud", cost_in=1.1, cost_out=4.5, free=True,
                base_url="https://generativelanguage.googleapis.com/v1beta/openai", api_key="k")
OWN = ModelSpec("own_ai", "auto", tier="local_large", base_url="https://1-2-3-4.sslip.io", api_key="k")
ALL = [GROQ, GEM, OWN]
AV = {f"{m.provider}:{m.model}" for m in ALL}


HARD = "Lav en grundig analyse og strategi for firmaet. " + "Tag højde for marked, konkurrenter og økonomi. " * 12


def pick(models=ALL, text=HARD, **kw):
    kw.setdefault("available", AV)
    return router.choose(models, text, cloud_spent=0, cloud_budget=0, **kw)


def test_own_ai_is_local_and_free():
    assert OWN.is_local and costpolicy.spec_class("own_ai", "auto", OWN.base_url) == "local"
    assert "private" in router.MODES and router.normalize_mode("private") == "private"


def test_private_mode_never_uses_cloud():
    d = pick(mode="private")
    assert d.spec is OWN and "privat" in d.reason
    with pytest.raises(RuntimeError, match="sendes aldrig til cloud"):
        pick(models=[GROQ, GEM], mode="private")
    with pytest.raises(RuntimeError, match="Privat"):
        pick(mode="private", available={"openai_compatible:openai/gpt-oss-120b"})   # egen server nede
    assert pick(mode="private", forced="openai_compatible:openai/gpt-oss-120b").spec is OWN   # heller ikke valgt manuelt


def test_balanced_still_prefers_cloud_for_hard_tasks_and_uses_own_ai_as_reserve():
    assert router.estimate_complexity(HARD, needs_tools=True) >= 4
    assert pick(needs_tools=True).spec.tier == "cloud"
    assert pick(text="hej, hvad er klokken?").spec is OWN                     # enkle ting: egen (gratis, privat) model først
    assert pick(needs_tools=True, available={"own_ai:auto"}).spec is OWN     # cloud-lofter nået → egen server


def test_slow_models_are_tried_after_fast_ones():
    assert pick(needs_tools=True).spec is GEM                                 # billigste cloud først
    assert pick(needs_tools=True, latency={"openai_compatible:gemini-flash-latest": 35.0}).spec is GROQ
    assert router.by_speed([GEM, GROQ], None) == [GEM, GROQ]
    assert router.by_speed([GEM, GROQ], {"openai_compatible:gemini-flash-latest": 3.0}) == [GEM, GROQ]


def test_own_ai_provider_url_and_auth():
    pytest.importorskip("httpx")
    from app.llm.providers import OwnAIProvider
    p = OwnAIProvider()
    assert p._url(OWN) == "https://1-2-3-4.sslip.io/v1/chat/completions"
    assert p._url(ModelSpec("own_ai", "auto", base_url="https://x.dk/v1/")) == "https://x.dk/v1/chat/completions"
    assert p._url(ModelSpec("own_ai", "auto", base_url="http://localhost:8080")).endswith(":8080/v1/chat/completions")
    with pytest.raises(RuntimeError, match="https"):
        p._url(ModelSpec("own_ai", "auto", base_url="http://evil.example"))
    assert p._headers(OWN) == {"Authorization": "Bearer k"}
    from app.llm.registry import PROVIDERS, DEFAULT_MODELS
    assert isinstance(PROVIDERS["own_ai"], OwnAIProvider)
    own = next(m for m in DEFAULT_MODELS if m["provider"] == "own_ai")
    assert own["secret_name"] == "own_ai_key" and own["enabled"] is False and own["tier"] == "local_large"
