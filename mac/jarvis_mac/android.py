"""Android via ADB (Android Debug Bridge) – the Android half of the Universal Phone Bridge, run on the Mac.

Free and official: ADB is part of Google's Android platform-tools (`brew install android-platform-tools`).
The phone must have Developer options → Wireless debugging (Android 11+) or USB debugging turned on by its owner;
the first connection shows a prompt on the phone that the owner must accept. Nothing here can bypass that.

Safety enforced HERE on the Mac, whatever the server says:
  · off by default (config "android": false); `./install.sh --android` turns it on,
  · only phones in config "android_devices" (added by a successful pairing/connection) are ever addressed,
  · commands are argument lists – never a shell string – so text from the server cannot inject shell commands,
  · no "adb shell <anything>": only the fixed operations below,
  · file pulls only from /sdcard/{DCIM,Pictures,Download,Documents,Movies}; pushes only into /sdcard/Download/Jarvis.
"""
from __future__ import annotations

import base64
import re
import shutil
import tempfile
from pathlib import Path

SERIAL = re.compile(r"^[A-Za-z0-9._:\-]{3,64}$")
HOSTPORT = re.compile(r"^(\d{1,3}(?:\.\d{1,3}){3}|[A-Za-z0-9.\-]{1,63}):(\d{2,5})$")
PACKAGE = re.compile(r"^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$")
KEYS = {"home": "KEYCODE_HOME", "back": "KEYCODE_BACK", "enter": "KEYCODE_ENTER", "menu": "KEYCODE_MENU", "recents": "KEYCODE_APP_SWITCH",
        "volume_up": "KEYCODE_VOLUME_UP", "volume_down": "KEYCODE_VOLUME_DOWN", "mute": "KEYCODE_VOLUME_MUTE", "power": "KEYCODE_POWER",
        "play_pause": "KEYCODE_MEDIA_PLAY_PAUSE", "next": "KEYCODE_MEDIA_NEXT", "previous": "KEYCODE_MEDIA_PREVIOUS"}
PULL_ROOTS = ("/sdcard/DCIM/", "/sdcard/Pictures/", "/sdcard/Download/", "/sdcard/Documents/", "/sdcard/Movies/")
PUSH_DIR = "/sdcard/Download/Jarvis/"
MAX_FILE = 25 * 1024 * 1024


class AdbError(Exception):
    pass


# ------------------------------------------------------------------ pure helpers (tests/test_android.py)
def parse_devices(out: str) -> list[dict]:
    """`adb devices -l` → [{"serial", "state", "model", "transport"}]."""
    rows = []
    for line in (out or "").splitlines()[1:]:
        parts = line.split()
        if len(parts) < 2:
            continue
        info = dict(p.split(":", 1) for p in parts[2:] if ":" in p)
        rows.append({"serial": parts[0], "state": parts[1], "model": info.get("model", "").replace("_", " "),
                     "transport": "wifi" if ":" in parts[0] else "usb"})
    return rows


def input_text_arg(text: str) -> str:
    """Text for `adb shell input text` – spaces become %s, shell metacharacters are refused (the arg list prevents injection,
    but Android's `input` itself splits on some characters)."""
    t = str(text or "")[:500]
    if re.search(r"[\"'`$\\;&|<>(){}\n\r]", t):
        raise AdbError("Teksten indeholder tegn, der ikke kan skrives sikkert via ADB – skriv den selv på telefonen")
    return t.replace(" ", "%s")


def check_serial(serial: str, allowed: list[str]) -> str:
    s = str(serial or "").strip()
    if not SERIAL.match(s):
        raise AdbError("Ugyldigt enheds-id")
    if s not in (allowed or []):
        raise AdbError("Telefonen er ikke godkendt på denne Mac – forbind den først (Infrastruktur → Telefoner)")
    return s


def check_pull(path: str) -> str:
    p = str(path or "")
    if ".." in p or not p.startswith(PULL_ROOTS):
        raise AdbError("Jarvis henter kun filer fra Billeder, Kamera, Hentet, Dokumenter og Film på telefonen")
    return p


def parse_battery(out: str) -> dict:
    vals = dict(re.findall(r"^\s*(level|status|AC powered|USB powered|temperature):\s*(\S+)", out or "", re.M))
    return {"level": int(vals["level"]) if vals.get("level", "").isdigit() else None,
            "charging": vals.get("AC powered") == "true" or vals.get("USB powered") == "true"}


