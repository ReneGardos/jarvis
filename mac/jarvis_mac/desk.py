"""Skærm, mus og tastatur – ens på Mac, Windows og Linux (også en Linux-computer i skyen).

    d = desk()                 # den rigtige udgave til denne computer
    jpg, w, h = d.grab(1280)   # billede af skærmen, højst så bredt
    d.move(x, y); d.button("left", True); d.scroll(-3); d.text("æøå"); d.key("ctrl+s")

Koordinater er skærmpunkter på hele skrivebordet (øverste venstre hjørne er 0,0). Kun Pillow er nødvendig på Windows og Linux;
musen og tastaturet går gennem systemets egne biblioteker (SendInput på Windows, XTest på Linux, Quartz på Mac).
`why()` svarer med en ærlig forklaring, hvis computeren ikke kan styres (fx Wayland) – så lover appen ikke noget, der ikke virker."""
from __future__ import annotations

import ctypes
import ctypes.util
import io
import os
import platform
import shutil
import subprocess
import threading
import time

SYSTEM = platform.system()
KEYS = ("return", "enter", "tab", "space", "backspace", "delete", "esc", "escape", "left", "right", "up", "down", "home", "end",
        "pageup", "pagedown", "insert", *(f"f{i}" for i in range(1, 13)))
MODS = {"ctrl": "ctrl", "control": "ctrl", "shift": "shift", "alt": "alt", "option": "alt", "opt": "alt",
        "cmd": "cmd", "command": "cmd", "win": "win", "windows": "win", "super": "win", "meta": "win"}


class DeskError(Exception):
    """Vises ærligt i appen."""


def parse_keys(keys: str, system: str = SYSTEM) -> tuple[list[str], str]:
    """'cmd+shift+S' → (['ctrl','shift'], 's') på Windows/Linux. "cmd" betyder genvejstasten: ⌘ på Mac, Ctrl andre steder. Ren funktion."""
    raw = str(keys or "").strip().lower()
    parts = [p for p in raw.replace(" ", "").split("+") if p]
    if raw.endswith("+") and raw != "+":
        parts.append("+")
    if raw == "+":
        parts = ["+"]
    if not parts:
        raise DeskError("Ingen taster angivet")
    *mods, key = parts
    out = []
    for m in mods:
        if m not in MODS:
            raise DeskError(f"Ukendt tast: {m}")
        m = MODS[m]
        if m == "cmd" and system != "Darwin":
            m = "ctrl"
        if m == "win" and system == "Darwin":
            m = "cmd"
        if m not in out:
            out.append(m)
    if key in MODS and not mods and MODS[key] in ("win", "cmd"):
        return [], "win"                                   # Windows-/Super-tasten alene åbner menuen
    if len(key) != 1 and key not in KEYS:
        raise DeskError(f"Ukendt tast: {key}")
    return out, {"enter": "return", "escape": "esc"}.get(key, key)


def fit(w: int, h: int, max_w: int) -> tuple[int, int]:
    """Skaleret størrelse, så den længste side højst er max_w. Ren funktion."""
    k = min(1.0, max_w / max(w, h, 1))
    return max(1, round(w * k)), max(1, round(h * k))


class Desk:
    """Fælles for alle systemer. x og y er altid skærmpunkter."""

    def size(self) -> tuple[int, int]:
        raise NotImplementedError

    def image(self):
        """Hele skærmen som et Pillow-billede."""
        raise NotImplementedError

    def grab(self, max_w: int = 1280, quality: int = 55) -> tuple[bytes, int, int]:
        im = self.image().convert("RGB")
        size = fit(im.width, im.height, max_w)
        if size != im.size:
            im = im.resize(size, 2)                        # 2 = BILINEAR (hurtig)
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=quality)
        return buf.getvalue(), size[0], size[1]

    def click(self, x, y, button: str = "left", double: bool = False) -> None:
        self.move(x, y)
        time.sleep(0.03)
        for _ in range(2 if double else 1):
            self.button(button, True)
            time.sleep(0.02)
            self.button(button, False)
            time.sleep(0.04)

    def why(self) -> str:
        return ""

    def release(self) -> None:
        """Slip alt, der kunne være holdt nede (når en fjernsession slutter midt i et træk)."""
        for b in ("left", "right"):
            try:
                if b in self.held:
                    self.button(b, False)
            except Exception:  # noqa: BLE001
                pass

    def __init__(self):
        self.held: set[str] = set()


