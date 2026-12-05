"""Udfører handlinger på Mac'en med macOS' egne værktøjer (osascript, open, say, screencapture, shortcuts).

Hver handling er en funktion (args, ctx) -> dict. `ctx.run` kører kommandoer og kan udskiftes i tests,
så logikken kan testes uden en Mac. Sikkerhed håndhæves HER, uafhængigt af serveren:
  · kun handlinger der er slået til i config
  · filer kun i de mapper du har tilladt
  · terminal (shell) kun hvis du har slået det til OG bekræfter i en dialog på skærmen
"""
from __future__ import annotations

import base64
import os
import subprocess
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

MAX_READ = 100_000
MAX_OUT = 20_000


class ActionError(Exception):
    """Fejl der vises ærligt i appen."""


@dataclass
class Ctx:
    cfg: dict
    run: Callable[..., subprocess.CompletedProcess] = field(default=None)  # type: ignore[assignment]

    def __post_init__(self):
        if self.run is None:
            self.run = _run

    def sh(self, args: list[str], *, input: str | None = None, timeout: float = 30) -> str:
        p = self.run(args, input=input, timeout=timeout)
        if p.returncode != 0:
            raise ActionError((p.stderr or p.stdout or f"{args[0]} fejlede").strip()[:500])
        return (p.stdout or "").strip()

    def osa(self, script: str, timeout: float = 30) -> str:
        return self.sh(["osascript", "-e", script], timeout=timeout)


def _run(args, input=None, timeout=30):
    return subprocess.run(args, input=input, capture_output=True, text=True, timeout=timeout)


# ------------------------------------------------------------------ hjælpere (rene)
def q(s: str) -> str:
    """Sikker AppleScript-streng."""
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"') + '"'


KEY_CODES = {"return": 36, "enter": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51, "esc": 53,
             "escape": 53, "left": 123, "right": 124, "down": 125, "up": 126, "home": 115, "end": 119,
             "pageup": 116, "pagedown": 121, "f5": 96}
MODS = {"cmd": "command down", "command": "command down", "shift": "shift down", "alt": "option down",
        "option": "option down", "opt": "option down", "ctrl": "control down", "control": "control down"}


def hotkey_script(keys: str) -> str:
    """'cmd+shift+s' → AppleScript. Kaster ActionError ved ukendte taster."""
    parts = [p.strip().lower() for p in str(keys).replace(" ", "").split("+") if p.strip()]
    if not parts:
        raise ActionError("Ingen taster angivet")
    *mods, key = parts
    bad = [m for m in mods if m not in MODS]
    if bad:
        raise ActionError(f"Ukendt tast: {', '.join(bad)}")
    using = f" using {{{', '.join(MODS[m] for m in mods)}}}" if mods else ""
    if key in KEY_CODES:
        return f'tell application "System Events" to key code {KEY_CODES[key]}{using}'
    if len(key) != 1:
        raise ActionError(f"Ukendt tast: {key}")
    return f'tell application "System Events" to keystroke {q(key)}{using}'


def allowed_path(path: str, folders: list[str]) -> Path:
    """Løser stien (også symlinks) og kræver at den ligger i en tilladt mappe."""
    if not path:
        raise ActionError("Ingen sti angivet")
    p = Path(os.path.expanduser(path)).resolve()
    for f in folders:
        root = Path(os.path.expanduser(f)).resolve()
        if p == root or root in p.parents:
            return p
    raise ActionError("Mappen er ikke tilladt. Tilføj den under folders i ~/.jarvis-mac/config.json")


def confirm_dialog(ctx: Ctx, text: str, seconds: int = 60) -> bool:
    """Spørger dig på skærmen. Standard er Afvis; ingen svar på 60 s = afvist."""
    script = (f'display dialog {q(text[:600])} with title "Jarvis" buttons {{"Afvis", "Tillad"}} '
              f'default button "Afvis" cancel button "Afvis" with icon caution giving up after {seconds}')
    try:
        out = ctx.osa(script, timeout=seconds + 5)
    except ActionError:
        return False
    return "button returned:Tillad" in out and "gave up:true" not in out


