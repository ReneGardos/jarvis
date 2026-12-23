"""Automatisk skift mellem modeller og udbydere for server-agenterne. Ren logik – ingen database, intet netværk.

Samme regler som chat-gatewayen (api/_providers.js): når en model har nået sit loft, fejler eller ikke kan nås, hviler
den, og den næste tilladte model prøves med PRÆCIS de samme beskeder – så agentens instrukser og samtale følger med.
"""
from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable
from typing import Any

from app.llm.ratelimit import failover_wait

BUSY = "Alle AI-modeller er travle lige nu – prøv igen om lidt"
MAX_ATTEMPTS = 6
MAX_WAIT_S = 75.0         # så længe må ét modelkald i alt vente på, at et minutloft åbner igen (Groqs gratis loft nulstilles hvert minut)


def token_limits(exc: BaseException) -> tuple[int, int] | None:
    """(loft, ønsket) fra en 413 som "Limit 8000, Requested 9910" – ellers None. Ren funktion."""
    if getattr(exc, "status", None) != 413:
        return None
    m = re.search(r"Limit\s+([\d,]+).*?Requested\s+([\d,]+)", str(exc), re.S)
    return (int(m[1].replace(",", "")), int(m[2].replace(",", ""))) if m else None


def _cut(text: str, keep: int) -> str:
    """Begyndelse + slutning. Slutningen bevares, fordi den lukker indpakningen af ubetroet indhold."""
    if len(text) <= keep:
        return text
    tail = min(300, keep // 3)
    return f"{text[:keep - tail]}\n… [forkortet, så det passer til modellens loft] …\n{text[-tail:]}"


def shrink(messages: list[dict], limit: int, requested: int) -> list[dict] | None:
    """Forkort en agents samtale, så den passer: først de ældre værktøjssvar, til sidst det nyeste. Instruks og opgave
    (de to første beskeder) røres aldrig. None = der er ikke nok at skære i. Ren funktion."""
    total = sum(len(m["content"]) for m in messages if isinstance(m.get("content"), str))
    over = int((requested - limit * 0.93) * total / max(1, requested)) + 200        # tegn, der skal væk (med lidt luft)
    out = [dict(m) for m in messages]
    body = [i for i in range(2, len(out)) if isinstance(out[i].get("content"), str)]
    for idx, floor in ((body[:-1], 400), (body[-1:], 1500)):
        for i in idx:
            if over <= 0:
                break
            old = out[i]["content"]
            new = _cut(old, max(floor, len(old) - over - 60))
            if len(new) < len(old):
                over -= len(old) - len(new)
                out[i]["content"] = new
    return out if over <= 0 else None


async def call_with_failover(route: Callable[[], Awaitable[Any]], call: Callable[[Any], Awaitable[Any]],
                             cool: Callable[[Any, float], None], *, forced: bool = False,
                             max_attempts: int = MAX_ATTEMPTS, soonest: Callable[[], float | None] | None = None,
                             max_wait: float = MAX_WAIT_S, sleep: Callable[[float], Awaitable[None]] = asyncio.sleep) -> Any:
    """route() vælger en model (og springer de hvilende over); call(valg) kalder den; cool(spec, sek.) lader den hvile.

    soonest() = sekunder, til den første hvilende model er klar (None = ingen hviler). Hviler alle, ventes der på den, når det
    er kort – en baggrundsopgave må ikke opgives, fordi et minutloft er nået.
    forced=True (brugeren har valgt en bestemt model): ingen skift – fejlen vises, som den er.
    """
    last: Exception | None = None
    waited, tries = 0.0, 0
    while tries < max_attempts:
        try:
            decision = await route()
        except RuntimeError as none_free:
            ready = soonest() if soonest and not forced else None
            if ready is not None:
                pause = ready + 0.5
                if waited + pause <= max_wait:
                    waited += pause
                    await sleep(pause)
                    continue
                last = last or none_free   # der ER modeller, de hviler bare for længe
            if last is None:
                raise                      # der var slet ingen model at vælge – den oprindelige forklaring er den rigtige
            break                          # alle modeller hviler efter fejl → "travle", ikke "ingen modeller"
        tries += 1
        try:
            return await call(decision)
        except Exception as e:  # noqa: BLE001
            wait = failover_wait(e)
            if wait is None or forced:
                raise
            cool(decision.spec, wait)
            last = e
    raise RuntimeError(BUSY) from last