# ------------------------------------------------------------------ Linux (X11)
KEYSYM = {"return": 0xFF0D, "tab": 0xFF09, "space": 0x20, "backspace": 0xFF08, "delete": 0xFFFF, "esc": 0xFF1B, "left": 0xFF51, "up": 0xFF52,
          "right": 0xFF53, "down": 0xFF54, "home": 0xFF50, "end": 0xFF57, "pageup": 0xFF55, "pagedown": 0xFF56, "insert": 0xFF63,
          "ctrl": 0xFFE3, "shift": 0xFFE1, "alt": 0xFFE9, "win": 0xFFEB, "cmd": 0xFFE3, **{f"f{i}": 0xFFBD + i for i in range(1, 13)}}


def keysym(ch: str) -> int:
    """Tegn → X-tastesymbol. Latin-1 er tegnets nummer; resten er 0x01000000 + Unicode. Ren funktion."""
    if ch in ("\n", "\r"):
        return KEYSYM["return"]
    if ch == "\t":
        return KEYSYM["tab"]
    n = ord(ch)
    return n if 0x20 <= n <= 0x7E or 0xA0 <= n <= 0xFF else 0x01000000 + n


class LinuxDesk(Desk):
    def __init__(self, display: str | None = None):
        super().__init__()
        self.display = display or os.environ.get("DISPLAY") or ""
        self.lock = threading.RLock()
        self._d = None

    def why(self) -> str:
        if os.environ.get("XDG_SESSION_TYPE") == "wayland" and not os.environ.get("JARVIS_FORCE_X11"):
            return ("Denne computer kører Wayland, som ikke lader programmer se og styre skærmen. "
                    "Log ud, og vælg \"Xorg\" (X11) ved tandhjulet på loginskærmen.")
        if not self.display:
            return "Ingen skærm fundet (DISPLAY er tom). På en server uden skærm: kør installationen med --virtuel-skaerm."
        try:
            self._open()
        except DeskError as e:
            return str(e)
        try:
            import PIL  # noqa: F401
        except ImportError:
            return "Pillow mangler – kør installationen igen"
        return ""

    def _open(self):
        if self._d:
            return self._d
        try:
            self.x = ctypes.CDLL(ctypes.util.find_library("X11") or "libX11.so.6")
            self.t = ctypes.CDLL(ctypes.util.find_library("Xtst") or "libXtst.so.6")
        except OSError:
            raise DeskError("Mangler libXtst – kør: sudo apt install libxtst6") from None
        x, vp, ul = self.x, ctypes.c_void_p, ctypes.c_ulong
        x.XOpenDisplay.restype, x.XOpenDisplay.argtypes = vp, [ctypes.c_char_p]
        x.XKeysymToKeycode.restype, x.XKeysymToKeycode.argtypes = ctypes.c_ubyte, [vp, ul]
        x.XkbKeycodeToKeysym.restype, x.XkbKeycodeToKeysym.argtypes = ul, [vp, ctypes.c_ubyte, ctypes.c_uint, ctypes.c_uint]
        x.XGetKeyboardMapping.restype = ctypes.POINTER(ul)
        x.XGetKeyboardMapping.argtypes = [vp, ctypes.c_ubyte, ctypes.c_int, ctypes.POINTER(ctypes.c_int)]
        x.XChangeKeyboardMapping.argtypes = [vp, ctypes.c_int, ctypes.c_int, ctypes.POINTER(ul), ctypes.c_int]
        for f in ("XFlush", "XCloseDisplay", "XFree", "XDefaultScreen"):
            getattr(x, f).argtypes = [vp]
        x.XSync.argtypes = [vp, ctypes.c_int]
        for f in ("XDisplayWidth", "XDisplayHeight"):
            getattr(x, f).argtypes = [vp, ctypes.c_int]
        x.XDisplayKeycodes.argtypes = [vp, ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_int)]
        self.t.XTestFakeMotionEvent.argtypes = [vp, ctypes.c_int, ctypes.c_int, ctypes.c_int, ul]
        self.t.XTestFakeButtonEvent.argtypes = [vp, ctypes.c_uint, ctypes.c_int, ul]
        self.t.XTestFakeKeyEvent.argtypes = [vp, ctypes.c_uint, ctypes.c_int, ul]
        self._d = x.XOpenDisplay(self.display.encode())
        if not self._d:
            raise DeskError(f"Kan ikke få forbindelse til skærmen {self.display}")
        self.spare = None
        return self._d

    def size(self):
        with self.lock:
            d = self._open()
            s = self.x.XDefaultScreen(d)
            return self.x.XDisplayWidth(d, s), self.x.XDisplayHeight(d, s)

    def image(self):
        from PIL import ImageGrab
        try:
            return ImageGrab.grab(xdisplay=self.display)
        except OSError as e:
            raise DeskError(f"Kunne ikke tage billede af skærmen: {e}") from None

    def move(self, x, y):
        with self.lock:
            d = self._open()
            self.t.XTestFakeMotionEvent(d, -1, int(x), int(y), 0)
            self.x.XFlush(d)

    def _btn(self, n: int, down: bool):
        d = self._open()
        self.t.XTestFakeButtonEvent(d, n, 1 if down else 0, 0)
        self.x.XFlush(d)

    def button(self, name, down):
        with self.lock:
            self._btn({"left": 1, "middle": 2, "right": 3}.get(name, 1), down)
        (self.held.add if down else self.held.discard)(name)

    def scroll(self, dy, dx=0):
        with self.lock:
            for n, (pos, neg) in ((dy, (4, 5)), (dx, (7, 6))):
                for _ in range(min(50, abs(int(n)))):
                    b = pos if n > 0 else neg
                    self._btn(b, True)
                    self._btn(b, False)

    def _code(self, sym: int) -> tuple[int, bool]:
        """(tastekode, kræver shift). Findes tegnet ikke på tastaturet, lånes en ledig tast til det."""
        d = self._open()
        kc = self.x.XKeysymToKeycode(d, sym)
        if kc:
            for level in (0, 1):
                if self.x.XkbKeycodeToKeysym(d, kc, 0, level) == sym:
                    return kc, bool(level)
        if self.spare is None:
            lo, hi, per = ctypes.c_int(), ctypes.c_int(), ctypes.c_int()
            self.x.XDisplayKeycodes(d, ctypes.byref(lo), ctypes.byref(hi))
            m = self.x.XGetKeyboardMapping(d, lo.value, hi.value - lo.value + 1, ctypes.byref(per))
            free = [k for k in range(hi.value, lo.value, -1) if all(m[(k - lo.value) * per.value + i] == 0 for i in range(per.value))]
            self.x.XFree(m)
            if not free:
                raise DeskError("Tegnet findes ikke på computerens tastatur")
            self.spare = free[0]
        arr = (ctypes.c_ulong * 2)(sym, sym)
        self.x.XChangeKeyboardMapping(d, self.spare, 2, arr, 1)
        self.x.XSync(d, 0)
        time.sleep(0.04)                                   # programmerne skal nå at høre, at tasten har skiftet betydning
        return self.spare, False

    def _tap(self, kc: int, mods: list[int]):
        d = self._open()
        for m in mods:
            self.t.XTestFakeKeyEvent(d, m, 1, 0)
        self.t.XTestFakeKeyEvent(d, kc, 1, 0)
        self.t.XTestFakeKeyEvent(d, kc, 0, 0)
        for m in reversed(mods):
            self.t.XTestFakeKeyEvent(d, m, 0, 0)
        self.x.XFlush(d)

    def key(self, keys):
        mods, key = parse_keys(keys, "Linux")
        with self.lock:
            d = self._open()
            codes = [self.x.XKeysymToKeycode(d, KEYSYM[m]) for m in mods]
            kc, sh = self._code(KEYSYM[key] if key in KEYSYM else keysym(key))
            if sh and "shift" not in mods:
                codes.append(self.x.XKeysymToKeycode(d, KEYSYM["shift"]))
            self._tap(kc, codes)

    def text(self, s):
        with self.lock:
            d = self._open()
            shift = self.x.XKeysymToKeycode(d, KEYSYM["shift"])
            for ch in str(s):
                kc, sh = self._code(keysym(ch))
                self._tap(kc, [shift] if sh else [])
                time.sleep(0.05 if kc == self.spare else 0.004)

    def open_url(self, url):
        _spawn([shutil.which("xdg-open") or "xdg-open", url])

    def open_app(self, name):
        exe = shutil.which(name) or shutil.which(name.lower()) or shutil.which(name.lower().replace(" ", "-"))
        if exe:
            return _spawn([exe])
        f = desktop_file(name)
        if not f:
            raise DeskError(f"Fandt ikke programmet “{name}”")
        _spawn([shutil.which("gtk-launch") or "gtk-launch", os.path.basename(f)[:-8]])

    def front(self):
        try:
            out = subprocess.run(["xdotool", "getactivewindow", "getwindowname"], capture_output=True, text=True, timeout=3)
            return out.stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return ""

    def windows(self):
        try:
            out = subprocess.run(["wmctrl", "-l"], capture_output=True, text=True, timeout=3).stdout
            return [ln.split(None, 3)[3] for ln in out.splitlines() if len(ln.split(None, 3)) == 4][:40]
        except (OSError, subprocess.SubprocessError):
            return []