# ------------------------------------------------------------------ handlinger
def frontmost(a, ctx):
    app = ctx.osa('tell application "System Events" to get name of first application process whose frontmost is true')
    try:
        wins = ctx.osa('tell application "System Events" to get name of every window of '
                       '(first application process whose frontmost is true)')
    except ActionError:
        wins = ""
    return {"app": app, "windows": [w.strip() for w in wins.split(",") if w.strip()][:15]}


def list_apps(a, ctx):
    out = ctx.osa('tell application "System Events" to get name of every application process whose background only is false')
    return {"apps": [x.strip() for x in out.split(",") if x.strip()]}


def battery(a, ctx):
    return {"text": ctx.sh(["pmset", "-g", "batt"])}


def screenshot(ctx: Ctx, max_px: int = 1280) -> str:
    path = Path(tempfile.gettempdir()) / f"jarvis-{int(time.time() * 1000)}.jpg"
    try:
        ctx.sh(["screencapture", "-x", "-t", "jpg", str(path)])
        ctx.sh(["sips", "-Z", str(max_px), "-s", "formatOptions", "60", str(path)])
        return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()
    finally:
        path.unlink(missing_ok=True)


def ocr_image(data_url: str) -> str | None:
    """Tekst på skærmen via Apples Vision (pyobjc). Returnerer None hvis Vision ikke er installeret."""
    try:
        import Quartz  # noqa: F401
        import Vision
        from Foundation import NSData
    except Exception:
        return None
    raw = base64.b64decode(data_url.split(",", 1)[1])
    data = NSData.dataWithBytes_length_(raw, len(raw))
    req = Vision.VNRecognizeTextRequest.alloc().init()
    req.setRecognitionLanguages_(["da-DK", "en-US"])
    handler = Vision.VNImageRequestHandler.alloc().initWithData_options_(data, None)
    ok, _ = handler.performRequests_error_([req], None)
    if not ok:
        return None
    lines = [obs.topCandidates_(1)[0].string() for obs in (req.results() or [])]
    return "\n".join(lines)[:MAX_OUT]


def look(a, ctx):
    out = frontmost(a, ctx)
    try:
        img = screenshot(ctx)
    except ActionError as e:
        out["note"] = f"Skærmbillede kræver tilladelse: Indstillinger → Anonymitet og sikkerhed → Skærmoptagelse ({e})"
        return out
    out["image"] = img
    if a.get("ocr", True) not in (False, "false", 0):
        text = ocr_image(img)
        out["text"] = text if text is not None else None
        if text is None:
            out["note"] = "Skærmens tekst kan læses når pyobjc-framework-Vision er installeret (se README)"
    return out


def notify(a, ctx):
    ctx.osa(f'display notification {q(a["text"])} with title {q(a.get("title") or "Jarvis")}')
    return {"shown": True}


def say(a, ctx):
    voice = ctx.cfg.get("voice") or ""
    try:
        ctx.sh(["say", "-v", voice, a["text"]] if voice else ["say", a["text"]], timeout=120)
    except ActionError:
        ctx.sh(["say", a["text"]], timeout=120)
    return {"said": True}


def open_url(a, ctx):
    url = str(a["url"])
    if not url.lower().startswith(("http://", "https://")):
        raise ActionError("Kun http(s)-adresser")
    ctx.sh(["open", url])
    return {"opened": url}


def open_app(a, ctx):
    ctx.sh(["open", "-a", str(a["name"])])
    return {"opened": a["name"]}


def volume(a, ctx):
    level = max(0, min(100, int(float(a["level"]))))
    ctx.osa(f"set volume output volume {level}")
    return {"level": level}


