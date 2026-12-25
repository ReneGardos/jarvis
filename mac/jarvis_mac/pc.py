"""De samme handlinger som på Mac – til Windows og Linux. Skærm, mus og tastatur kommer fra desk.py."""
from __future__ import annotations

import base64
import os
import re
import shutil
import subprocess
import tempfile

from jarvis_mac.actions import MAX_OUT, ActionError
from jarvis_mac.desk import SYSTEM, DeskError, desk, read_screen, tesseract

WIN = SYSTEM == "Windows"
DANGEROUS_WIN = re.compile(r"(remove-item\b.*-recurse|\brd\s+/s|\brmdir\s+/s|\bdel\s+.*/[sq]|\bformat(-volume)?\b|\bdiskpart\b|\breg(\.exe)?\s+delete|"
                           r"\bshutdown\b|stop-computer|restart-computer|\bbcdedit\b|\bvssadmin\b|set-executionpolicy|\bnet\s+user\b|"
                           r"(iwr|irm|invoke-webrequest|invoke-restmethod|curl).*\|\s*(iex|invoke-expression)|-enc(odedcommand)?\b)", re.I)


def _sh(args, timeout=15, **kw):
    try:
        return subprocess.run(args, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout, **kw)
    except OSError as e:
        raise ActionError(f"{args[0]}: {e}") from None


def _ps(script: str, timeout=30, **env):
    return _sh(["powershell", "-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; " + script], timeout, env={**os.environ, **env})


def confirm(text: str, seconds: int = 60) -> bool:
    """Spørg på computerens skærm. Ingen mulighed for at spørge = nej."""
    if WIN:
        import ctypes
        return ctypes.windll.user32.MessageBoxTimeoutW(0, text[:800], "Jarvis", 0x4 | 0x30 | 0x100 | 0x40000, 0, seconds * 1000) == 6
    z = shutil.which("zenity") or shutil.which("kdialog")
    if not z:
        return False
    a = [z, "--question", "--title=Jarvis", f"--timeout={seconds}", "--no-markup", f"--text={text[:800]}"] if z.endswith("zenity") else [z, "--title", "Jarvis", "--yesno", text[:800]]
    try:
        return subprocess.run(a, timeout=seconds + 5).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def look(a, ctx):
    d = desk()
    jpg, _, _ = d.grab(1280, 60)
    out = {"app": d.front(), "windows": d.windows(), "image": "data:image/jpeg;base64," + base64.b64encode(jpg).decode()}
    if a.get("ocr", True) not in (False, "false", 0):
        if tesseract():
            out["text"] = "\n".join(e["text"] for e in read_screen(d))[:MAX_OUT]
        else:
            out["note"] = "Skærmens tekst kan læses, når Tesseract er installeret"
    return out


def frontmost(a, ctx):
    return {"app": desk().front(), "windows": desk().windows()[:15]}


def list_apps(a, ctx):
    return {"apps": desk().windows()}


def battery(a, ctx):
    if WIN:
        r = _ps("$b=Get-CimInstance Win32_Battery; if($b){\"$($b.EstimatedChargeRemaining) %\"}else{'Ingen batteri – kører på strøm'}")
        return {"text": r.stdout.strip()}
    base = "/sys/class/power_supply"
    for n in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        p = os.path.join(base, n, "capacity")
        if os.path.exists(p):
            st = open(os.path.join(base, n, "status")).read().strip()
            return {"text": f"{open(p).read().strip()} % ({st})"}
    return {"text": "Ingen batteri – kører på strøm"}


def notify(a, ctx):
    title, text = str(a.get("title") or "Jarvis")[:80], str(a["text"])[:400]
    if WIN:
        _ps("Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $n=New-Object System.Windows.Forms.NotifyIcon; $n.Icon=[System.Drawing.SystemIcons]::Information; "
            "$n.Visible=$true; $n.ShowBalloonTip(6000,$env:JT,$env:JX,'Info'); Start-Sleep 4; $n.Dispose()", JT=title, JX=text)
        return {"shown": True}
    exe = shutil.which("notify-send")
    if not exe:
        raise ActionError("Beskeder på skærmen kræver notify-send (pakken libnotify-bin)")
    return {"shown": _sh([exe, title, text]).returncode == 0}


