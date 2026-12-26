"""Implementeringer for Ollama (lokal), OpenAI (og OpenAI-kompatible) samt Anthropic."""
from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator

import httpx

from app.llm.base import ChatResult, LLMProvider, StreamChunk

TIMEOUT = httpx.Timeout(300.0, connect=10.0)


def clean_messages(messages: list[dict]) -> list[dict]:
    """Ingen tomme beskeder: Groq/OpenAI/Anthropic afviser dem med 400 (det skete når et svar kom tomt tilbage)."""
    out = []
    for m in messages:
        c = m.get("content")
        if isinstance(c, list) and c and all(isinstance(p, dict) and p.get("type") in ("text", "image_url") for p in c):
            out.append({"role": m.get("role") or "user", "content": c})      # billede + tekst (Vision) sendes uændret
            continue
        if not isinstance(c, str):
            c = "" if c is None else str(c)
        out.append({"role": m.get("role") or "user", "content": c if c.strip() else "(tomt svar)"})
    return out


def is_reasoning(model: str) -> bool:
    """Modeller der tænker før de svarer – tænkningen tæller med i max_completion_tokens."""
    m = (model or "").lower()
    return "gpt-oss" in m or m.startswith(("o1", "o3", "o4")) or "/o3" in m or "/o4" in m


NO_TOOLS_NUDGE = ("Brug ikke indbyggede funktionskald i dette svar. Skal du bruge et værktøj, så svar KUN med JSON-blokken "
                  "beskrevet ovenfor; ellers svar med almindelig tekst.")


def tool_call_text(msg: dict) -> str:
    """Et indbygget funktionskald oversat til agent-loopets tekstprotokol ({"tool": ..., "args": ...})."""
    for tc in msg.get("tool_calls") or []:
        f = tc.get("function") or {}
        if not f.get("name"):
            continue
        try:
            args = json.loads(f.get("arguments") or "{}") if isinstance(f.get("arguments"), str) else f.get("arguments")
        except json.JSONDecodeError:
            args = {}
        return "```json\n" + json.dumps({"tool": f["name"], "args": args if isinstance(args, dict) else {}},
                                         ensure_ascii=False) + "\n```"
    return ""


def failed_tool_call(err: dict) -> str:
    """Groq afviser nogle gyldige forsøg på værktøjskald, men sender forsøget med (failed_generation). Red det."""
    raw = err.get("failed_generation")
    if not isinstance(raw, str):
        return ""
    m = re.search(r"\{.*\}", raw, re.S)
    try:
        d = json.loads(m.group(0)) if m else {}
    except json.JSONDecodeError:
        return ""
    name = d.get("name") or d.get("tool")
    args = d.get("arguments") or d.get("args") or d.get("parameters") or {}
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except json.JSONDecodeError:
            args = {}
    if not isinstance(name, str) or not name:
        return ""
    return tool_call_text({"tool_calls": [{"function": {"name": name, "arguments": json.dumps(args)}}]})


def is_tool_error(status: int, err: dict) -> bool:
    """400 fordi modellen kaldte et værktøj forkert – eller kaldte et, selv om ingen var tilbudt."""
    if status != 400:
        return False
    blob = f"{err.get('code', '')} {err.get('type', '')} {err.get('message', '')}".lower()
    return "tool" in blob or "function" in blob


def openai_body(model: str, messages: list[dict], *, temperature=0.4, max_tokens=2048, json_mode=False,
                effort: str | None = None, stream: bool = False, tools: list | None = None, plain: bool = False) -> dict:
    """Byg forespørgslen. Ren funktion (testes). Tænkende modeller får mere plads og lav/middel tænkning,
    så tænkningen ikke æder hele svaret (gav tomme svar før)."""
    body = {"model": model, "messages": clean_messages(messages), "max_completion_tokens": max_tokens}
    if is_reasoning(model):
        body["max_completion_tokens"] = max(max_tokens, 8000)
        if "gpt-oss" in model.lower():
            body["reasoning_effort"] = effort or ("low" if json_mode else "medium")
            body["temperature"] = temperature
    else:
        body["temperature"] = temperature
        if effort and "gemini" in model.lower():       # Gemini: hvor meget modellen tænker sig om (minimal/low/medium/high)
            body["reasoning_effort"] = effort
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    elif tools:
        body["tools"] = tools
        body["tool_choice"] = "auto"
    if stream:
        body["stream"] = True
        if not plain:
            body["stream_options"] = {"include_usage": True}
    if plain:                                  # klassisk feltnavn til udbydere, der ikke kender det nye
        body["max_tokens"] = body.pop("max_completion_tokens")
    return body