def media(a, ctx):
    cmd = {"play": "play", "pause": "pause", "playpause": "playpause", "next": "next track",
           "previous": "previous track"}.get(a["command"])
    if not cmd:
        raise ActionError("Ukendt kommando")
    apps = list_apps({}, ctx)["apps"]
    player = "Spotify" if "Spotify" in apps else "Music"
    ctx.osa(f'tell application "{player}" to {cmd}')
    return {"player": player, "command": a["command"]}


def clipboard_read(a, ctx):
    return {"text": ctx.sh(["pbpaste"])[:MAX_OUT]}


def clipboard_write(a, ctx):
    ctx.sh(["pbcopy"], input=str(a["text"]))
    return {"copied": True}


def list_dir(a, ctx):
    p = allowed_path(a.get("path") or ctx.cfg["folders"][0], ctx.cfg["folders"])
    if not p.is_dir():
        raise ActionError("Ikke en mappe")
    items = sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
    return {"path": str(p), "items": [{"name": x.name, "dir": x.is_dir(), "size": x.stat().st_size if x.is_file() else None}
                                      for x in items if not x.name.startswith(".")][:200]}


def read_file(a, ctx):
    p = allowed_path(a["path"], ctx.cfg["folders"])
    if not p.is_file():
        raise ActionError("Filen findes ikke")
    data = p.read_bytes()[:MAX_READ]
    if b"\0" in data[:2000]:
        raise ActionError("Det er ikke en tekstfil")
    return {"path": str(p), "text": data.decode("utf-8", errors="replace"), "truncated": p.stat().st_size > MAX_READ}


def _maybe_confirm(ctx, text):
    if ctx.cfg.get("confirm_input") and not confirm_dialog(ctx, text):
        raise ActionError("Afvist på Mac'en")


def type_text(a, ctx):
    _maybe_confirm(ctx, f"Jarvis vil skrive: {a['text'][:200]}")
    ctx.osa(f'tell application "System Events" to keystroke {q(a["text"])}', timeout=60)
    return {"typed": len(a["text"])}


def hotkey(a, ctx):
    script = hotkey_script(a["keys"])
    _maybe_confirm(ctx, f"Jarvis vil trykke: {a['keys']}")
    ctx.osa(script)
    return {"pressed": a["keys"]}


def run_shortcut(a, ctx):
    args = ["shortcuts", "run", str(a["name"])]
    tmp = None
    if a.get("input"):
        tmp = Path(tempfile.gettempdir()) / f"jarvis-in-{int(time.time() * 1000)}.txt"
        tmp.write_text(str(a["input"]))
        args += ["--input-path", str(tmp)]
    try:
        out = ctx.sh(args, timeout=120)
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)
    return {"ran": a["name"], "output": out[:MAX_OUT]}


def shell(a, ctx):
    if not ctx.cfg.get("allow_shell"):
        raise ActionError("Terminal er slået fra på denne Mac (allow_shell i config)")
    cmd = str(a["command"])
    if not confirm_dialog(ctx, f"Jarvis vil køre denne kommando i Terminal:\n\n{cmd}"):
        raise ActionError("Afvist på Mac'en")
    p = ctx.run(["/bin/zsh", "-lc", cmd], timeout=120)
    return {"exit_code": p.returncode, "stdout": (p.stdout or "")[:MAX_OUT], "stderr": (p.stderr or "")[:4000]}


HA_BLOCKED = {"shell_command", "hassio", "homeassistant", "recorder", "backup"}


