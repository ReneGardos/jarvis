"""Hovedløkken: hent handlinger fra serveren, udfør dem her, meld resultatet tilbage."""
from __future__ import annotations

import logging
import queue
import signal
import threading
import time
from collections import deque

from jarvis_mac.actions import ActionError, Ctx, execute
from jarvis_mac.client import Client, ServerError

log = logging.getLogger("jarvis-mac")


_DONE: deque = deque(maxlen=500)          # idempotens: samme handling udføres aldrig to gange (fx efter genforbindelse)


SLOW = {"computer_task", "browser_task", "eboks_fetch", "net_mirror"}     # hele opgaver: køres for sig, så skærm, stop og små ting virker imens


def make_tick(client: Client, aid: int, sleep=time.sleep):
    """Fremdrift + pause/stop for én opgave. Uden forbindelse arbejder opgaven videre; et stop når frem ved næste skridt."""
    def tick(line: str) -> None:
        while True:
            try:
                c = client.progress(aid, line)
            except ServerError as e:
                if e.status in (401, 404, 409, 410):
                    raise ActionError("Stoppet") from None
                return
            except OSError:
                return
            if c == "stop":
                raise ActionError("Stoppet af dig")
            if c != "pause":
                return
            line = ""
            sleep(1.5)
    return tick


class Worker:
    """Kører hele opgaver én ad gangen i baggrunden."""

    def __init__(self, client: Client, cfg: dict, pc: bool):
        self.client, self.cfg, self.pc, self.q = client, cfg, pc, queue.Queue()
        threading.Thread(target=self._loop, daemon=True, name="jarvis-opgaver").start()

    def _loop(self) -> None:
        while True:
            it = self.q.get()
            tick = make_tick(self.client, it["id"])
            try:
                tick("starter")
                run_one(self.client, it, Ctx(self.cfg, pc=self.pc, tick=tick))
            except ActionError as e:
                _report(self.client, it["id"], False, {}, str(e))
            except Exception as e:  # noqa: BLE001
                log.warning("Opgave #%s: %s", it.get("id"), e)


def _report(client, aid, ok, result, err) -> None:
    try:
        client.report(aid, ok, result, err)
    except ServerError as e:
        if e.status != 409:                    # 409 = opgaven er stoppet i appen imens
            raise


def run_one(client: Client, it: dict, ctx: Ctx) -> None:
    ok, result, err = execute(it.get("action", ""), it.get("args") or {}, ctx)
    log.info("%s #%s → %s%s", it.get("action"), it.get("id"), "ok" if ok else "fejl", f": {err}" if err else "")
    _report(client, it["id"], ok, result, err)


def handle_batch(client: Client, items: list[dict], ctx: Ctx, worker: "Worker | None" = None) -> int:
    n = 0
    for it in items:
        if it.get("id") in _DONE:
            log.info("Springer over #%s – allerede udført", it.get("id"))
            continue
        _DONE.append(it.get("id"))
        if worker and it.get("action") in SLOW:
            worker.q.put(it)
        else:
            run_one(client, it, ctx)
        n += 1
    return n


class Monitor:
    """Overvåger netværket i baggrunden: søger med fast interval og straks, hvis computeren skifter netværk.
    Resultatet sendes til skyens enhedsregister, som finder nye, forsvundne og flyttede enheder."""

    def __init__(self, cfg: dict, client, *, scan=None, network=None, clock=time.monotonic):
        from jarvis_mac import net
        self.cfg, self.client, self.clock = cfg, client, clock
        self.scan = scan or (lambda: net.scan(4, cfg=cfg))
        self.network = network or net.local_network
        self.minutes = float(cfg.get("network_scan_minutes", 15) or 0)
        self.last_net, self.next_at, self.failures = None, clock() + 20, 0

    def due(self) -> bool:
        now_net = (self.network() or {}).get("cidr")
        if now_net and self.last_net and now_net != self.last_net:
            log.info("Netværket er skiftet (%s → %s) – søger igen", self.last_net, now_net)
            self.next_at = 0
        if now_net:
            self.last_net = now_net
        return self.minutes > 0 and self.clock() >= self.next_at

    def run_once(self) -> dict:
        from jarvis_mac import net
        body = {"network": self.network() or {}, "scanned_at": int(time.time()), "full": True, "drivers": net.drivers_info()}
        try:
            body["devices"] = [net.brief(d) for d in self.scan()]
        except Exception as e:  # noqa: BLE001 – en fejlet søgning skal meldes, ikke vælte broen
            body.update(devices=[], full=False, error=f"{type(e).__name__}: {e}"[:300])
        try:
            r = self.client.sync_network(body) or {}
            self.failures = 0
        except (ServerError, OSError) as e:
            self.failures += 1
            log.warning("Kunne ikke sende enheder til Jarvis: %s", e)
            r = {}
        if "scan_minutes" in r:                  # fjernkonfiguration fra appen
            self.minutes = max(0.0, min(float(r["scan_minutes"] or 0), 1440.0))
        backoff = min(60.0 * (2 ** min(self.failures, 5)), 3600.0) if self.failures else 0
        self.next_at = self.clock() + max(self.minutes * 60, 60) + backoff
        return body

    def loop(self, stop: threading.Event) -> None:
        while not stop.is_set():
            try:
                if self.due():
                    self.run_once()
            except Exception as e:  # noqa: BLE001
                log.warning("Overvågning fejlede: %s", e)
            stop.wait(30)


