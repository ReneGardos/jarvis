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
    g = openai_body("gemini-flash-lite-latest", [{"role": "user", "content": "hej"}], effort="high")
    assert g["reasoning_effort"] == "high" and "reasoning_effort" not in openai_body("gemini-flash-latest", [{"role": "user", "content": "hej"}])
    assert "reasoning_effort" not in openai_body("mistral-small-latest", [{"role": "user", "content": "hej"}], effort="high")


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
def test_indbyggede_vaerktoejskald_oversaettes_til_tekstprotokol():
    from app.llm.providers import failed_tool_call, is_tool_error, tool_call_text
    from app.tools.framework import parse_tool_call
    msg = {"content": None, "tool_calls": [{"function": {"name": "web_search", "arguments": '{"query": "gips"}'}}]}
    assert parse_tool_call(tool_call_text(msg)) == ("web_search", {"query": "gips"})
    assert tool_call_text({"content": "hej"}) == ""
    err = {"message": "Tool choice is none, but model called a tool", "code": "tool_use_failed",
           "failed_generation": '{"name": "web_search", "arguments": {"query": "1-2-3-rent"}}'}
    assert is_tool_error(400, err) and not is_tool_error(429, err) and not is_tool_error(400, {"message": "bad json"})
    assert parse_tool_call(failed_tool_call(err)) == ("web_search", {"query": "1-2-3-rent"})
    assert failed_tool_call({"failed_generation": "ikke json"}) == ""


def test_vaerktoejer_sendes_med_men_ikke_i_json_mode():
    tools = [{"type": "function", "function": {"name": "x", "parameters": {"type": "object"}}}]
    b = openai_body("openai/gpt-oss-120b", [{"role": "user", "content": "hej"}], tools=tools)
    assert b["tools"] == tools and b["tool_choice"] == "auto"
    assert "tools" not in openai_body("openai/gpt-oss-120b", [{"role": "user", "content": "hej"}], tools=tools, json_mode=True)


def test_skemaer_har_ingen_typer_paa_argumenter():
    from app.core.policy import Risk
    from app.tools.framework import Tool, tool_schemas

    async def h(ctx, a):
        return 1
    s = tool_schemas([Tool("team_ask", "Spørg kolleger", {"questions": "liste af spørgsmål"}, Risk.READ, h)])[0]["function"]
    assert s["name"] == "team_ask" and "type" not in s["parameters"]["properties"]["questions"]


def test_duckduckgo_resultater_laeses():
    from app.tools.web import parse_ddg
    html = ('<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.dst.dk%2Fda%2F&amp;rut=x">Danmarks <b>Statistik</b></a>'
            '<a class="result__snippet" href="x">Befolkningstal &amp; mere</a>')
    r = parse_ddg(html)
    assert r == [{"title": "Danmarks Statistik", "url": "https://www.dst.dk/da/", "snippet": "Befolkningstal & mere", "engine": "duckduckgo"}]


def test_andre_openai_kompatible_udbydere_faar_klassiske_felter():
    from app.llm.providers import ProviderError, is_plain_host
    assert not is_plain_host("https://api.groq.com/openai/v1") and not is_plain_host("")
    assert is_plain_host("https://generativelanguage.googleapis.com/v1beta/openai") and is_plain_host("https://api.mistral.ai/v1")
    b = openai_body("mistral-small-latest", [{"role": "user", "content": "hej"}], max_tokens=3000, stream=True, plain=True)
    assert b["max_tokens"] == 3000 and "max_completion_tokens" not in b and "stream_options" not in b and b["stream"] is True
    g = openai_body("openai/gpt-oss-20b", [{"role": "user", "content": "hej"}], max_tokens=3000, stream=True)
    assert "max_tokens" not in g and g["stream_options"] == {"include_usage": True}
    # fejl bærer HTTP-status, så agenterne kan skifte model ved 5xx / ugyldig nøgle
    req = httpx.Request("POST", "https://api.mistral.ai/v1/chat/completions")
    with pytest.raises(ProviderError) as ei:
        _raise(httpx.Response(503, json={"error": {"message": "overloaded"}}, request=req), "mistral-small-latest")
    assert ei.value.status == 503 and isinstance(ei.value, RuntimeError)


def test_nye_standardmodeller_er_gratis_og_slaaet_fra_uden_noegle():
    from app.llm import costpolicy
    from app.llm.registry import DEFAULT_MODELS
    new = [m for m in DEFAULT_MODELS if m.get("secret_name") in ("gemini_api_key", "mistral_api_key")]
    assert len(new) == 4
    for m in new:
        assert costpolicy.spec_class(m["provider"], m["model"], m["base_url"]) == "free", m["model"]
        assert m["enabled"] is False and m["tier"] == "cloud" and "tools" in m["capabilities"]
    # Groq står stadig forrest i "billigst først"-rækkefølgen
    cloud = sorted([m for m in DEFAULT_MODELS if m.get("base_url")], key=lambda m: m["cost_in_dkk_per_mtok"] + m["cost_out_dkk_per_mtok"])
    assert "groq" in cloud[0]["base_url"] and "groq" in cloud[1]["base_url"]