def desktop_file(name: str, dirs=None) -> str:
    """Programmet bag et navn som "Tekstredigering" eller "Firefox". Ren over for mapperne i dirs."""
    dirs = dirs or [os.path.expanduser("~/.local/share/applications"), "/usr/local/share/applications", "/usr/share/applications",
                    "/var/lib/snapd/desktop/applications", "/var/lib/flatpak/exports/share/applications"]
    want, loose = name.strip().lower(), ""
    for d in dirs:
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if not f.endswith(".desktop"):
                continue
            try:
                txt = open(os.path.join(d, f), encoding="utf-8", errors="ignore").read()
            except OSError:
                continue
            names = [ln.split("=", 1)[1].strip().lower() for ln in txt.splitlines() if ln.startswith(("Name=", "Name[da]="))]
            if want in names or f[:-8].lower() == want:
                return os.path.join(d, f)
            if not loose and any(want in n for n in names):
                loose = os.path.join(d, f)
    return loose


def _spawn(args):
    kw = {"start_new_session": True} if SYSTEM != "Windows" else {"creationflags": 0x00000008}
    try:
        subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **kw)
    except OSError as e:
        raise DeskError(f"Kunne ikke starte {args[0]}: {e}") from None


# ------------------------------------------------------------------ Windows
VK = {"return": 0x0D, "tab": 0x09, "space": 0x20, "backspace": 0x08, "delete": 0x2E, "esc": 0x1B, "left": 0x25, "up": 0x26, "right": 0x27,
      "down": 0x28, "home": 0x24, "end": 0x23, "pageup": 0x21, "pagedown": 0x22, "insert": 0x2D, "ctrl": 0x11, "shift": 0x10, "alt": 0x12,
      "win": 0x5B, "cmd": 0x11, **{f"f{i}": 0x6F + i for i in range(1, 13)}}