def run_forever(cfg: dict, *, stop_after: float | None = None, sleep=time.sleep, stop: threading.Event | None = None) -> None:
    if not cfg.get("token"):
        raise SystemExit("Ikke parret. Kør:  jarvis-mac pair KODE")
    from jarvis_mac.config import is_mac
    pc = not is_mac()
    client, ctx = Client(cfg["server"], cfg["token"]), Ctx(cfg, pc=pc)
    worker = Worker(client, cfg, pc)
    backoff, started = 2.0, time.monotonic()
    stop = stop or threading.Event()
    if stop_after is None:                     # pæn nedlukning: launchd/systemd/Ctrl+C stopper løkken mellem to opgaver
        for sig in (signal.SIGTERM, signal.SIGINT):
            try:
                signal.signal(sig, lambda *_: stop.set())
            except (ValueError, OSError):
                pass
    if cfg.get("network", True) and cfg.get("token"):
        from jarvis_mac import net
        net._CFG["cfg"] = cfg
        threading.Thread(target=Monitor(cfg, Client(cfg["server"], cfg["token"])).loop, args=(stop,), daemon=True,
                         name="jarvis-netmonitor").start()
    try:                                         # meld hvad denne version kan (nye handlinger kræver ikke ny parring)
        from jarvis_mac import VERSION
        from jarvis_mac.config import capabilities, here
        hb = client.heartbeat(capabilities=here(capabilities(cfg)), version=VERSION) or {}
        from jarvis_mac.update import RESTART_CODE, maybe_update
        if stop_after is None and maybe_update(cfg, str(hb.get("latest") or ""), VERSION, ctx):
            log.info("Ny version installeret – genstarter")
            raise SystemExit(RESTART_CODE)        # launchd (KeepAlive) starter den nye version
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001
        log.warning("Kunne ikke melde evner: %s", e)
    log.info("Jarvis-hjælperen kører – venter på opgaver fra %s", cfg["server"])
    if cfg.get("autopilot", True) and not pc:   # macOS spørger om lov til skærm og mus/tastatur – for netop denne baggrundsproces
        try:
            from jarvis_mac import autopilot
            log.info("Tilladelser: %s", ", ".join(autopilot.permission_text(autopilot.permissions(prompt=True))))
        except Exception as e:  # noqa: BLE001
            log.warning("Kunne ikke tjekke tilladelser: %s", e)
    if cfg.get("roest"):
        from jarvis_mac import roest
        if roest.installed():
            roest.engine(ctx.cfg).warm()       # indlæs stemmen nu, så første svar kommer hurtigt
    try:
        while not stop.is_set() and (stop_after is None or time.monotonic() - started < stop_after):
            try:
                handle_batch(client, client.next(wait=20), ctx, worker)
                backoff = 2.0
            except ServerError as e:
                if e.status == 401:
                    raise SystemExit("Computeren er fjernet fra Jarvis eller nøglen er ugyldig. Par igen med en ny kode.") from None
                log.warning("Serverfejl %s: %s", e.status, e)
                sleep(backoff)
                backoff = min(backoff * 2, 60)
            except OSError as e:          # ingen forbindelse (fx Mac'en vågner) → prøv igen roligt
                log.warning("Ingen forbindelse: %s", e)
                sleep(backoff)
                backoff = min(backoff * 2, 60)
    finally:
        stop.set()                              # stopper også overvågningen
        from jarvis_mac import live
        live.stop_all("hjælperen lukker")