class ProviderError(RuntimeError):
    """Fejl fra en AI-udbyder med HTTP-status, så der kan skiftes model ved 5xx, ugyldig nøgle og manglende model."""

    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


# Disse tager OpenAI's nyere felter (max_completion_tokens, stream_options). Andre OpenAI-kompatible udbydere
# (Gemini, Mistral, OpenRouter, egne servere) får de klassiske felter, som alle forstår.
_MODERN_HOSTS = ("api.openai.com", "api.groq.com")


def is_plain_host(base_url: str) -> bool:
    from urllib.parse import urlsplit
    host = (urlsplit(base_url or "https://api.openai.com/v1").hostname or "").lower()
    return host not in _MODERN_HOSTS


def _raise(r: httpx.Response, model: str) -> None:
    """429 kastes uændret (så der kan skiftes model); andre fejl får udbyderens egen forklaring med."""
    if r.status_code == 429 or r.is_success:
        r.raise_for_status()
        return
    try:
        msg = r.json().get("error", {}).get("message") or r.text
    except Exception:  # noqa: BLE001
        msg = r.text
    raise ProviderError(f"{model} svarede {r.status_code}: {str(msg)[:300]}", r.status_code)


def _split_system(messages: list[dict]) -> tuple[str, list[dict]]:
    messages = clean_messages(messages)
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    rest = [{"role": m["role"] if m["role"] in ("user", "assistant") else "user", "content": m["content"]}
            for m in messages if m["role"] != "system"]
    # Anthropic kræver alternerende roller – flet efterfølgende beskeder med samme rolle
    merged: list[dict] = []
    for m in rest:
        if merged and merged[-1]["role"] == m["role"]:
            merged[-1]["content"] += "\n\n" + m["content"]
        else:
            merged.append(dict(m))
    if merged and merged[0]["role"] != "user":
        merged.insert(0, {"role": "user", "content": "(fortsæt)"})
    return system, merged


class OllamaProvider(LLMProvider):
    name = "ollama"

    def __init__(self, base_url: str):
        self.base_url = base_url.rstrip("/")

    async def chat(self, spec, messages, *, temperature=0.4, max_tokens=2048, json_mode=False):
        body = {"model": spec.model, "messages": messages, "stream": False,
                "options": {"temperature": temperature, "num_predict": max_tokens, "num_ctx": spec.context_window}}
        if json_mode:
            body["format"] = "json"
        async with httpx.AsyncClient(timeout=TIMEOUT) as c:
            r = await c.post(f"{spec.base_url or self.base_url}/api/chat", json=body)
            r.raise_for_status()
            d = r.json()
        return ChatResult(d["message"]["content"], d.get("prompt_eval_count", 0), d.get("eval_count", 0),
                          spec.model, self.name)

    async def stream(self, spec, messages, *, temperature=0.4, max_tokens=2048) -> AsyncIterator[StreamChunk]:
        body = {"model": spec.model, "messages": messages, "stream": True,
                "options": {"temperature": temperature, "num_predict": max_tokens, "num_ctx": spec.context_window}}
        async with httpx.AsyncClient(timeout=TIMEOUT) as c:
            async with c.stream("POST", f"{spec.base_url or self.base_url}/api/chat", json=body) as r:
                r.raise_for_status()
                async for line in r.aiter_lines():
                    if not line:
                        continue
                    d = json.loads(line)
                    if d.get("done"):
                        yield StreamChunk(done=True, tokens_in=d.get("prompt_eval_count", 0),
                                          tokens_out=d.get("eval_count", 0))
                    else:
                        yield StreamChunk(delta=d.get("message", {}).get("content", ""))

    async def health(self, spec) -> bool:
        try:
            async with httpx.AsyncClient(timeout=5) as c:
                r = await c.get(f"{self.base_url}/api/tags")
                names = {m["name"] for m in r.json().get("models", [])}
                return spec.model in names or f"{spec.model}:latest" in names
        except Exception:
            return False

    async def list_models(self) -> list[dict]:
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get(f"{self.base_url}/api/tags")
            r.raise_for_status()
            return r.json().get("models", [])

    async def pull(self, model: str) -> AsyncIterator[dict]:
        async with httpx.AsyncClient(timeout=None) as c:
            async with c.stream("POST", f"{self.base_url}/api/pull", json={"model": model}) as r:
                async for line in r.aiter_lines():
                    if line:
                        yield json.loads(line)

    async def embed(self, model: str, texts: list[str]) -> list[list[float]]:
        async with httpx.AsyncClient(timeout=TIMEOUT) as c:
            r = await c.post(f"{self.base_url}/api/embed", json={"model": model, "input": texts})
            r.raise_for_status()
            return r.json()["embeddings"]


