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
    pc: bool = False                       # Windows/Linux: brug handlingerne i pc.py
    tick: Callable[[str], None] | None = None   # meld et skridt i en opgave; venter ved pause og kaster ActionError ved stop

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
    if ctx.cfg.get("roest_say", True):          # Røst (naturlig dansk stemme) hvis den er installeret
        from jarvis_mac.roest import play_local
        if play_local(a["text"], ctx.cfg):
            return {"said": True, "voice": "roest"}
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
    roots = [str(Path(os.path.expanduser(f)).resolve()) for f in ctx.cfg["folders"] if os.path.isdir(os.path.expanduser(f))]
    p = allowed_path(a.get("path") or (roots[0] if roots else ctx.cfg["folders"][0]), ctx.cfg["folders"])
    if not p.is_dir():
        raise ActionError("Ikke en mappe")
    items = sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
    return {"path": str(p), "parent": str(p.parent) if str(p) not in roots else "", "folders": roots, "items": [{"name": x.name, "dir": x.is_dir(), "size": x.stat().st_size if x.is_file() else None}
                                      for x in items if not x.name.startswith(".")][:200]}


def read_file(a, ctx):
    p = allowed_path(a["path"], ctx.cfg["folders"])
    if not p.is_file():
        raise ActionError("Filen findes ikke")
    data = p.read_bytes()[:MAX_READ]
    if b"\0" in data[:2000]:
        raise ActionError("Det er ikke en tekstfil")
    return {"path": str(p), "text": data.decode("utf-8", errors="replace"), "truncated": p.stat().st_size > MAX_READ}


MAX_FILE = 1_000_000


def file_get(a, ctx):
    """Hent en fil (højst 1 MB) fra en tilladt mappe – også billeder og PDF."""
    p = allowed_path(a["path"], ctx.cfg["folders"])
    if not p.is_file():
        raise ActionError("Filen findes ikke")
    if p.stat().st_size > MAX_FILE:
        raise ActionError(f"Filen er for stor ({p.stat().st_size / 1e6:.1f} MB) – højst 1 MB kan sendes gennem Jarvis")
    return {"name": p.name, "size": p.stat().st_size, "data": base64.b64encode(p.read_bytes()).decode()}


def file_put(a, ctx):
    """Læg en fil i en tilladt mappe. Findes navnet, får den nye fil et nummer – intet overskrives."""
    folder = allowed_path(a.get("folder") or ctx.cfg["folders"][-1], ctx.cfg["folders"])
    name = os.path.basename(str(a["name"]).replace("\\", "/")).strip().lstrip(".")
    if not folder.is_dir() or not name:
        raise ActionError("Mappen eller navnet er ugyldigt")
    try:
        data = base64.b64decode(str(a["data"]), validate=True)
    except ValueError:
        raise ActionError("Filen kom ikke rigtigt frem") from None
    if len(data) > MAX_FILE:
        raise ActionError("Højst 1 MB")
    p, n = folder / name, 1
    while p.exists():
        n += 1
        p = folder / f"{Path(name).stem} ({n}){Path(name).suffix}"
    p.write_bytes(data)
    return {"path": str(p), "size": len(data)}


def file_op(a, ctx):
    """Ny mappe, omdøb, flyt, kopiér – og smid ud (flyttes til Jarvis' egen papirkurv, slettes aldrig helt)."""
    import shutil

    from jarvis_mac import config
    op, src = str(a["op"]), allowed_path(a["path"], ctx.cfg["folders"])
    roots = {Path(os.path.expanduser(f)).resolve() for f in ctx.cfg["folders"]}
    if op == "mkdir":
        src.mkdir(parents=False, exist_ok=False)
        return {"path": str(src)}
    if src in roots:
        raise ActionError("Selve mappen kan ikke flyttes eller slettes")
    if not src.exists():
        raise ActionError("Filen findes ikke")
    if op == "trash":
        bin_ = config.HOME / "papirkurv"
        bin_.mkdir(parents=True, exist_ok=True)
        dst = bin_ / f"{int(time.time())}-{src.name}"
        shutil.move(str(src), str(dst))
        return {"trashed": src.name, "path": str(dst)}
    if op not in ("rename", "move", "copy"):
        raise ActionError("Ukendt filhandling")
    to = str(a.get("to") or "").strip()
    dst = allowed_path(str(src.parent / os.path.basename(to)) if op == "rename" else to, ctx.cfg["folders"])
    if not to:
        raise ActionError("Mangler det nye navn")
    if dst.is_dir() and op != "rename":
        dst = dst / src.name
    if dst.exists():
        raise ActionError("Der findes allerede noget med det navn")
    (shutil.copytree if src.is_dir() else shutil.copy2)(src, dst) if op == "copy" else shutil.move(str(src), str(dst))
    return {"path": str(dst)}


