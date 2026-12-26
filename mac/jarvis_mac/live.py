"""Fjernsession: send skærmen live og tag imod mus og tastatur fra appen, indtil sessionen lukkes.

Forbindelsen går altid UD fra computeren til din egen Jarvis-server (ingen åbne porte). WebSocket først; kan den ikke bruges,
fortsætter den med almindelige HTTPS-kald. Billeder sendes kun, når skærmen har ændret sig, og kun mens nogen kigger."""
from __future__ import annotations

import json
import logging
import struct
import threading
import time
import zlib

from jarvis_mac.ws import WS, WSClosed, WSError

log = logging.getLogger("jarvis-mac")
_RUNNING: dict[int, "Live"] = {}


def pack(meta: dict, jpeg: bytes = b"") -> bytes:
    """4 byte længde + JSON + billede. Samme form hos server, hjælper og app. Ren funktion."""
    h = json.dumps(meta, separators=(",", ":")).encode()
    return struct.pack(">I", len(h)) + h + jpeg


def unpack(b: bytes) -> tuple[dict, bytes]:
    n = struct.unpack(">I", b[:4])[0]
    return json.loads(b[4:4 + n]), b[4 + n:]


def apply_event(d, e: dict) -> None:
    """Én hændelse fra appen (x og y er 0–1 af skærmen). Ukendte eller ugyldige hændelser ignoreres."""
    k = e.get("k")
    if "x" in e and "y" in e:
        w, h = d.size()
        x, y = (min(1.0, max(0.0, float(e[c]))) for c in ("x", "y"))
        x, y = round(x * (w - 1)), round(y * (h - 1))
        if k == "click":
            return d.click(x, y, str(e.get("b") or "left"), bool(e.get("d")))
        d.move(x, y)
    if k in ("down", "up"):
        d.button(str(e.get("b") or "left"), k == "down")
    elif k == "wheel":
        d.scroll(max(-50, min(50, int(e.get("dy") or 0))), max(-50, min(50, int(e.get("dx") or 0))))
    elif k == "key":
        d.key(str(e.get("v") or "")[:40])
    elif k == "text":
        d.text(str(e.get("v") or "")[:4000])


class Live:
    def __init__(self, sid: int, client, desk, *, control: bool = True):
        self.sid, self.client, self.d, self.control = sid, client, desk, control
        self.stop = threading.Event()
        self.max_w, self.fps, self.quality, self.n, self.last = 1280, 6.0, 55, 0, None
        self.paused = False
        self.reason = ""

    # -- beskeder fra serveren
    def take(self, msg: dict) -> None:
        q = msg.get("q") or {}
        self.max_w = max(320, min(2560, int(q.get("w") or self.max_w)))
        self.fps = max(0.5, min(15.0, float(q.get("fps") or self.fps)))
        self.paused = msg.get("state") == "paused"
        if msg.get("state") == "closed":
            self.reason = msg.get("why") or "lukket"
            self.stop.set()
            return
        if not self.control or self.paused:
            return
        for e in (msg.get("in") or [])[:400]:
            try:
                apply_event(self.d, e)
            except Exception as x:  # noqa: BLE001 – ét dårligt klik må ikke lukke sessionen
                log.warning("Fjernstyring: %s", x)

    def next_frame(self) -> bytes | None:
        """Nyt billede – eller None, hvis skærmen er uændret."""
        jpg, w, h = self.d.grab(self.max_w, self.quality)
        sig = (zlib.crc32(jpg), w)
        if sig == self.last:
            return None
        self.last, self.n = sig, self.n + 1
        sw, sh = self.d.size()
        return pack({"n": self.n, "w": w, "h": h, "sw": sw, "sh": sh}, jpg)

    def _ws(self) -> None:
        url = self.client.server.replace("http", "ws", 1) + f"/api/remote/device?session={self.sid}"
        ws = WS(url, {"X-Device-Token": self.client.token, "User-Agent": "jarvis-mac"})
        log.info("Fjernsession #%s: live (WebSocket)", self.sid)
        self.last, due, ping = None, 0.0, time.monotonic()
        try:
            while not self.stop.is_set():
                now = time.monotonic()
                if now >= due and not self.paused:
                    f = self.next_frame()
                    if f:
                        ws.send(f)
                        ping = now
                    due = now + 1 / self.fps
                if now - ping > 10:
                    ws.send('{"ping":1}')
                    ping = now
                m = ws.recv(max(0.005, min(0.25, due - time.monotonic())))
                while m is not None:
                    msg = json.loads(m)
                    self.take(msg)
                    if msg.get("in"):
                        due = min(due, time.monotonic() + 0.05)       # vis hurtigt, hvad klikket gjorde
                    if msg.get("again"):
                        self.last = None                                # en ny seer mangler et billede
                    m = ws.recv(0)
        finally:
            ws.close()

    def _http_once(self) -> None:
        f = None if self.paused else self.next_frame()
        msg = self.client.exchange(self.sid, f or pack({"n": 0}))
        self.take(msg)
        if msg.get("again"):
            self.last = None
        self.stop.wait(1.0 if self.paused else max(0.0, 1 / min(self.fps, 4.0) - 0.05) if f else 0.05)

    def run(self) -> None:
        from jarvis_mac.client import ServerError
        ws_ok, fails, wait = True, 0, 0.5
        try:
            while not self.stop.is_set():
                try:
                    if ws_ok:
                        self._ws()
                    else:
                        self._http_once()
                    fails, wait = 0, 0.5
                except WSClosed:                                       # Vercel lukker efter 5 min. – bare forbind igen
                    fails += 1
                except (WSError, OSError) as e:
                    if ws_ok:
                        log.info("WebSocket kan ikke bruges (%s) – fortsætter med HTTPS", e)
                        ws_ok = False
                        continue
                    fails += 1
                except ServerError as e:
                    if e.status in (401, 403, 404, 409, 410):
                        self.reason = str(e)
                        break
                    fails += 1
                except Exception as e:  # noqa: BLE001 – fx låst skærm
                    fails += 1
                    self.reason = str(e)
                    log.warning("Fjernsession #%s: %s", self.sid, e)
                    try:
                        self.client.exchange(self.sid, pack({"n": 0, "err": str(e)[:200]}))
                    except (ServerError, OSError):
                        pass
                if fails:
                    if fails > 8:
                        self.reason = self.reason or "mistede forbindelsen"
                        break
                    self.stop.wait(wait)
                    wait = min(8.0, wait * 1.7)
        finally:
            self.d.release()
            _RUNNING.pop(self.sid, None)
            log.info("Fjernsession #%s er slut (%s)", self.sid, self.reason or "lukket")