def parse_notifications(out: str, limit: int = 20) -> list[dict]:
    """Package + title only (from `dumpsys notification --noredact`) – text bodies are NOT returned (privacy)."""
    items = []
    for m in re.finditer(r"pkg=([\w.]+).*?android\.title=String \(([^)]{0,120})\)", out or "", re.S):
        items.append({"app": m.group(1), "title": m.group(2)})
        if len(items) >= limit:
            break
    return items


# ------------------------------------------------------------------ actions (args, ctx) → dict
def _adb(ctx) -> str:
    path = ctx.cfg.get("adb_path") or shutil.which("adb")
    if not path:
        raise AdbError("ADB er ikke installeret på Mac'en: brew install android-platform-tools")
    return path


def _allowed(ctx) -> list[str]:
    return list(ctx.cfg.get("android_devices") or [])


def android_devices(a, ctx):
    rows = parse_devices(ctx.sh([_adb(ctx), "devices", "-l"]))
    allowed = set(_allowed(ctx))
    return {"devices": [{**r, "approved": r["serial"] in allowed} for r in rows]}


def android_pair(a, ctx):
    """Wireless debugging: the phone shows 'Pair device with pairing code' → host:port + 6-digit code."""
    hp, code = str(a.get("host_port", "")), str(a.get("code", ""))
    if not HOSTPORT.match(hp) or not re.fullmatch(r"\d{6}", code):
        raise AdbError("Skriv adresse:port og den 6-cifrede kode fra telefonens 'Trådløs fejlretning'")
    out = ctx.sh([_adb(ctx), "pair", hp, code], timeout=30)
    if "Successfully paired" not in out:
        raise AdbError(out[:200] or "Parringen mislykkedes")
    return {"paired": True, "text": out[:200]}


def android_connect(a, ctx):
    hp = str(a.get("host_port", ""))
    if not HOSTPORT.match(hp):
        raise AdbError("Skriv telefonens adresse:port fra 'Trådløs fejlretning'")
    out = ctx.sh([_adb(ctx), "connect", hp], timeout=20)
    if "connected" not in out.lower() or "unable" in out.lower() or "failed" in out.lower():
        raise AdbError(out[:200] or "Kunne ikke forbinde")
    devs = ctx.cfg.setdefault("android_devices", [])
    if hp not in devs:                     # godkendt på DENNE Mac fra nu af (gemmes i ~/.jarvis-mac/config.json)
        devs.append(hp)
        if ctx.cfg.get("token") and not ctx.cfg.get("_test"):
            from jarvis_mac import config
            config.save({k: v for k, v in ctx.cfg.items() if not k.startswith("_")})
    return {"connected": True, "serial": hp}


def android_info(a, ctx):
    s = check_serial(a.get("serial"), _allowed(ctx))
    adb = _adb(ctx)
    model = ctx.sh([adb, "-s", s, "shell", "getprop", "ro.product.model"])
    version = ctx.sh([adb, "-s", s, "shell", "getprop", "ro.build.version.release"])
    bat = parse_battery(ctx.sh([adb, "-s", s, "shell", "dumpsys", "battery"]))
    return {"serial": s, "model": model, "android": version, "battery": bat}


def android_screenshot(a, ctx):
    s = check_serial(a.get("serial"), _allowed(ctx))
    with tempfile.TemporaryDirectory() as d:
        dest = Path(d) / "screen.png"
        ctx.sh([_adb(ctx), "-s", s, "shell", "screencap", "-p", "/sdcard/Download/.jarvis_screen.png"])
        ctx.sh([_adb(ctx), "-s", s, "pull", "/sdcard/Download/.jarvis_screen.png", str(dest)])
        ctx.sh([_adb(ctx), "-s", s, "shell", "rm", "-f", "/sdcard/Download/.jarvis_screen.png"])
        data = dest.read_bytes() if dest.exists() else b""
    if not data:
        raise AdbError("Intet skærmbillede modtaget")
    return {"image": base64.b64encode(data).decode(), "mime": "image/png", "bytes": len(data)}


def android_launch(a, ctx):
    s = check_serial(a.get("serial"), _allowed(ctx))
    pkg = str(a.get("package", ""))
    if not PACKAGE.match(pkg):
        raise AdbError("Ugyldigt app-navn (fx com.spotify.music)")
    ctx.sh([_adb(ctx), "-s", s, "shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"])
    return {"launched": pkg}