def remote_start(a, ctx):
    from jarvis_mac import live
    return live.start(a, ctx)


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
    from jarvis_mac.autopilot import dangerous
    full = ctx.cfg.get("autonomy") == "full"        # fuld styring: almindelige kommandoer køres straks, farlige spørger altid
    if (dangerous(cmd) or not full) and not confirm_dialog(ctx, f"Jarvis vil køre denne kommando i Terminal:\n\n{cmd}"):
        raise ActionError("Afvist på Mac'en")
    p = ctx.run(["/bin/zsh", "-lc", cmd], timeout=120)
    return {"exit_code": p.returncode, "stdout": (p.stdout or "")[:MAX_OUT], "stderr": (p.stderr or "")[:4000]}


HA_BLOCKED = {"shell_command", "hassio", "homeassistant", "recorder", "backup"}
# Sikkerhed i hjemmet: Jarvis må slå alarmen TIL og låse – men aldrig slå alarmen FRA eller låse op.
# (En AI kan narres af tekst i en mail eller på en hjemmeside; det skal aldrig kunne åbne huset.)
HA_SECURITY_BLOCKED = {("alarm_control_panel", "alarm_disarm"), ("lock", "unlock"), ("lock", "open")}


def _ha(ctx: Ctx, method: str, path: str, body: dict | None = None, raw: bool = False):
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
            data = r.read()
            return data if raw else json.loads(data or b"null")
    except urllib.error.HTTPError as e:
        raise ActionError(f"Home Assistant svarede {e.code}") from None
    except OSError as e:
        raise ActionError(f"Kan ikke nå Home Assistant: {e}") from None


def ha_brief(states: list[dict], flt: str = "", limit: int = 60) -> list[dict]:
    """Kort liste over enheder (ren funktion). Filtrer på navn/id; kun nyttige domæner."""
    keep = ("light.", "switch.", "climate.", "sensor.", "binary_sensor.", "cover.", "lock.", "media_player.", "fan.", "scene.",
            "camera.", "alarm_control_panel.", "vacuum.")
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


# Grupper til oversigten: (navn, domæne, device_class'er for binary_sensor/sensor – tom = alle)
HA_GROUPS = (
    ("Kameraer", "camera", ()), ("Alarm", "alarm_control_panel", ()), ("Låse", "lock", ()),
    ("Døre og vinduer", "binary_sensor", ("door", "window", "garage_door", "opening")),
    ("Bevægelse", "binary_sensor", ("motion", "occupancy", "presence")),
    ("Røg, vand og gas", "binary_sensor", ("smoke", "moisture", "gas", "carbon_monoxide", "safety")),
    ("TV og højttalere", "media_player", ()), ("Lys", "light", ()), ("Kontakter og stik", "switch", ()),
    ("Varme og klima", "climate", ()), ("Gardiner og porte", "cover", ()), ("Robotstøvsugere", "vacuum", ()),
    ("Temperatur", "sensor", ("temperature",)),
)


def ha_groups(states: list[dict], per_group: int = 12) -> list[dict]:
    """Alle enheder samlet efter type, uanset mærke (ren funktion)."""
    out = []
    for name, domain, classes in HA_GROUPS:
        items = []
        for s_ in states:
            eid, attrs = s_.get("entity_id", ""), s_.get("attributes") or {}
            if not eid.startswith(domain + ".") or (classes and attrs.get("device_class") not in classes):
                continue
            unit = attrs.get("unit_of_measurement") or ""
            items.append({"id": eid, "name": attrs.get("friendly_name") or eid, "state": f"{s_.get('state')}{(' ' + unit) if unit else ''}"})
        if items:
            out.append({"group": name, "count": len(items), "items": items[:per_group]})
    return out


