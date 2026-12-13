"""Android via ADB (Android Debug Bridge) – the Android half of the Universal Phone Bridge, run on the Mac.

Free and official: ADB is part of Google's Android platform-tools. If it is missing, the Mac fetches Google's own
platform-tools zip by itself (no Homebrew, no sudo) into ~/.jarvis-mac/platform-tools.

Finding and connecting is automatic: phones with Wireless debugging announce themselves on the network (mDNS);
the Mac sees them, pairs with the QR code shown in the app, and from then on reconnects by itself whenever the phone
is on the network – also when its address/port changes. The ONE thing that cannot be automated is the owner's own
consent on the phone (turn on Wireless debugging once and scan the QR code, or tap "Allow" for USB). Nothing here
bypasses that.

Safety enforced HERE on the Mac, whatever the server says:
  · finding/pairing is on by default; controlling a phone needs the phone on this Mac's allow-list AND the
    permission/approval on the server,
  · only phones in config "android_devices" (stable ids added by a successful pairing/USB approval) are ever addressed,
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
PAIR_NAME = re.compile(r"^jarvis-[a-z0-9]{6}$")
PAIR_PASSWORD = re.compile(r"^[A-Za-z0-9]{8,20}$")
TOOLS_URL = "https://dl.google.com/android/repository/platform-tools-latest-{os}.zip"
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
def parse_mdns(out: str) -> list[dict]:
    """`adb mdns services` → [{"name", "type": "connect"|"pairing", "address"}]. Pure."""
    rows = []
    for line in (out or "").splitlines():
        parts = line.split()
        if len(parts) < 3 or not HOSTPORT.match(parts[-1]):
            continue
        kind = "connect" if "_adb-tls-connect" in parts[1] else "pairing" if "_adb-tls-pairing" in parts[1] else ""
        if kind:
            rows.append({"name": parts[0], "type": kind, "address": parts[-1]})
    return rows


def stable_id(service_name: str) -> str:
    """'adb-2B101FDH200A9F-xUjpbH' → '2B101FDH200A9F' (the phone's serial; the address and port change, this does not)."""
    n = str(service_name or "")
    if not n.startswith("adb-") or n.count("-") < 2:
        return ""
    return n[4:].rsplit("-", 1)[0]


def qr_payload(name: str, password: str) -> str:
    """What the phone's 'Pair device with QR code' scanner expects (the same format Android Studio uses)."""
    return f"WIFI:T:ADB;S:{name};P:{password};;"


def _download(url: str, dest: Path) -> None:      # replaced in tests
    import urllib.request
    with urllib.request.urlopen(url, timeout=120) as r, open(dest, "wb") as f:  # noqa: S310 – fixed Google URL
        shutil.copyfileobj(r, f)


def install_platform_tools(home: Path, system: str) -> str:
    """Fetch Google's platform-tools for this OS into home/platform-tools and return the adb path."""
    import zipfile
    osname = {"darwin": "darwin", "linux": "linux", "windows": "windows"}.get(system.lower())
    if not osname:
        raise AdbError(f"Ukendt styresystem: {system}")
    home.mkdir(parents=True, exist_ok=True)
    z = home / "platform-tools.zip"
    _download(TOOLS_URL.format(os=osname), z)
    with zipfile.ZipFile(z) as zf:
        for m in zf.namelist():
            if m.startswith("/") or ".." in m:
                raise AdbError("Ugyldig fil i platform-tools")
        zf.extractall(home)
    z.unlink(missing_ok=True)
    adb = home / "platform-tools" / ("adb.exe" if osname == "windows" else "adb")
    if not adb.exists():
        raise AdbError("platform-tools blev hentet, men adb mangler")
    adb.chmod(0o755)
    return str(adb)


def _adb(ctx) -> str:
    path = ctx.cfg.get("adb_path") or shutil.which("adb")
    if path:
        return path
    import platform

    from jarvis_mac import config
    local = config.HOME / "platform-tools" / ("adb.exe" if platform.system() == "Windows" else "adb")
    if local.exists():
        return str(local)
    if ctx.cfg.get("android_auto_install", True) and not ctx.cfg.get("_test"):
        return install_platform_tools(config.HOME, platform.system())
    raise AdbError("ADB mangler, og automatisk hentning er slået fra (android_auto_install)")


def _save(ctx) -> None:
    if ctx.cfg.get("token") and not ctx.cfg.get("_test"):
        from jarvis_mac import config
        config.save({k: v for k, v in ctx.cfg.items() if not k.startswith("_")})


def _remember(ctx, ident: str) -> None:
    devs = ctx.cfg.setdefault("android_devices", [])
    if ident and ident not in devs:
        devs.append(ident)
        _save(ctx)


def _mdns(ctx) -> list[dict]:
    try:
        return parse_mdns(ctx.sh([_adb(ctx), "mdns", "services"], timeout=15))
    except Exception:  # noqa: BLE001 – an adb without mDNS support simply finds nothing over Wi-Fi
        return []


def resolve(ctx, ident: str) -> str:
    """Stable id (or legacy address) → the address adb uses right now. Reconnects by itself over Wi-Fi."""
    adb = _adb(ctx)
    live = {d["serial"]: d for d in parse_devices(ctx.sh([adb, "devices", "-l"]))}
    if live.get(ident, {}).get("state") == "device":
        return ident                                       # USB (serial) or a legacy ip:port that is connected
    for svc in _mdns(ctx):
        if svc["type"] == "connect" and stable_id(svc["name"]) == ident:
            if live.get(svc["address"], {}).get("state") != "device":
                ctx.sh([adb, "connect", svc["address"]], timeout=20)
            return svc["address"]
    if HOSTPORT.match(ident):
        ctx.sh([adb, "connect", ident], timeout=20)
        return ident
    raise AdbError("Telefonen er ikke på netværket lige nu (er den tændt, på samme Wi-Fi og med Trådløs fejlretning slået til?)")


def _target(ctx, ident) -> str:
    return resolve(ctx, check_serial(ident, _allowed(ctx)))


def android_discover(a, ctx):
    """Find phones by themselves: already approved ones are (re)connected; new ones are listed so the app can offer
    QR pairing (Wi-Fi) or one-tap approval (USB, where the owner already tapped 'Allow' on the phone)."""
    adb = _adb(ctx)
    allowed = set(_allowed(ctx))
    found: dict[str, dict] = {}
    for svc in _mdns(ctx):
        sid = stable_id(svc["name"])
        if svc["type"] == "connect" and sid:
            found[sid] = {"id": sid, "transport": "wifi", "address": svc["address"], "approved": sid in allowed}
            if sid in allowed:
                try:
                    ctx.sh([adb, "connect", svc["address"]], timeout=20)
                except Exception:  # noqa: BLE001
                    pass
    for d in parse_devices(ctx.sh([adb, "devices", "-l"])):
        if d["transport"] == "usb":
            found.setdefault(d["serial"], {"id": d["serial"], "transport": "usb", "address": d["serial"],
                                           "approved": d["serial"] in allowed, "state": d["state"], "model": d["model"]})
        elif d["serial"] in allowed:                       # legacy ip:port entries
            found.setdefault(d["serial"], {"id": d["serial"], "transport": "wifi", "address": d["serial"], "approved": True})
    for f in list(found.values())[:8]:
        if f["approved"] or (f["transport"] == "usb" and f.get("state") == "device"):
            try:
                f["model"] = f.get("model") or ctx.sh([adb, "-s", f["address"], "shell", "getprop", "ro.product.model"], timeout=10)
            except Exception:  # noqa: BLE001
                f.setdefault("model", "")
    return {"phones": list(found.values()), "mdns": bool(_mdns(ctx)) or None}


def android_qr_pair(a, ctx):
    """Wait for the phone that scanned the app's QR code, pair, connect and approve it on this Mac."""
    import time
    name, pw = str(a.get("name", "")), str(a.get("password", ""))
    if not PAIR_NAME.match(name) or not PAIR_PASSWORD.match(pw):
        raise AdbError("Ugyldig parringskode")
    adb = _adb(ctx)
    wait = max(10, min(150, int(a.get("wait", 120) or 120)))
    sleep = ctx.cfg.get("_sleep") or time.sleep
    svc = None
    for _ in range(wait // 2):                              # ~wait seconds, in 2-second steps
        svc = next((x for x in _mdns(ctx) if x["type"] == "pairing" and x["name"] == name), None)
        if svc:
            break
        sleep(2)
    if not svc:
        raise AdbError("Telefonen scannede ikke QR-koden i tide. Åbn Trådløs fejlretning → Par enhed med QR-kode, og prøv igen.")
    out = ctx.sh([adb, "pair", svc["address"], pw], timeout=30)
    if "Successfully paired" not in out:
        raise AdbError(out[:200] or "Parringen mislykkedes")
    ip = svc["address"].rsplit(":", 1)[0]
    conn = None
    for _ in range(15):                                     # the phone announces its connect service right after
        conn = next((x for x in _mdns(ctx) if x["type"] == "connect" and x["address"].rsplit(":", 1)[0] == ip), None)
        if conn:
            break
        sleep(2)
    if not conn:
        raise AdbError("Parret, men telefonen viste sig ikke på netværket bagefter – tjek at Trådløs fejlretning stadig er slået til")
    ctx.sh([adb, "connect", conn["address"]], timeout=20)
    sid = stable_id(conn["name"]) or ctx.sh([adb, "-s", conn["address"], "shell", "getprop", "ro.serialno"])
    _remember(ctx, sid)
    model = ctx.sh([adb, "-s", conn["address"], "shell", "getprop", "ro.product.model"])
    version = ctx.sh([adb, "-s", conn["address"], "shell", "getprop", "ro.build.version.release"])
    return {"id": sid, "model": model, "android": version, "transport": "wifi"}


def android_adopt(a, ctx):
    """USB: a phone on the cable where the owner already tapped 'Allow USB debugging' → approve it here."""
    sid = str(a.get("id", ""))
    if not SERIAL.match(sid):
        raise AdbError("Ugyldigt enheds-id")
    live = {d["serial"]: d for d in parse_devices(ctx.sh([_adb(ctx), "devices", "-l"]))}
    d = live.get(sid)
    if not d or d["transport"] != "usb":
        raise AdbError("Telefonen er ikke tilsluttet med kabel")
    if d["state"] != "device":
        raise AdbError("Tryk 'Tillad' på telefonen (USB-fejlretning) og prøv igen")
    _remember(ctx, sid)
    return {"id": sid, "model": d["model"], "transport": "usb"}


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
    try:                                   # fast id (serienummer), så en ny adresse/port ikke gør telefonen ukendt
        sid = ctx.sh([_adb(ctx), "-s", hp, "shell", "getprop", "ro.serialno"]).strip() or hp
    except Exception:  # noqa: BLE001
        sid = hp
    _remember(ctx, sid if SERIAL.match(sid) else hp)
    return {"connected": True, "serial": sid}


def android_info(a, ctx):
    s = _target(ctx, a.get("serial"))
    adb = _adb(ctx)
    model = ctx.sh([adb, "-s", s, "shell", "getprop", "ro.product.model"])
    version = ctx.sh([adb, "-s", s, "shell", "getprop", "ro.build.version.release"])
    bat = parse_battery(ctx.sh([adb, "-s", s, "shell", "dumpsys", "battery"]))
    return {"serial": s, "model": model, "android": version, "battery": bat}


def android_screenshot(a, ctx):
    s = _target(ctx, a.get("serial"))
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
    s = _target(ctx, a.get("serial"))
    pkg = str(a.get("package", ""))
    if not PACKAGE.match(pkg):
        raise AdbError("Ugyldigt app-navn (fx com.spotify.music)")
    ctx.sh([_adb(ctx), "-s", s, "shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"])
    return {"launched": pkg}


def android_input(a, ctx):
    """tap x,y · swipe x1,y1,x2,y2 · text "…" · key home/back/…"""
    s = _target(ctx, a.get("serial"))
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
    s = _target(ctx, a.get("serial"))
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
    s = _target(ctx, a.get("serial"))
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
    s = _target(ctx, a.get("serial"))
    out = ctx.sh([_adb(ctx), "-s", s, "shell", "dumpsys", "notification", "--noredact"], timeout=20)
    return {"notifications": parse_notifications(out, int(a.get("limit", 20) or 20))}


def android_forget(a, ctx):
    """Revocation: remove the phone from this Mac's allow-list and disconnect it."""
    s = str(a.get("serial", ""))
    if not SERIAL.match(s):
        raise AdbError("Ugyldigt enheds-id")
    devs = [x for x in (ctx.cfg.get("android_devices") or []) if x != s]
    ctx.cfg["android_devices"] = devs
    _save(ctx)
    try:
        addr = next((x["address"] for x in _mdns(ctx) if stable_id(x["name"]) == s), s)
        ctx.sh([_adb(ctx), "disconnect", addr], timeout=10)
    except Exception:  # noqa: BLE001 – already gone is fine
        pass
    return {"forgotten": s}


HANDLERS = {"android_discover": android_discover, "android_qr_pair": android_qr_pair, "android_adopt": android_adopt,
            "android_forget": android_forget, "android_devices": android_devices, "android_pair": android_pair, "android_connect": android_connect,
            "android_info": android_info, "android_screenshot": android_screenshot, "android_launch": android_launch,
            "android_input": android_input, "android_pull": android_pull, "android_push": android_push,
            "android_notifications": android_notifications}