EXTENDED = {0x2E, 0x25, 0x26, 0x27, 0x28, 0x24, 0x23, 0x21, 0x22, 0x2D, 0x5B}


def utf16(ch: str) -> list[int]:
    """Tegn → UTF-16-enheder (😀 bliver til to). Ren funktion."""
    b = ch.encode("utf-16-le")
    return [int.from_bytes(b[i:i + 2], "little") for i in range(0, len(b), 2)]


class WindowsDesk(Desk):
    def __init__(self):
        super().__init__()
        from ctypes import wintypes as w
        self.u = ctypes.windll.user32
        try:                                               # rigtige pixels, også når Windows skalerer skærmen
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except (AttributeError, OSError):
            self.u.SetProcessDPIAware()
        ptr = ctypes.POINTER(ctypes.c_ulong)

        class MI(ctypes.Structure):
            _fields_ = [("dx", w.LONG), ("dy", w.LONG), ("mouseData", w.DWORD), ("dwFlags", w.DWORD), ("time", w.DWORD), ("extra", ptr)]

        class KI(ctypes.Structure):
            _fields_ = [("wVk", w.WORD), ("wScan", w.WORD), ("dwFlags", w.DWORD), ("time", w.DWORD), ("extra", ptr)]

        class U(ctypes.Union):
            _fields_ = [("mi", MI), ("ki", KI)]

        class INPUT(ctypes.Structure):
            _anonymous_ = ("u",)
            _fields_ = [("type", w.DWORD), ("u", U)]
        self.MI, self.KI, self.INPUT = MI, KI, INPUT

    def _send(self, items):
        arr = (self.INPUT * len(items))(*items)
        if self.u.SendInput(len(items), arr, ctypes.sizeof(self.INPUT)) != len(items):
            raise DeskError("Windows afviste tasten eller klikket (et vindue med administratorrettigheder ligger forrest)")

    def _mouse(self, flags, dx=0, dy=0, data=0):
        i = self.INPUT(type=0)
        i.mi = self.MI(dx, dy, data & 0xFFFFFFFF, flags, 0, None)
        return i

    def _key(self, vk=0, scan=0, up=False, uni=False):
        i = self.INPUT(type=1)
        i.ki = self.KI(vk, scan, (2 if up else 0) | (4 if uni else 0) | (1 if vk in EXTENDED else 0), 0, None)
        return i

    def size(self):
        return self.u.GetSystemMetrics(0), self.u.GetSystemMetrics(1)

    def image(self):
        from PIL import ImageGrab
        try:
            return ImageGrab.grab()
        except OSError as e:
            raise DeskError(f"Kunne ikke tage billede af skærmen (er den låst?): {e}") from None

    def move(self, x, y):
        w, h = self.size()
        self._send([self._mouse(0x8001, round(int(x) * 65535 / max(1, w - 1)), round(int(y) * 65535 / max(1, h - 1)))])

    def button(self, name, down):
        self._send([self._mouse({"left": (2, 4), "right": (8, 16), "middle": (32, 64)}.get(name, (2, 4))[0 if down else 1])])
        (self.held.add if down else self.held.discard)(name)

    def scroll(self, dy, dx=0):
        if dy:
            self._send([self._mouse(0x0800, data=int(dy) * 120)])
        if dx:
            self._send([self._mouse(0x01000, data=int(dx) * 120)])

    def key(self, keys):
        mods, key = parse_keys(keys, "Windows")
        if key in VK:
            vk, extra = VK[key], []
        else:
            r = self.u.VkKeyScanW(ctypes.c_wchar(key))
            if r & 0xFF == 0xFF:
                return self.text(key)
            vk, extra = r & 0xFF, [m for bit, m in ((0x100, "shift"), (0x200, "ctrl"), (0x400, "alt")) if r & bit and m not in mods]
        ms = [VK[m] for m in (*mods, *extra)]
        self._send([*(self._key(m) for m in ms), self._key(vk), self._key(vk, up=True), *(self._key(m, up=True) for m in reversed(ms))])

    def text(self, s):
        for ch in str(s):
            if ch in "\r\n":
                self.key("return")
            elif ch == "\t":
                self.key("tab")
            else:
                for u in utf16(ch):
                    self._send([self._key(scan=u, uni=True), self._key(scan=u, up=True, uni=True)])
            time.sleep(0.002)

    def open_url(self, url):
        os.startfile(url)  # type: ignore[attr-defined]  # noqa: S606

    def open_app(self, name):
        safe = "".join(c for c in str(name) if c.isalnum() or c in " ._-:\\()+")[:120]
        r = subprocess.run(["powershell", "-NoProfile", "-Command",
                            "$n=$env:JARVIS_APP; try { Start-Process -FilePath $n -ErrorAction Stop } catch { $a=Get-StartApps | Where-Object { $_.Name -like \"*$n*\" } "
                            "| Select-Object -First 1; if ($a) { Start-Process (\"shell:AppsFolder\\\" + $a.AppID) } else { exit 3 } }"],
                           env={**os.environ, "JARVIS_APP": safe}, capture_output=True, text=True, timeout=30)
        if r.returncode:
            raise DeskError(f"Fandt ikke programmet “{name}”")

    def _title(self, hwnd):
        buf = ctypes.create_unicode_buffer(300)
        self.u.GetWindowTextW(hwnd, buf, 300)
        return buf.value

    def front(self):
        return self._title(self.u.GetForegroundWindow())

    def windows(self):
        out = []

        @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
        def each(hwnd, _):
            if self.u.IsWindowVisible(ctypes.c_void_p(hwnd)):
                t = self._title(ctypes.c_void_p(hwnd))
                if t:
                    out.append(t)
            return True
        self.u.EnumWindows(each, 0)
        return out[:40]


