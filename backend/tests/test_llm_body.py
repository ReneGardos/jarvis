"""4.14: AI-kald der ikke giver tomme svar eller 400 (fejlen bag at agenterne "ikke gjorde noget")."""
import httpx
import pytest

from app.llm.providers import _raise, clean_messages, is_reasoning, openai_body


def test_tomme_beskeder_erstattes():
    out = clean_messages([{"role": "system", "content": "s"}, {"role": "assistant", "content": ""}, {"role": "user", "content": None}])
    assert [m["content"] for m in out] == ["s", "(tomt svar)", "(tomt svar)"]


def test_taenkende_model_faar_plads_og_lav_taenkning():
    assert is_reasoning("openai/gpt-oss-120b") and not is_reasoning("claude-sonnet-5-5")
    b = openai_body("openai/gpt-oss-120b", [{"role": "user", "content": "hej"}], max_tokens=3000)
    assert b["max_completion_tokens"] >= 8000 and b["reasoning_effort"] == "medium"
    j = openai_body("openai/gpt-oss-120b", [{"role": "user", "content": "hej"}], json_mode=True)
    assert j["reasoning_effort"] == "low" and j["response_format"] == {"type": "json_object"}
    n = openai_body("gpt-4.1-mini", [{"role": "assistant", "content": ""}], max_tokens=3000)
    assert n["max_completion_tokens"] == 3000 and "reasoning_effort" not in n and n["messages"][0]["content"] == "(tomt svar)"


def test_fejl_forklares_men_429_kastes_uaendret():
    req = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")
    with pytest.raises(RuntimeError, match="400: messages.1.content"):
        _raise(httpx.Response(400, json={"error": {"message": "messages.1.content must be non-empty"}}, request=req), "openai/gpt-oss-120b")
    with pytest.raises(httpx.HTTPStatusError):
        _raise(httpx.Response(429, text="slow down", request=req), "m")
    _raise(httpx.Response(200, json={}, request=req), "m")


def test_groq_soegning_bruger_indbygget_browser_paa_gpt_oss():
    from app.tools.web import GROQ_SEARCH_MODELS, groq_search_body
    b = groq_search_body("openai/gpt-oss-20b", "s", "q")
    assert b["tools"] == [{"type": "browser_search"}] and b["tool_choice"] == "required"
    assert "tools" not in groq_search_body("groq/compound", "s", "q") and GROQ_SEARCH_MODELS[0].startswith("openai/gpt-oss")