def say(a, ctx):
    if WIN:
        _ps("Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; "
            "try{$s.SelectVoiceByHints('NotSet','NotSet',0,[Globalization.CultureInfo]'da-DK')}catch{}; $s.Speak($env:JX)", 120, JX=str(a["text"])[:2000])
        return {"said": True}
    exe = shutil.which("spd-say") or shutil.which("espeak-ng") or shutil.which("espeak")
    if not exe:
        raise ActionError("Oplæsning kræver speech-dispatcher eller espeak-ng")
    _sh([exe, "-l", "da", str(a["text"])[:2000]] if exe.endswith("spd-say") else [exe, "-v", "da", str(a["text"])[:2000]], 120)
    return {"said": True}


def open_url(a, ctx):
    url = str(a["url"])
    if not url.lower().startswith(("http://", "https://")):
        raise ActionError("Kun http(s)-adresser")
    desk().open_url(url)
    return {"opened": url}


def open_app(a, ctx):
    desk().open_app(str(a["name"]))
    return {"opened": a["name"]}


def volume(a, ctx):
    n = max(0, min(100, int(float(a["level"]))))
    if WIN:                                                # Windows har ingen kommando til lydstyrke: 50 tryk ned = 0, så n/2 tryk op
        import ctypes
        for vk, k in ((0xAE, 50), (0xAF, round(n / 2))):
            for _ in range(k):
                ctypes.windll.user32.keybd_event(vk, 0, 0, 0)
                ctypes.windll.user32.keybd_event(vk, 0, 2, 0)
        return {"level": n}
    for args in (["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", f"{n}%"], ["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{n}%"], ["amixer", "-q", "sset", "Master", f"{n}%"]):
        if shutil.which(args[0]) and _sh(args).returncode == 0:
            return {"level": n}
    raise ActionError("Fandt ingen lydstyring på denne computer")


def media(a, ctx):
    cmd = str(a["command"])
    vk = {"play": 0xB3, "pause": 0xB3, "playpause": 0xB3, "next": 0xB0, "previous": 0xB1}.get(cmd)
    if vk is None:
        raise ActionError("Ukendt kommando")
    if WIN:
        import ctypes
        ctypes.windll.user32.keybd_event(vk, 0, 0, 0)
        ctypes.windll.user32.keybd_event(vk, 0, 2, 0)
        return {"command": cmd}
    if not shutil.which("playerctl"):
        raise ActionError("Musikstyring kræver playerctl")
    r = _sh(["playerctl", {"playpause": "play-pause"}.get(cmd, cmd)])
    if r.returncode:
        raise ActionError(r.stderr.strip() or "Der spiller ikke noget")
    return {"command": cmd}


def _clip():
    for r, w in ((["wl-paste", "-n"], ["wl-copy"]), (["xclip", "-selection", "clipboard", "-o"], ["xclip", "-selection", "clipboard"]), (["xsel", "-bo"], ["xsel", "-bi"])):
        if shutil.which(r[0]) and (r[0] != "wl-paste" or os.environ.get("WAYLAND_DISPLAY")):
            return r, w
    raise ActionError("Udklipsholderen kræver xclip eller xsel")


def clipboard_read(a, ctx):
    if WIN:
        return {"text": _ps("[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw").stdout[:MAX_OUT]}
    return {"text": _sh(_clip()[0]).stdout[:MAX_OUT]}


