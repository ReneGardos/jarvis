"""Hovedløkken: hent handlinger fra serveren, udfør dem her, meld resultatet tilbage."""
from __future__ import annotations

import logging
import time

from jarvis_mac.actions import Ctx, execute
from jarvis_mac.client import Client, ServerError

log = logging.getLogger("jarvis-mac")


def handle_batch(client: Client, items: list[dict], ctx: Ctx) -> int:
    n = 0
    for it in items:
        ok, result, err = execute(it.get("action", ""), it.get("args") or {}, ctx)
        log.info("%s #%s → %s%s", it.get("action"), it.get("id"), "ok" if ok else "fejl", f": {err}" if err else "")
        client.report(it["id"], ok, result, err)
        n += 1
    return n


def run_forever(cfg: dict, *, stop_after: float | None = None, sleep=time.sleep) -> None:
    if not cfg.get("token"):
        raise SystemExit("Ikke parret. Kør:  jarvis-mac pair KODE")
    client, ctx = Client(cfg["server"], cfg["token"]), Ctx(cfg)
    backoff, started = 2.0, time.monotonic()
    log.info("Jarvis til Mac kører – venter på opgaver fra %s", cfg["server"])
    if cfg.get("autopilot", True):          # macOS spørger om lov til skærm og mus/tastatur – for netop denne baggrundsproces
        try:
            from jarvis_mac import autopilot
            log.info("Tilladelser: %s", ", ".join(autopilot.permission_text(autopilot.permissions(prompt=True))))
        except Exception as e:  # noqa: BLE001
            log.warning("Kunne ikke tjekke tilladelser: %s", e)
    if cfg.get("roest"):
        from jarvis_mac import roest
        if roest.installed():
            roest.engine(ctx.cfg).warm()       # indlæs stemmen nu, så første svar kommer hurtigt
    while stop_after is None or time.monotonic() - started < stop_after:
        try:
            handle_batch(client, client.next(wait=20), ctx)
            backoff = 2.0
        except ServerError as e:
            if e.status == 401:
                raise SystemExit("Mac'en er fjernet fra Jarvis eller nøglen er ugyldig. Par igen med en ny kode.") from None
            log.warning("Serverfejl %s: %s", e.status, e)
            sleep(backoff)
            backoff = min(backoff * 2, 60)
        except OSError as e:          # ingen forbindelse (fx Mac'en vågner) → prøv igen roligt
            log.warning("Ingen forbindelse: %s", e)
            sleep(backoff)
            backoff = min(backoff * 2, 60)