def _ha(ctx: Ctx, method: str, path: str, body: dict | None = None):
    import json
    import urllib.error
    import urllib.request
    url, token = (ctx.cfg.get("ha_url") or "").rstrip("/"), ctx.cfg.get("ha_token") or ""
    if not url or not token:
        raise ActionError("Home Assistant er ikke sat op (ha_url og ha_token i ~/.jarvis-mac/config.json)")
    req = urllib.request.Request(url + path, data=json.dumps(body).encode() if body is not None else None, method=method,
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310 – brugerens egen Home Assistant
            return json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        raise ActionError(f"Home Assistant svarede {e.code}") from None
    except OSError as e:
        raise ActionError(f"Kan ikke nå Home Assistant: {e}") from None


def ha_brief(states: list[dict], flt: str = "", limit: int = 60) -> list[dict]:
    """Kort liste over enheder (ren funktion). Filtrer på navn/id; kun nyttige domæner."""
    keep = ("light.", "switch.", "climate.", "sensor.", "binary_sensor.", "cover.", "lock.", "media_player.", "fan.", "scene.")
    f = flt.lower().strip()
    out = []
    for s_ in states:
        eid = s_.get("entity_id", "")
        name = (s_.get("attributes") or {}).get("friendly_name") or eid
        if not eid.startswith(keep) or (f and f not in eid.lower() and f not in str(name).lower()):
            continue
        unit = (s_.get("attributes") or {}).get("unit_of_measurement") or ""
        out.append({"id": eid, "name": name, "state": f"{s_.get('state')}{(' ' + unit) if unit else ''}"})
    return out[:limit]


def ha_states(a, ctx):
    return {"entities": ha_brief(_ha(ctx, "GET", "/api/states") or [], str(a.get("filter") or ""))}


def ha_service(a, ctx):
    import json
    import re
    domain, service = str(a["domain"]), str(a["service"])
    if not re.fullmatch(r"[a-z_][a-z0-9_]{0,40}", domain) or not re.fullmatch(r"[a-z_][a-z0-9_]{0,40}", service):
        raise ActionError("Ugyldig handling")
    if domain in HA_BLOCKED:
        raise ActionError("Den slags handlinger i Home Assistant er blokeret")
    data = a.get("data") or {}
    if isinstance(data, str):
        try:
            data = json.loads(data) if data.strip() else {}
        except ValueError:
            raise ActionError("data skal være JSON") from None
    if a.get("entity_id"):
        data["entity_id"] = a["entity_id"]
    changed = _ha(ctx, "POST", f"/api/services/{domain}/{service}", data) or []
    return {"done": f"{domain}.{service}", "changed": [c.get("entity_id") for c in changed if isinstance(c, dict)][:20]}


def generate_image(a, ctx):
    from jarvis_mac import comfy
    return comfy.generate(a, ctx.cfg)


def browser_task(a, ctx):
    from jarvis_mac import browseruse
    try:
        return browseruse.run(a, ctx.cfg, lambda text: confirm_dialog(ctx, text, 90))
    except browseruse.BrowserTaskError as e:
        raise ActionError(str(e)) from e


HANDLERS: dict[str, Callable[[dict, Ctx], dict]] = {
    "look": look, "frontmost": frontmost, "list_apps": list_apps, "battery": battery, "notify": notify, "say": say,
    "open_url": open_url, "open_app": open_app, "volume": volume, "media": media, "clipboard_read": clipboard_read,
    "clipboard_write": clipboard_write, "list_dir": list_dir, "read_file": read_file, "type_text": type_text,
    "hotkey": hotkey, "run_shortcut": run_shortcut, "generate_image": generate_image, "shell": shell,
    "ha_states": ha_states, "ha_service": ha_service, "browser_task": browser_task,
}


def execute(action: str, args: dict, ctx: Ctx) -> tuple[bool, dict, str]:
    """(ok, resultat, fejl). Kontrollerer at handlingen er slået til på DENNE Mac."""
    from jarvis_mac.config import capabilities
    if action not in HANDLERS:
        return False, {}, f"Ukendt handling: {action}"
    if action not in capabilities(ctx.cfg):
        return False, {}, f"'{action}' er slået fra på denne Mac"
    try:
        return True, HANDLERS[action](args or {}, ctx), ""
    except ActionError as e:
        return False, {}, str(e)
    except subprocess.TimeoutExpired:
        return False, {}, "Tog for lang tid"
    except KeyError as e:
        return False, {}, f"Mangler argument: {e}"
    except Exception as e:  # noqa: BLE001
        return False, {}, f"{type(e).__name__}: {e}"[:500]