def mac_ready(perms=None, fresh=None, restart=None) -> str:
    """Mac: må vi se skærmen og bruge musen? "" = ja. Mangler kun musen, vises skærmen, og teksten siger, hvad der skal slås til.
    Mangler skærmen, åbnes den rigtige side i Systemindstillinger, og ActionError fortæller det i appen."""
    import os
    import subprocess
    import sys

    from jarvis_mac.actions import ActionError
    from jarvis_mac.update import RESTART_CODE
    if perms is None:
        from jarvis_mac import autopilot
        perms = autopilot.permissions(prompt=True)
    pane = "x-apple.systempreferences:com.apple.preference.security?"
    if perms.get("screen") is False:
        if fresh is None:                      # macOS fortæller først en NY proces, at tilladelsen er givet
            r = subprocess.run([sys.executable, "-c", "import Quartz; print(bool(Quartz.CGPreflightScreenCaptureAccess()))"], capture_output=True, text=True, timeout=30)
            fresh = "True" in r.stdout
        if fresh:
            (restart or (lambda: threading.Timer(2, lambda: os._exit(RESTART_CODE)).start()))()
            raise ActionError("Tilladelsen er givet – hjælperen genstarter. Prøv igen om 15 sekunder.")
        if restart is None:
            subprocess.run(["open", pane + "Privacy_ScreenCapture"], check=False, capture_output=True)
        raise ActionError("Mac'en mangler din tilladelse: Systemindstillinger → Anonymitet og sikkerhed → Skærmoptagelse → slå python til. Tryk så Vis skærmen igen.")
    if perms.get("accessibility") is False:
        if restart is None:
            subprocess.run(["open", pane + "Privacy_Accessibility"], check=False, capture_output=True)
        return "Du kan se, men ikke styre: slå python til på Mac'en under Systemindstillinger → Anonymitet og sikkerhed → Tilgængelighed"
    return ""


def start(a: dict, ctx) -> dict:
    """Handlingen remote_start: kør sessionen i baggrunden, så computeren stadig kan tage imod opgaver."""
    from jarvis_mac.actions import ActionError, _client
    from jarvis_mac.desk import can_control, desk
    if not ctx.cfg.get("remote", True):
        raise ActionError("Fjernstyring er slået fra på denne computer (remote i config)")
    why = can_control()
    if why:
        raise ActionError(why)
    from jarvis_mac.config import is_mac
    note = mac_ready() if is_mac() else ""
    sid = int(float(a["session"]))
    if sid not in _RUNNING:
        lv = Live(sid, _client(ctx), desk(), control=str(a.get("control", "true")).lower() != "false")
        _RUNNING[sid] = lv
        threading.Thread(target=lv.run, daemon=True, name=f"jarvis-live-{sid}").start()
        try:                                                           # den, der sidder ved computeren, skal kunne se det
            from jarvis_mac.actions import execute
            execute("notify", {"title": "Jarvis", "text": f"{a.get('who') or 'Din Jarvis-konto'} ser skærmen nu"}, ctx)
        except Exception:  # noqa: BLE001
            pass
    w, h = desk().size()
    return {"started": True, "width": w, "height": h, **({"note": note} if note else {})}


def stop_all(reason: str = "stoppet") -> None:
    for lv in list(_RUNNING.values()):
        lv.reason = reason
        lv.stop.set()
