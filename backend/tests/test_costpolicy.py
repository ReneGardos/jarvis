"""Pris-firewall: 0 kr. som standard, ingen skjult betalt reserve, gratis modeller tæller ikke i budgettet."""
import asyncio

import pytest

from app.llm import costpolicy as C
from app.llm.base import ModelSpec
from app.llm.router import choose

GROQ = "https://api.groq.com/openai/v1"
ZERO = C.CostPolicy()
PAID_ON = C.CostPolicy(allow_paid=True, budget_dkk=200)


def test_klassificering():
    assert C.spec_class("ollama", "qwen2.5:7b") == "local"
    assert C.spec_class("openai_compatible", "openai/gpt-oss-120b", GROQ) == "free"
    assert C.spec_class("openai_compatible", "gemini-flash-latest",
                        "https://generativelanguage.googleapis.com/v1beta/openai") == "free"
    assert C.spec_class("openai_compatible", "mistral-small-latest", "https://api.mistral.ai/v1") == "free"
    assert C.spec_class("anthropic", "claude-sonnet-5-5") == "paid"
    assert C.spec_class("openai", "gpt-4.1-mini") == "paid"
    assert C.spec_class("openai_compatible", "x", "https://api.ukendt.example/v1") == "paid"     # ukendt = betalt
    assert C.spec_class("openai_compatible", "x", "") == "paid"
    assert C.spec_class("openai_compatible", "x", "https://api.groq.com.evil.example/v1") == "paid"


def test_openrouter_kun_gratis_modeller():
    url = "https://openrouter.ai/api/v1"
    assert C.spec_class("openai_compatible", "openrouter/free", url) == "free"
    assert C.spec_class("openai_compatible", "google/gemma-4-31b-it:free", url) == "free"
    assert C.spec_class("openai_compatible", "anthropic/claude-opus", url) == "paid"


def test_ekstra_gratis_adresser_fra_miljoeet():
    pol = C.CostPolicy(extra_free_hosts=C.parse_hosts(" ai.min.dk , Andet.Example "))
    assert C.spec_class("openai_compatible", "auto", "https://ai.min.dk/v1", pol) == "free"
    assert C.spec_class("openai_compatible", "auto", "https://ai.min.dk/v1") == "paid"


def test_betalt_kraever_baade_tilladelse_og_budget():
    assert C.allowed("local", ZERO) == (True, "")
    assert C.allowed("free", ZERO) == (True, "")
    assert not C.allowed("paid", ZERO)[0]
    assert not C.allowed("paid", C.CostPolicy(allow_paid=True, budget_dkk=0))[0]
    assert not C.allowed("paid", C.CostPolicy(allow_paid=False, budget_dkk=500))[0]
    assert C.allowed("paid", PAID_ON)[0]
    assert not ZERO.paid_enabled and PAID_ON.paid_enabled


# ---------------- Modelvalg med gratis cloudmodeller ----------------
def _models():
    return [ModelSpec("ollama", "small", "local_small"),
            ModelSpec("openai_compatible", "gratis", "cloud", cost_in=1, cost_out=4, base_url=GROQ, api_key="k", free=True),
            ModelSpec("anthropic", "betalt", "cloud", cost_in=20, cost_out=100, api_key="k")]


HARD = "Lav en grundig strategi og analyse af konkurrenter " + "detaljer " * 300


def test_gratis_cloud_vaelges_selv_med_budget_0():
    d = choose(_models(), HARD, available={"openai_compatible:gratis"}, cloud_spent=0, cloud_budget=0, needs_tools=True)
    assert d.spec.model == "gratis"
    # … også når budgettet for længst er brugt
    d = choose(_models(), HARD, available={"ollama:small", "openai_compatible:gratis", "anthropic:betalt"},
               cloud_spent=999, cloud_budget=0, needs_tools=True)
    assert d.spec.model == "gratis"


def test_betalt_cloud_vaelges_aldrig_med_budget_0():
    for mode in ("balanced", "cheap", "best"):
        d = choose(_models(), HARD, available={"ollama:small", "openai_compatible:gratis", "anthropic:betalt"},
                   cloud_spent=0, cloud_budget=0, needs_tools=True, mode=mode)
        assert d.spec.model != "betalt", mode
    with pytest.raises(RuntimeError):
        choose(_models(), "hej", available={"anthropic:betalt"}, cloud_spent=0, cloud_budget=0)
    with pytest.raises(RuntimeError):
        choose(_models(), "hej", available={"anthropic:betalt"}, cloud_spent=0, cloud_budget=0, forced="anthropic:betalt")


def test_tvunget_gratis_model_er_ikke_ramt_af_budgettet():
    d = choose(_models(), "hej", available={"openai_compatible:gratis"}, cloud_spent=0, cloud_budget=0,
               forced="openai_compatible:gratis")
    assert d.spec.model == "gratis"


# ---------------- Registret: betalte modeller findes ikke uden tilladelse ----------------
def test_registret_skjuler_betalte_modeller_som_standard(monkeypatch):
    pytest.importorskip("sqlalchemy")
    from app.llm import registry as R
    specs = [ModelSpec("openai_compatible", "openai/gpt-oss-120b", "cloud", base_url=GROQ, api_key="k"),
             ModelSpec("anthropic", "claude-sonnet-5-5", "cloud", cost_in=21, cost_out=105, api_key="k"),
             ModelSpec("openai", "gpt-4.1-mini", "cloud", cost_in=3, cost_out=11, api_key="k")]
    monkeypatch.setattr(R, "cost_policy", lambda budget_dkk=None: ZERO)
    assert asyncio.run(R.Registry().available(specs)) == {"openai_compatible:openai/gpt-oss-120b"}
    monkeypatch.setattr(R, "cost_policy", lambda budget_dkk=None: PAID_ON)
    assert len(asyncio.run(R.Registry().available(specs))) == 3


def test_standardindstillinger_er_0_kr(monkeypatch):
    pytest.importorskip("sqlalchemy")
    for k in ("AI_MONTHLY_BUDGET_DKK", "CLOUD_BUDGET_DKK_MONTH", "AI_ALLOW_PAID_PROVIDERS"):
        monkeypatch.delenv(k, raising=False)
    from app.core.config import Settings
    s = Settings()
    assert s.cloud_budget_dkk_month == 0 and s.ai_allow_paid_providers is False
    monkeypatch.setenv("AI_MONTHLY_BUDGET_DKK", "150")
    monkeypatch.setenv("AI_ALLOW_PAID_PROVIDERS", "true")
    s = Settings()
    assert s.cloud_budget_dkk_month == 150 and s.ai_allow_paid_providers is True