def ha_overview(a, ctx):
    groups = ha_groups(_ha(ctx, "GET", "/api/states") or [])
    return {"groups": groups, "total": sum(g["count"] for g in groups)}


def pick_camera(states: list[dict], want: str = "") -> dict | None:
    """Kameraet brugeren mener (id eller del af navnet), ellers det første (ren funktion)."""
    cams = [s_ for s_ in states if s_.get("entity_id", "").startswith("camera.")]
    w = want.lower().strip()
    if w:
        for c in cams:
            if c["entity_id"].lower() == w or w in c["entity_id"].lower() or w in str((c.get("attributes") or {}).get("friendly_name", "")).lower():
                return c
        return None
    return cams[0] if cams else None


def ha_camera(a, ctx):
    states = _ha(ctx, "GET", "/api/states") or []
    want = str(a.get("entity_id") or a.get("name") or "")
    cam = pick_camera(states, want)
    if not cam:
        names = [(c.get("attributes") or {}).get("friendly_name") or c["entity_id"] for c in states if c.get("entity_id", "").startswith("camera.")]
        raise ActionError(f"Fandt ikke kameraet \"{want}\". Kameraer: {', '.join(names) or 'ingen i Home Assistant'}")
    raw = _ha(ctx, "GET", f"/api/camera_proxy/{cam['entity_id']}", raw=True)
    if not raw:
        raise ActionError("Kameraet sendte intet billede (er det tændt?)")
    path = Path(tempfile.gettempdir()) / f"jarvis-cam-{int(time.time() * 1000)}.jpg"
    try:
        path.write_bytes(raw)
        try:
            ctx.sh(["sips", "-s", "format", "jpeg", "-Z", "1280", "-s", "formatOptions", "70", str(path)])
        except ActionError:
            pass                                   # sips mangler (ikke Mac) → send originalen
        img = "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()
    finally:
        path.unlink(missing_ok=True)
    return {"camera": (cam.get("attributes") or {}).get("friendly_name") or cam["entity_id"], "id": cam["entity_id"], "image": img,
            "at": time.strftime("%H:%M:%S")}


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
    if (domain, service) in HA_SECURITY_BLOCKED:
        raise ActionError("Jarvis slår aldrig alarmen fra og låser aldrig op – gør det selv i alarmens eller låsens app")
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


# ------------------------------------------------------------------ 4.2: SMS/iMessage (Beskeder) og e-Boks
# Beskeder gemmer alt i ~/Library/Messages/chat.db (SQLite). Kræver "Fuld diskadgang" til Terminal/Python.
# Vi læser KUN (mode=ro). Afsendelse sker gennem Beskeder-appen med AppleScript og bekræftes her på Mac'en,
# medmindre kontakten står i "sms_auto_contacts" (kontakter du selv har godkendt til automatiske svar).
MESSAGES_DB = "~/Library/Messages/chat.db"
APPLE_EPOCH = 978307200            # 2001-01-01 i Unix-tid


def norm_contact(s: str) -> str:
    """+45 12 34 56 78 / 12345678 → +4512345678 (danske numre uden landekode får +45). Ren funktion."""
    if "@" in str(s):
        return str(s).strip().lower()
    t = "".join(ch for ch in str(s) if ch.isdigit() or ch == "+")
    if t.startswith("00"):
        t = "+" + t[2:]
    if not t.startswith("+") and len(t) == 8:
        t = "+45" + t
    return t


def text_from_attributed(blob: bytes | None) -> str:
    """Nyere macOS gemmer teksten i attributedBody (NSAttributedString, typedstream). Træk den læsbare tekst ud. Ren funktion."""
    if not blob:
        return ""
    b = bytes(blob)
    i = b.find(b"NSString")
    if i < 0:
        return ""
    j = b.find(b"+", i)                # længde-præfiks følger efter '+'
    if j < 0:
        return ""
    n = b[j + 1]
    start = j + 2
    if n == 0x81:                      # længde i de næste 2 bytes (little endian)
        n = int.from_bytes(b[j + 2:j + 4], "little")
        start = j + 4
    return b[start:start + n].decode("utf-8", errors="replace")