class OpenAIProvider(LLMProvider):
    """Virker også med OpenAI-kompatible servere (vLLM, LM Studio, Groq, OpenRouter) via base_url."""
    name = "openai"

    def _url(self, spec):
        return (spec.base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"

    def _headers(self, spec):
        if not spec.api_key:
            raise RuntimeError(f"Ingen API-nøgle konfigureret for {spec.model}")
        return {"Authorization": f"Bearer {spec.api_key}"}

    async def chat(self, spec, messages, *, temperature=0.4, max_tokens=2048, json_mode=False, tools=None, effort=None):
        """effort: ønsket tænkeniveau (kun Gemini; afviser modellen det, prøves igen uden).
        tools: værktøjer i OpenAI-format. Kalder modellen et, returneres det som tekstprotokol-JSON, så
        agent-loopet er ens for alle udbydere. Modeller som gpt-oss kalder værktøjer "indbygget", uanset hvad
        prompten siger – uden tools-listen afviste Groq svaret (400: Tool choice is none, but model called a tool)."""
        nudge = False
        tin = tout = 0
        last = "tomt svar"
        for _attempt in range(3):
            msgs = [*messages, {"role": "system", "content": NO_TOOLS_NUDGE}] if nudge else messages
            body = openai_body(spec.model, msgs, temperature=temperature, max_tokens=max_tokens, json_mode=json_mode,
                               effort=effort, tools=None if nudge else tools, plain=is_plain_host(spec.base_url))
            async with httpx.AsyncClient(timeout=TIMEOUT) as c:
                r = await c.post(self._url(spec), json=body, headers=self._headers(spec))
            if r.status_code == 400:
                try:
                    err = r.json().get("error") or {}
                except Exception:  # noqa: BLE001
                    err = {}
                if is_tool_error(400, err if isinstance(err, dict) else {}):
                    saved = failed_tool_call(err) if tools and not nudge else ""
                    if saved:
                        return ChatResult(saved, tin, tout, spec.model, self.name)
                    last = str(err.get("message") or "værktøjskald afvist")[:200]
                    nudge = True                       # prøv igen uden indbyggede funktionskald
                    continue
                if effort and "reasoning_effort" in body and "gemini" in spec.model.lower():
                    last, effort = "tænkeniveauet blev afvist", None       # denne model kender ikke niveauet – brug dens eget
                    continue
            _raise(r, spec.model)
            d = r.json()
            u = d.get("usage", {})
            tin += u.get("prompt_tokens", 0)
            tout += u.get("completion_tokens", 0)
            msg = (d.get("choices") or [{}])[0].get("message") or {}
            text = tool_call_text(msg) or msg.get("content") or ""
            if text.strip():
                return ChatResult(text, tin, tout, spec.model, self.name)
            # Tomt svar: typisk brugte modellen hele pladsen på at tænke → prøv igen med mindre tænkning og mere plads
            effort, max_tokens = "low", max(max_tokens, 8000) * 2
        raise RuntimeError(f"{spec.model} gav ikke noget brugbart svar ({last})")

    async def stream(self, spec, messages, *, temperature=0.4, max_tokens=2048):
        body = openai_body(spec.model, messages, temperature=temperature, max_tokens=max_tokens, stream=True,
                           plain=is_plain_host(spec.base_url))
        async with httpx.AsyncClient(timeout=TIMEOUT) as c:
            async with c.stream("POST", self._url(spec), json=body, headers=self._headers(spec)) as r:
                if not r.is_success and r.status_code != 429:
                    await r.aread()
                    _raise(r, spec.model)
                r.raise_for_status()
                tin = tout = 0
                async for line in r.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    data = line[6:]
                    if data == "[DONE]":
                        break
                    d = json.loads(data)
                    if d.get("usage"):
                        tin, tout = d["usage"].get("prompt_tokens", 0), d["usage"].get("completion_tokens", 0)
                    for ch in d.get("choices", []):
                        if ch.get("delta", {}).get("content"):
                            yield StreamChunk(delta=ch["delta"]["content"])
                yield StreamChunk(done=True, tokens_in=tin, tokens_out=tout)


class OwnAIProvider(OpenAIProvider):
    """Renés egen AI-server (selfhost/: Ollama bag adgangsvagten gate/server.mjs). OpenAI-format på /v1/chat/completions,
    Bearer-nøgle, modellen "auto" = serverens valgte model. Ingen Origin-header (vagten afviser fremmede Origins)."""
    name = "own_ai"

    def _url(self, spec):
        base = (spec.base_url or "").rstrip("/")
        if not base.startswith("https://") and not base.startswith("http://localhost") and not base.startswith("http://127."):
            raise RuntimeError("Egen AI-server: adressen skal starte med https://")
        return (base[:-3] if base.endswith("/v1") else base) + "/v1/chat/completions"

    async def health(self, spec) -> bool:
        base = (spec.base_url or "").rstrip("/")
        if not base or not spec.api_key:
            return False
        try:
            async with httpx.AsyncClient(timeout=4) as c:
                r = await c.get((base[:-3] if base.endswith("/v1") else base) + "/health")
                return r.status_code == 200
        except Exception:
            return False


class AnthropicProvider(LLMProvider):
    name = "anthropic"
    URL = "https://api.anthropic.com/v1/messages"

    def _headers(self, spec):
        if not spec.api_key:
            raise RuntimeError(f"Ingen API-nøgle konfigureret for {spec.model}")
        return {"x-api-key": spec.api_key, "anthropic-version": "2023-06-01"}

    async def chat(self, spec, messages, *, temperature=0.4, max_tokens=2048, json_mode=False):
        system, msgs = _split_system(messages)
        if json_mode:
            system += "\n\nSvar udelukkende med gyldig JSON."
        body = {"model": spec.model, "system": system, "messages": msgs, "max_tokens": max_tokens,
                "temperature": temperature}
        async with httpx.AsyncClient(timeout=TIMEOUT) as c:
            r = await c.post(self.URL, json=body, headers=self._headers(spec))
            r.raise_for_status()
            d = r.json()
        text = "".join(b.get("text", "") for b in d.get("content", []) if b.get("type") == "text")
        u = d.get("usage", {})
        return ChatResult(text, u.get("input_tokens", 0), u.get("output_tokens", 0), spec.model, self.name)

    async def stream(self, spec, messages, *, temperature=0.4, max_tokens=2048):
        system, msgs = _split_system(messages)
        body = {"model": spec.model, "system": system, "messages": msgs, "max_tokens": max_tokens,
                "temperature": temperature, "stream": True}
        async with httpx.AsyncClient(timeout=TIMEOUT) as c:
            async with c.stream("POST", self.URL, json=body, headers=self._headers(spec)) as r:
                r.raise_for_status()
                tin = tout = 0
                async for line in r.aiter_lines():
                    if not line.startswith("data: "):
                        continue
                    d = json.loads(line[6:])
                    t = d.get("type")
                    if t == "message_start":
                        tin = d["message"].get("usage", {}).get("input_tokens", 0)
                    elif t == "content_block_delta" and d["delta"].get("type") == "text_delta":
                        yield StreamChunk(delta=d["delta"]["text"])
                    elif t == "message_delta":
                        tout = d.get("usage", {}).get("output_tokens", tout)
                yield StreamChunk(done=True, tokens_in=tin, tokens_out=tout)