# ------------------------------------------------------------------ Mac
class MacDesk(Desk):
    """Mus og tastatur via Quartz, billede via macOS' eget screencapture (kræver Skærmoptagelse og Tilgængelighed)."""

    def __init__(self):
        super().__init__()
        self.pos = (0.0, 0.0)
        self.last = (0.0, (0.0, 0.0), "", 0)

    def why(self) -> str:
        try:
            import Quartz  # noqa: F401
        except ImportError:
            return "Skærm- og musestyring mangler – kør installationen igen"
        return ""

    def size(self):
        from jarvis_mac.autopilot import screen_size
        w, h = screen_size()
        return int(w), int(h)

    def grab(self, max_w=1280, quality=55):
        import tempfile
        path = os.path.join(tempfile.gettempdir(), f"jarvis-live-{os.getpid()}-{threading.get_ident()}.jpg")
        try:
            p = subprocess.run(["screencapture", "-x", "-C", "-m", "-t", "jpg", path], capture_output=True, text=True, timeout=15)
            if p.returncode or not os.path.exists(path):
                raise DeskError("Skærmbilledet kræver tilladelsen Skærmoptagelse (Systemindstillinger → Anonymitet og sikkerhed)")
            subprocess.run(["sips", "-Z", str(max_w), "-s", "formatOptions", str(quality), path], capture_output=True, timeout=15)
            data = open(path, "rb").read()
        finally:
            if os.path.exists(path):
                os.unlink(path)
        w, h = jpeg_size(data)
        return data, w, h

    def _mouse(self, kind, button=0, clicks=0):
        import Quartz
        e = Quartz.CGEventCreateMouseEvent(None, kind, self.pos, button)
        if clicks:
            Quartz.CGEventSetIntegerValueField(e, Quartz.kCGMouseEventClickState, clicks)
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, e)

    def move(self, x, y):
        import Quartz
        self.pos = (float(x), float(y))
        kind = Quartz.kCGEventLeftMouseDragged if "left" in self.held else Quartz.kCGEventRightMouseDragged if "right" in self.held else Quartz.kCGEventMouseMoved
        self._mouse(kind, 1 if "right" in self.held else 0)

    def button(self, name, down):
        import Quartz
        right = name == "right"
        kinds = (Quartz.kCGEventRightMouseDown, Quartz.kCGEventRightMouseUp) if right else (Quartz.kCGEventLeftMouseDown, Quartz.kCGEventLeftMouseUp)
        if down:                                              # macOS tæller ikke selv: to hurtige tryk skal mærkes som et dobbeltklik
            t, p, b, n = self.last
            near = abs(p[0] - self.pos[0]) < 6 and abs(p[1] - self.pos[1]) < 6
            self.last = (time.monotonic(), self.pos, name, n % 3 + 1 if b == name and near and time.monotonic() - t < 0.5 else 1)
        self._mouse(kinds[0 if down else 1], 1 if right else 0, self.last[3])
        (self.held.add if down else self.held.discard)(name)

    def click(self, x, y, button="left", double=False):
        self.move(x, y)
        time.sleep(0.02)
        for _ in range(2 if double else 1):
            self.button(button, True)
            time.sleep(0.02)
            self.button(button, False)

    def scroll(self, dy, dx=0):
        import Quartz
        e = Quartz.CGEventCreateScrollWheelEvent(None, Quartz.kCGScrollEventUnitLine, 2, int(dy), -int(dx))
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, e)

    def key(self, keys):
        from jarvis_mac.actions import hotkey_script
        mods, key = parse_keys(keys, "Darwin")
        subprocess.run(["osascript", "-e", hotkey_script("+".join([*mods, key]))], capture_output=True, timeout=15)

    def text(self, s):
        import Quartz
        for ch in str(s):
            if ch in "\r\n\t":
                self.key("tab" if ch == "\t" else "return")
                continue
            for down in (True, False):
                e = Quartz.CGEventCreateKeyboardEvent(None, 0, down)
                Quartz.CGEventKeyboardSetUnicodeString(e, len(utf16(ch)), ch)
                Quartz.CGEventPost(Quartz.kCGHIDEventTap, e)
            time.sleep(0.004)