def apple_time(v) -> str:
    try:
        x = int(v or 0)
    except (TypeError, ValueError):
        return ""
    if x > 10**12:                      # nanosekunder siden 2001
        x //= 1_000_000_000
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(x + APPLE_EPOCH)) if x else ""


def sms_read(a, ctx):
    import sqlite3
    path = Path(os.path.expanduser(ctx.cfg.get("messages_db") or MESSAGES_DB))
    if not path.exists():
        raise ActionError("Fandt ikke Beskeder-databasen. Er Beskeder slået til på denne Mac?")
    limit = max(1, min(int(a.get("limit") or 20), 100))
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
    except sqlite3.Error as e:
        raise ActionError(f"Kan ikke åbne Beskeder: {e}") from e
    try:
        sql = ("SELECT m.ROWID, m.text, m.attributedBody, m.is_from_me, m.is_read, m.date, h.id "
               "FROM message m LEFT JOIN handle h ON h.ROWID = m.handle_id WHERE m.item_type = 0 ")
        args: list = []
        if str(a.get("unread", "")).lower() in ("true", "1", "ja"):
            sql += "AND m.is_from_me = 0 AND m.is_read = 0 "
        if a.get("contact"):
            sql += "AND h.id LIKE ? "
            args.append("%" + norm_contact(a["contact"]).lstrip("+") + "%")
        rows = con.execute(sql + "ORDER BY m.date DESC LIMIT ?", (*args, limit)).fetchall()
    except sqlite3.OperationalError as e:
        msg = str(e)
        if "unable to open" in msg or "authorization" in msg.lower():
            raise ActionError("macOS blokerer adgangen. Giv Python/Terminal 'Fuld diskadgang' under Systemindstillinger → "
                              "Anonymitet og sikkerhed.") from e
        raise ActionError(f"Beskeder: {msg}") from e
    finally:
        con.close()
    out = [{"id": r[0], "text": (r[1] or text_from_attributed(r[2]))[:1000], "from_me": bool(r[3]), "read": bool(r[4]),
            "at": apple_time(r[5]), "contact": r[6] or ""} for r in rows]
    return {"messages": [m for m in out if m["text"]]}


def sms_send(a, ctx):
    to, text = norm_contact(a["to"]), str(a["text"]).strip()
    if not to or not text:
        raise ActionError("Mangler modtager eller tekst")
    auto = {norm_contact(x) for x in ctx.cfg.get("sms_auto_contacts") or []}
    if to not in auto and not confirm_dialog(ctx, f"Jarvis vil sende en SMS til {to}:\n\n{text[:500]}"):
        raise ActionError("Afvist på Mac'en")
    script = (f'tell application "Messages"\n'
              f'  set s to 1st account whose service type = iMessage\n'
              f'  try\n    send {q(text)} to participant {q(to)} of s\n'
              f'  on error\n    set s to 1st account whose service type = SMS\n    send {q(text)} to participant {q(to)} of s\n'
              f'  end try\nend tell')
    ctx.osa(script, timeout=30)
    return {"sent": True, "to": to, "auto": to in auto}


EBOKS_DIRS = ["~/Documents/e-Boks", "~/Documents/Postboks", "~/e-Boks", "~/Postboks"]


def eboks_list(a, ctx):
    """Breve fra e-Boks-mappen. e-Boks har ikke et åbent API: mappen holdes opdateret af fx Postboks (Mac-app) eller
    Net-Eboks (eboks2pop/downloader). Vi læser PDF-teksten med macOS' PDFKit."""
    dirs = [ctx.cfg.get("eboks_folder")] if ctx.cfg.get("eboks_folder") else EBOKS_DIRS
    root = next((Path(os.path.expanduser(d)) for d in dirs if d and Path(os.path.expanduser(d)).is_dir()), None)
    if not root:
        raise ActionError("Ingen e-Boks-mappe fundet. Installér Postboks eller Net-Eboks, og sæt 'eboks_folder' i config.")
    days = max(1, min(int(a.get("days") or 14), 365))
    cutoff = time.time() - days * 86400
    query = str(a.get("query") or "").lower()
    files = sorted((p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in (".pdf", ".txt", ".html", ".eml")
                    and p.stat().st_mtime >= cutoff), key=lambda p: p.stat().st_mtime, reverse=True)[:25]
    out = []
    for p in files:
        text = ""
        if p.suffix.lower() == ".pdf":
            js = ("ObjC.import('PDFKit');var d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(" + q(str(p)) + "));"
                  "d ? d.string.js : ''")
            try:
                text = ctx.sh(["osascript", "-l", "JavaScript", "-e", js], timeout=20)
            except ActionError:
                text = ""
        else:
            text = p.read_text(errors="replace")
        if query and query not in (p.name + text).lower():
            continue
        out.append({"file": p.name, "folder": p.parent.name, "date": time.strftime("%Y-%m-%d", time.localtime(p.stat().st_mtime)),
                    "text": text[:3000]})
    return {"folder": str(root), "letters": out[:15]}