def clipboard_write(a, ctx):
    if WIN:
        _ps("Set-Clipboard -Value $env:JX", JX=str(a["text"]))
    else:
        subprocess.run(_clip()[1], input=str(a["text"]).encode(), timeout=10, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return {"copied": True}


def type_text(a, ctx):
    if ctx.cfg.get("confirm_input") and not confirm(f"Jarvis vil skrive: {a['text'][:200]}"):
        raise ActionError("Afvist på computeren")
    desk().text(a["text"])
    return {"typed": len(a["text"])}


def hotkey(a, ctx):
    if ctx.cfg.get("confirm_input") and not confirm(f"Jarvis vil trykke: {a['keys']}"):
        raise ActionError("Afvist på computeren")
    desk().key(a["keys"])
    return {"pressed": a["keys"]}


def click(a, ctx):
    d = desk()
    yes = lambda k: str(a.get(k)).lower() == "true"  # noqa: E731
    if str(a.get("text") or "").strip():
        want, els = str(a["text"]).strip().lower(), read_screen(d)
        el = next((e for e in els if e["text"].lower() == want), None) or next((e for e in els if want in e["text"].lower()), None)
        if not el:
            raise ActionError(f"Fandt ikke “{a['text']}” på skærmen")
        x, y = el["x"], el["y"]
    else:
        x, y = int(float(a["x"])), int(float(a["y"]))
    d.click(x, y, "right" if yes("right") else "left", yes("double"))
    return {"clicked": [x, y]}


def scroll(a, ctx):
    desk().scroll(int(float(a.get("amount") or -5)))
    return {"scrolled": a.get("amount", -5)}


def dangerous(cmd: str) -> bool:
    from jarvis_mac.autopilot import dangerous as unix
    return unix(cmd) or bool(DANGEROUS_WIN.search(cmd or ""))


def run_shell(ctx, cmd: str, timeout: float = 180):
    if not ctx.cfg.get("allow_shell"):
        raise ActionError("Terminal er slået fra på denne computer (allow_shell i config)")
    if (dangerous(cmd) or ctx.cfg.get("autonomy") != "full") and not confirm(f"Jarvis vil køre i terminalen:\n\n{cmd}"):
        raise ActionError("Kommandoen kræver et ja på computerens egen skærm, og det kom ikke")
    args = ["powershell", "-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; " + cmd] if WIN else ["/bin/bash", "-lc", cmd]
    try:
        return subprocess.run(args, capture_output=True, timeout=timeout, cwd=os.path.expanduser("~"), stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise ActionError(f"Kommandoen blev stoppet efter {int(timeout)} sekunder") from None


def shell(a, ctx):
    p = run_shell(ctx, str(a["command"]), 120)
    dec = lambda b: (b or b"").decode("utf-8", "replace")  # noqa: E731
    return {"exit_code": p.returncode, "stdout": dec(p.stdout)[:MAX_OUT], "stderr": dec(p.stderr)[:4000]}


class PcIO:
    """Autopilotens øjne og hænder på Windows og Linux."""

    def __init__(self, ctx):
        self.ctx, self.d = ctx, desk()

    def observe(self):
        els = read_screen(self.d)
        return els, "data:image/jpeg;base64," + base64.b64encode(self.d.grab(1280, 55)[0]).decode()

    def app(self):
        return self.d.front() or SYSTEM

    def click(self, x, y, double=False, right=False):
        self.d.click(x, y, "right" if right else "left", double)

    def scroll(self, amount):
        self.d.scroll(amount)

    def paste(self, text):
        self.d.text(text)

    def key(self, keys):
        self.d.key(keys)

    def open_url(self, url):
        self.d.open_url(url)

    def open_app(self, name):
        self.d.open_app(name)

    def sleep(self, s):
        import time
        time.sleep(s)

    def shell(self, cmd):
        try:
            p = run_shell(self.ctx, cmd)
        except ActionError as e:
            return str(e)
        return f"exit {p.returncode}: {(p.stdout or b'').decode('utf-8', 'replace')[-1500:]}{(p.stderr or b'').decode('utf-8', 'replace')[-500:]}"


def computer_task(a, ctx):
    from jarvis_mac.actions import run_task
    if not tesseract():
        raise ActionError("Hele opgaver kræver skærmlæsning: installér Tesseract på computeren (se vejledningen). Live-styring virker uden.")
    return run_task(a, ctx, PcIO(ctx))


def self_update(a, ctx):
    from jarvis_mac.update import pip_update
    return pip_update()


HANDLERS = {f.__name__: f for f in (look, frontmost, list_apps, battery, notify, say, open_url, open_app, volume, media, clipboard_read, clipboard_write,
                                    type_text, hotkey, click, scroll, shell, computer_task, self_update)}
SCREEN = {"look", "frontmost", "list_apps", "open_url", "open_app", "type_text", "hotkey", "click", "scroll", "computer_task", "clipboard_read", "clipboard_write", "volume",
          "media", "say", "notify", "remote_start"}


def _wrap(f):
    def g(a, ctx):
        try:
            return f(a, ctx)
        except DeskError as e:
            raise ActionError(str(e)) from None
    return g


HANDLERS = {k: _wrap(f) for k, f in HANDLERS.items()}
__all__ = ["HANDLERS", "SCREEN", "PcIO", "confirm", "dangerous", "tempfile"]