def jpeg_size(b: bytes) -> tuple[int, int]:
    """Bredde og højde ud af JPEG-hovedet (uden Pillow). Ren funktion."""
    i = 2
    while i + 9 < len(b):
        if b[i] != 0xFF:
            i += 1
            continue
        m = b[i + 1]
        if 0xC0 <= m <= 0xCF and m not in (0xC4, 0xC8, 0xCC):
            return int.from_bytes(b[i + 7:i + 9], "big"), int.from_bytes(b[i + 5:i + 7], "big")
        if m == 0xD8 or 0xD0 <= m <= 0xD7 or m == 0xFF:
            i += 1 if m == 0xFF else 2
            continue
        i += 2 + int.from_bytes(b[i + 2:i + 4], "big")
    raise DeskError("Skærmbilledet kunne ikke læses")


_ONE: Desk | None = None


def desk() -> Desk:
    global _ONE
    if _ONE is None:
        _ONE = MacDesk() if SYSTEM == "Darwin" else WindowsDesk() if SYSTEM == "Windows" else LinuxDesk()
    return _ONE


def can_control() -> str:
    """"" = skærm og mus virker her. Ellers en forklaring på dansk."""
    try:
        return desk().why()
    except Exception as e:  # noqa: BLE001
        return f"{type(e).__name__}: {e}"