def speak_audio(a, ctx):
    """Lav naturlig tale med Røst og send lyden til appen (spilles på telefonen). Læser kun – ændrer intet."""
    from jarvis_mac import roest
    if not roest.installed():
        raise ActionError("Røst er ikke installeret på Mac'en. Kør:  cd ~/jarvis/mac && ./install.sh --roest")
    try:
        return roest.speak_audio(a, ctx)
    except RuntimeError as e:
        raise ActionError(str(e)) from None


# ------------------------------------------------------------------ 7.0: fuld styring (mus, rul, autopilot, e-Boks)
def _client(ctx):
    from jarvis_mac.client import Client
    return Client(ctx.cfg["server"], ctx.cfg.get("token", ""))


def _tell(ctx, text: str) -> None:
    """Besked til dig: notifikation på Mac'en + push på telefonen (hvis notifikationer er slået til i appen)."""
    try:
        if ctx.pc:
            from jarvis_mac import pc
            pc.HANDLERS["notify"]({"text": text[:200]}, ctx)
        else:
            ctx.osa(f"display notification {q(text[:200])} with title \"Jarvis\" sound name \"Glass\"")
    except Exception:  # noqa: BLE001 – beskeden på skærmen er en bonus
        pass
    try:
        _client(ctx).call("POST", "/api/device/tell", {"text": text[:400]}, timeout=15)
    except Exception:  # noqa: BLE001 – telefonen er en bonus
        pass


def _ask(ctx):
    def ask(goal, app, elements, history, step, max_steps):
        r = _client(ctx).call("POST", "/api/device/step", {"goal": goal, "app": app, "elements": elements, "history": history,
                                                            "step": step, "max_steps": max_steps}, timeout=90)
        return (r or {}).get("text", "")
    return ask


def click(a, ctx):
    from jarvis_mac import autopilot as ap
    if str(a.get("text") or "").strip():
        els, _ = ap.observe(ctx)
        want = str(a["text"]).strip().lower()
        el = next((e for e in els if e["text"].lower() == want), None) or next((e for e in els if want in e["text"].lower()), None)
        if not el:
            raise ActionError(f"Fandt ikke “{a['text']}” på skærmen")
        x, y = el["x"], el["y"]
    else:
        x, y = int(float(a["x"])), int(float(a["y"]))
    ap.mouse_click(x, y, str(a.get("double")).lower() == "true", str(a.get("right")).lower() == "true")
    return {"clicked": [x, y]}


def scroll(a, ctx):
    from jarvis_mac import autopilot as ap
    ap.mouse_scroll(int(float(a.get("amount") or -5)))
    return {"scrolled": int(float(a.get("amount") or -5))}


def computer_task(a, ctx):
    return run_task(a, ctx)


def run_task(a, ctx, io=None):
    """En hel opgave med autopiloten – ens på alle systemer (io = øjne og hænder)."""
    from jarvis_mac import autopilot as ap
    task = str(a["task"])
    steps = max(3, min(60, int(float(a.get("max_steps") or 30))))
    res = ap.run(task, ctx, _ask(ctx), lambda t: _tell(ctx, t), start_url=str(a.get("start_url") or ""), max_steps=steps, io=io, tick=ctx.tick)
    import re
    shown = re.sub(r"(N[ØO]GLE|CLIENT_ID|CLIENT_SECRET)\s*:\s*\S+", r"\1: [skjult]", res["result"])   # nøgler vises aldrig i notifikationer
    _tell(ctx, "Færdig: " + shown[:160])
    return res


