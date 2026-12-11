"""Automatisk skift mellem modeller og udbydere for server-agenterne. Ren logik – ingen database, intet netværk.

Samme regler som chat-gatewayen (api/_providers.js): når en model har nået sit loft, fejler eller ikke kan nås, hviler
den, og den næste tilladte model prøves med PRÆCIS de samme beskeder – så agentens instrukser og samtale følger med.
"""
from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any

from app.llm.ratelimit import failover_wait

BUSY = "Alle AI-modeller er travle lige nu – prøv igen om lidt"
MAX_ATTEMPTS = 6


async def call_with_failover(route: Callable[[], Awaitable[Any]], call: Callable[[Any], Awaitable[Any]],
                             cool: Callable[[Any, float], None], *, forced: bool = False,
                             max_attempts: int = MAX_ATTEMPTS) -> Any:
    """route() vælger en model (og springer de hvilende over); call(valg) kalder den; cool(spec, sek.) lader den hvile.

    forced=True (brugeren har valgt en bestemt model): ingen skift – fejlen vises, som den er.
    """
    last: Exception | None = None
    for _ in range(max_attempts):
        try:
            decision = await route()
        except RuntimeError:
            if last is None:
                raise                      # der var slet ingen model at vælge – den oprindelige forklaring er den rigtige
            break                          # alle modeller hviler efter fejl → "travle", ikke "ingen modeller"
        try:
            return await call(decision)
        except Exception as e:  # noqa: BLE001
            wait = failover_wait(e)
            if wait is None or forced:
                raise
            cool(decision.spec, wait)
            last = e
    raise RuntimeError(BUSY) from last