# ------------------------------------------------------------------ tekst på skærmen (Windows/Linux): Tesseract, hvis det er installeret
def tesseract() -> str:
    for p in (shutil.which("tesseract"), r"C:\Program Files\Tesseract-OCR\tesseract.exe", os.path.expandvars(r"%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe")):
        if p and os.path.exists(p):
            return p
    return ""


def parse_tsv(tsv: str, k: float = 1.0) -> list[dict]:
    """Tesseracts TSV → linjer med midtpunkt i skærmpunkter: [{id, text, x, y}]. Ord på samme linje samles, medmindre der er langt imellem. Ren funktion."""
    lines: dict[tuple, list] = {}
    for row in tsv.splitlines()[1:]:
        c = row.split("\t")
        if len(c) < 12 or c[0] != "5" or not c[11].strip():
            continue
        try:
            conf, x, y, w, h = float(c[10]), int(c[6]), int(c[7]), int(c[8]), int(c[9])
        except ValueError:
            continue
        if conf >= 40:
            lines.setdefault((c[2], c[3], c[4]), []).append((x, y, w, h, c[11].strip()))
    out = []
    for ws in lines.values():
        ws.sort()
        run = [ws[0]]
        for a, b in zip(ws, ws[1:] + [None]):
            if b is None or b[0] - (a[0] + a[2]) > 2.2 * max(a[3], b[3]):
                x0, x1, y0, y1 = run[0][0], max(r[0] + r[2] for r in run), min(r[1] for r in run), max(r[1] + r[3] for r in run)
                out.append({"text": " ".join(r[4] for r in run)[:120], "x": round((x0 + x1) / 2 * k), "y": round((y0 + y1) / 2 * k)})
                run = []
            if b is not None:
                run.append(b)
    out.sort(key=lambda e: (round(e["y"] / 12), e["x"]))
    for i, e in enumerate(out[:220], 1):
        e["id"] = i
    return out[:220]


def read_screen(d: Desk) -> list[dict]:
    exe = tesseract()
    if not exe:
        raise DeskError("Skærmlæsning mangler på denne computer: installér Tesseract (se vejledningen), så kan Jarvis selv udføre opgaver her")
    im = d.image().convert("L")
    w = d.size()[0]
    buf = io.BytesIO()
    big = im.resize((im.width * 2, im.height * 2), 3) if im.width < 2200 else im
    big.save(buf, "PNG", compress_level=1)
    langs = subprocess.run([exe, "--list-langs"], capture_output=True, text=True, timeout=20).stdout.split()
    lang = "+".join(x for x in ("dan", "eng") if x in langs) or "eng"
    p = subprocess.run([exe, "-", "-", "-l", lang, "--psm", "11", "tsv"], input=buf.getvalue(), capture_output=True, timeout=60)
    if p.returncode:
        raise DeskError("Skærmlæsningen fejlede: " + p.stderr.decode(errors="replace")[:200])
    return parse_tsv(p.stdout.decode("utf-8", "replace"), w / big.width)