def eboks_fetch(a, ctx):
    from jarvis_mac import autopilot as ap
    days = max(1, min(int(float(a.get("days") or 30)), 365))
    res = ap.run(ap.eboks_goal(days, str(ctx.cfg.get("mitid_user") or "")), ctx, _ask(ctx), lambda t: _tell(ctx, t), max_steps=45)
    return {"letters_text": res["result"], "steps": res["steps"], "image": res.get("image")}


# ------------------------------------------------------------------ enheder på netværket (TV, radio, højttalere … se net.py)
def _net(fn):
    def run(a, ctx):
        from jarvis_mac import net
        try:
            return getattr(net, fn)(a, ctx)
        except net.NetError as e:
            raise ActionError(str(e)) from None
    return run


def net_mirror(a, ctx):
    """Del Mac'ens skærm til et TV/en AirPlay-enhed (macOS' Skærmdublering, klikket af autopiloten)."""
    import platform

    from jarvis_mac import autopilot as ap
    from jarvis_mac import net
    if platform.system() != "Darwin":
        raise ActionError("Skærmdeling kræver, at hjemmebasen er en Mac")
    try:
        d, _ = net._known(a)
    except net.NetError as e:
        raise ActionError(str(e)) from None
    if "airplay" not in d.get("protocols", []):
        raise ActionError(f"{d['name']} tager ikke imod AirPlay. Skærmdeling fra Mac'en kræver et Apple TV eller et TV med AirPlay")
    res = ap.run(net.mirror_goal(d["name"]), ctx, _ask(ctx), lambda t: _tell(ctx, t), max_steps=12)
    return {"result": res["result"], "steps": res["steps"], "log": res.get("log", []), "device": d["name"]}


HANDLERS: dict[str, Callable[[dict, Ctx], dict]] = {
    "look": look, "frontmost": frontmost, "list_apps": list_apps, "battery": battery, "notify": notify, "say": say,
    "open_url": open_url, "open_app": open_app, "volume": volume, "media": media, "clipboard_read": clipboard_read,
    "clipboard_write": clipboard_write, "list_dir": list_dir, "read_file": read_file, "type_text": type_text,
    "hotkey": hotkey, "run_shortcut": run_shortcut, "generate_image": generate_image, "shell": shell,
    "ha_states": ha_states, "ha_service": ha_service, "ha_overview": ha_overview, "ha_camera": ha_camera, "browser_task": browser_task,
    "sms_read": sms_read, "sms_send": sms_send, "eboks_list": eboks_list, "speak_audio": speak_audio,
    "file_get": file_get, "file_put": file_put, "file_op": file_op, "remote_start": remote_start,
    "click": click, "scroll": scroll, "computer_task": computer_task, "eboks_fetch": eboks_fetch,
    "net_scan": _net("act_scan"), "net_control": _net("act_control"), "net_play": _net("act_play"), "net_mirror": net_mirror,
}


from jarvis_mac import android as _android  # noqa: E402
from jarvis_mac import shortcuts as _shortcuts  # noqa: E402
from jarvis_mac import update as _update  # noqa: E402

HANDLERS.update(_android.HANDLERS)
HANDLERS["iphone_shortcuts"] = _shortcuts.build_iphone_shortcuts
HANDLERS["self_update"] = _update.self_update


def execute(action: str, args: dict, ctx: Ctx) -> tuple[bool, dict, str]:
    """(ok, resultat, fejl). Kontrollerer at handlingen er slået til på DENNE Mac."""
    from jarvis_mac.config import capabilities
    if action not in HANDLERS:
        return False, {}, f"Ukendt handling: {action}"
    if action not in capabilities(ctx.cfg):
        return False, {}, f"'{action}' er slået fra på denne Mac"
    try:
        fn = HANDLERS[action]
        if ctx.pc:
            from jarvis_mac import pc
            fn = pc.HANDLERS.get(action, fn)
        return True, fn(args or {}, ctx), ""
    except (ActionError, _android.AdbError) as e:
        return False, {}, str(e)
    except subprocess.TimeoutExpired:
        return False, {}, "Tog for lang tid"
    except KeyError as e:
        return False, {}, f"Mangler argument: {e}"
    except Exception as e:  # noqa: BLE001
        return False, {}, f"{type(e).__name__}: {e}"[:500]
