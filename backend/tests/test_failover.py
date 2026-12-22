"""Server-agenternes skift mellem modeller og udbydere: loft, serverfejl, netværksfejl, ugyldig nøgle."""
import asyncio
from types import SimpleNamespace

import pytest

from app.llm.failover import BUSY, call_with_failover
from app.llm.ratelimit import failover_wait, rate_limit_wait


class _Resp:
    def __init__(self, status, text="", headers=None):
        self.status_code, self.text, self.headers = status, text, headers or {}


def _http(status, text="", headers=None):
    e = Exception(f"HTTP {status}")
    e.response = _Resp(status, text, headers)
    return e


def _status(status):
    e = RuntimeError(f"model svarede {status}")
    e.status = status
    return e


class TransportError(Exception):          # samme klassenavn som httpx' netværksfejl
    pass


class ConnectTimeout(TransportError):
    pass


def test_ventetid_med_timer_ved_dagsloft():
    assert rate_limit_wait(_http(429, "Please try again in 2h3m4s.")) == 7384
    assert rate_limit_wait(_http(429, "try again in 7m12s")) == 432
    assert rate_limit_wait(_http(429, "try again in 1m2.5s")) == 62.5
    assert rate_limit_wait(_http(429, "try again in 6.0525s")) == 6.0525
    assert rate_limit_wait(_http(429, "ingen tid")) == 10.0


def test_hvilke_fejl_giver_skift():
    assert failover_wait(_http(429, "", {"retry-after": "4"})) == 4.0
    assert failover_wait(_status(503)) == 30.0
    assert failover_wait(_status(500)) == 30.0
    assert failover_wait(_status(401)) == 600.0 and failover_wait(_status(403)) == 600.0
    assert failover_wait(_status(404)) == 3600.0
    assert failover_wait(ConnectTimeout("ingen forbindelse")) == 30.0
    assert failover_wait(TimeoutError()) == 30.0
    # fejl i selve forespørgslen: en anden model ville fejle på samme måde → intet skift
    assert failover_wait(_status(413)) == 5.0 and failover_wait(_status(402)) == 600.0        # for stor til Groqs loft → prøv en model med plads
    assert failover_wait(_status(400)) is None
    assert failover_wait(_status(422)) is None
    assert failover_wait(ValueError("x")) is None
    assert failover_wait(RuntimeError("m gav ikke noget brugbart svar")) is None


def _setup(models, fail):
    """models: rækkefølge registret ville vælge. fail: {model: exception}. → (route, call, cool, log)"""
    cooled: dict[str, float] = {}
    log = {"calls": [], "cooled": cooled, "messages": []}

    async def route():
        for m in models:
            if m not in cooled:
                return SimpleNamespace(spec=SimpleNamespace(model=m))
        raise RuntimeError("Ingen AI-modeller er tilgængelige. Start Ollama eller tilføj en cloudnøgle.")

    async def call(decision):
        log["calls"].append(decision.spec.model)
        if decision.spec.model in fail:
            raise fail[decision.spec.model]
        return f"svar fra {decision.spec.model}"

    def cool(spec, seconds):
        cooled[spec.model] = seconds

    return route, call, cool, log


def test_loft_hos_groq_giver_svar_fra_naeste_udbyder():
    route, call, cool, log = _setup(["groq-120b", "groq-20b", "gemini-flash"],
                                    {"groq-120b": _http(429, "try again in 5h0m0s"), "groq-20b": _http(429, "try again in 5h0m0s")})
    assert asyncio.run(call_with_failover(route, call, cool)) == "svar fra gemini-flash"
    assert log["calls"] == ["groq-120b", "groq-20b", "gemini-flash"]
    assert log["cooled"] == {"groq-120b": 18000, "groq-20b": 18000}          # dagsloftet huskes


def test_serverfejl_netvaerksfejl_og_ugyldig_noegle_giver_skift():
    route, call, cool, log = _setup(["a", "b", "c", "d"], {"a": _status(503), "b": ConnectTimeout(), "c": _status(401)})
    assert asyncio.run(call_with_failover(route, call, cool)) == "svar fra d"
    assert log["cooled"] == {"a": 30.0, "b": 30.0, "c": 600.0}


def test_fejl_i_forespoergslen_giver_ikke_skift():
    route, call, cool, log = _setup(["a", "b"], {"a": _status(400)})
    with pytest.raises(RuntimeError, match="svarede 400"):
        asyncio.run(call_with_failover(route, call, cool))
    assert log["calls"] == ["a"] and not log["cooled"]


def test_valgt_model_skiftes_aldrig():
    route, call, cool, log = _setup(["a", "b"], {"a": _http(429, "try again in 3s")})
    with pytest.raises(Exception, match="HTTP 429"):
        asyncio.run(call_with_failover(route, call, cool, forced=True))
    assert log["calls"] == ["a"] and not log["cooled"]


def test_alle_travle_giver_klar_besked_ikke_ingen_modeller():
    route, call, cool, log = _setup(["a", "b"], {"a": _http(429, "try again in 9s"), "b": _status(502)})
    with pytest.raises(RuntimeError, match="travle lige nu") as ei:
        asyncio.run(call_with_failover(route, call, cool))
    assert str(ei.value) == BUSY and ei.value.__cause__ is not None
    assert log["calls"] == ["a", "b"]


def test_ingen_modeller_overhovedet_beholder_den_oprindelige_forklaring():
    route, call, cool, _ = _setup([], {})
    with pytest.raises(RuntimeError, match="Ingen AI-modeller er tilgængelige"):
        asyncio.run(call_with_failover(route, call, cool))


def test_hoejst_et_antal_forsoeg():
    models = [f"m{i}" for i in range(20)]
    route, call, cool, log = _setup(models, {m: _status(503) for m in models})
    with pytest.raises(RuntimeError, match="travle"):
        asyncio.run(call_with_failover(route, call, cool, max_attempts=4))
    assert len(log["calls"]) == 4