def android_input(a, ctx):
    """tap x,y · swipe x1,y1,x2,y2 · text "…" · key home/back/…"""
    s = check_serial(a.get("serial"), _allowed(ctx))
    kind = str(a.get("kind", ""))
    base = [_adb(ctx), "-s", s, "shell", "input"]
    if kind == "tap":
        x, y = int(a.get("x", -1)), int(a.get("y", -1))
        if not (0 <= x <= 5000 and 0 <= y <= 5000):
            raise AdbError("Ugyldigt punkt")
        ctx.sh(base + ["tap", str(x), str(y)])
    elif kind == "swipe":
        pts = [int(a.get(k, -1)) for k in ("x1", "y1", "x2", "y2")]
        if any(not 0 <= v <= 5000 for v in pts):
            raise AdbError("Ugyldigt stryg")
        ctx.sh(base + ["swipe", *map(str, pts), "300"])
    elif kind == "text":
        ctx.sh(base + ["text", input_text_arg(a.get("text", ""))])
    elif kind == "key":
        k = KEYS.get(str(a.get("key", "")).lower())
        if not k:
            raise AdbError(f"Ukendt tast. Brug en af: {', '.join(KEYS)}")
        ctx.sh(base + ["keyevent", k])
    else:
        raise AdbError("kind skal være tap, swipe, text eller key")
    return {"ok": True, "kind": kind}


def android_pull(a, ctx):
    s = check_serial(a.get("serial"), _allowed(ctx))
    src = check_pull(a.get("path", ""))
    with tempfile.TemporaryDirectory() as d:
        dest = Path(d) / Path(src).name
        ctx.sh([_adb(ctx), "-s", s, "pull", src, str(dest)], timeout=120)
        if not dest.exists():
            raise AdbError("Filen blev ikke hentet")
        if dest.stat().st_size > MAX_FILE:
            raise AdbError("Filen er større end 25 MB")
        return {"name": dest.name, "data": base64.b64encode(dest.read_bytes()).decode(), "bytes": dest.stat().st_size}


def android_push(a, ctx):
    s = check_serial(a.get("serial"), _allowed(ctx))
    name = re.sub(r"[^A-Za-z0-9._-]", "_", str(a.get("name") or "fil"))[:80]
    raw = base64.b64decode(str(a.get("data", "")), validate=True)
    if len(raw) > MAX_FILE:
        raise AdbError("Filen er større end 25 MB")
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / name
        src.write_bytes(raw)
        ctx.sh([_adb(ctx), "-s", s, "shell", "mkdir", "-p", PUSH_DIR])
        ctx.sh([_adb(ctx), "-s", s, "push", str(src), PUSH_DIR + name], timeout=120)
    return {"pushed": PUSH_DIR + name, "bytes": len(raw)}


def android_notifications(a, ctx):
    if not ctx.cfg.get("android_notifications", False):
        raise AdbError("Notifikationer fra telefonen er slået fra på Mac'en (config android_notifications)")
    s = check_serial(a.get("serial"), _allowed(ctx))
    out = ctx.sh([_adb(ctx), "-s", s, "shell", "dumpsys", "notification", "--noredact"], timeout=20)
    return {"notifications": parse_notifications(out, int(a.get("limit", 20) or 20))}


def android_forget(a, ctx):
    """Revocation: remove the phone from this Mac's allow-list and disconnect it."""
    s = str(a.get("serial", ""))
    if not SERIAL.match(s):
        raise AdbError("Ugyldigt enheds-id")
    devs = [x for x in (ctx.cfg.get("android_devices") or []) if x != s]
    ctx.cfg["android_devices"] = devs
    if ctx.cfg.get("token") and not ctx.cfg.get("_test"):
        from jarvis_mac import config
        config.save({k: v for k, v in ctx.cfg.items() if not k.startswith("_")})
    try:
        ctx.sh([_adb(ctx), "disconnect", s], timeout=10)
    except Exception:  # noqa: BLE001 – already gone is fine
        pass
    return {"forgotten": s}


HANDLERS = {"android_forget": android_forget, "android_devices": android_devices, "android_pair": android_pair, "android_connect": android_connect,
            "android_info": android_info, "android_screenshot": android_screenshot, "android_launch": android_launch,
            "android_input": android_input, "android_pull": android_pull, "android_push": android_push,
            "android_notifications": android_notifications}
