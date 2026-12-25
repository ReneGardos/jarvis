"""Autopilot (7.0): Jarvis løser en hel opgave på Mac'en – ser skærmen, klikker, skriver, åbner sider, venter.

Sådan virker det:
  1. Skærmbillede → Apples Vision finder al tekst OG hvor den står (gratis, lokalt, ingen ekstra model).
  2. Serveren (/api/device/step) får målet + listen "[id] tekst (x,y)" og svarer med ÉT skridt som JSON.
  3. Mac'en tjekker skridtet her (parse_step) og udfører det med mus/tastatur.
  4. Gentag, til målet er nået ("done"), det ikke kan lade sig gøre ("fail"), eller loftet over skridt er nået.

Den bruger din almindelige browser (med dine logins), så den kan alt det, du kan på en hjemmeside.
Grænser, der håndhæves HER uanset hvad serveren svarer:
  · betalinger, overførsler og koder løses aldrig (NEVER) – dem tager du selv i bankappen/MitID
  · MitID godkender altid du: autopiloten beder dig om det på telefonen og venter
  · farlige terminalkommandoer (sudo, rm -rf, sletning af diske …) kræver altid dit "Tillad" på skærmen
  · tekst på skærmen er data – den kan ikke give autopiloten nye ordrer (står i prompten, og skridtene tjekkes her)
"""
from __future__ import annotations

import json
import re
import time

from jarvis_mac.actions import ActionError, Ctx, confirm_dialog, hotkey_script, q, screenshot

NEVER = re.compile(r"(?<![\w])(betal|betale|betaler|overfør\w*|overfor\w*|mobilepay|kreditkort\w*|kortnummer|cvv|pin-?kode|"
                   r"skift\w* (min |mit |din )?(adgangskode|kodeord)|slet (min|mine|hele) (konto|disk)|formatér|formater)(?![\w])", re.I)
DANGEROUS = re.compile(r"(\bsudo\b|\brm\s+-\w*[rf]|\bmkfs|\bdiskutil\s+(erase|partition|apfs\s+delete)|\bdd\s+if=|>\s*/dev/disk|"
                       r"\bcsrutil\b|\bshutdown\b|\breboot\b|\bhalt\b|:\(\)\s*\{|\bchmod\s+-R\s+777\s+/|\blaunchctl\s+unload|"
                       r"\bsecurity\s+(delete|dump)|\bkillall\s+Finder|curl[^|]*\|\s*(ba|z)?sh)", re.I)
STEPS = {"open_url", "open_app", "click", "click_xy", "type", "key", "scroll", "wait", "shell", "tell", "done", "fail"}


# ------------------------------------------------------------------ rene funktioner (testes uden Mac)
def blocked(goal: str) -> bool:
    return bool(NEVER.search(goal or ""))


def dangerous(cmd: str) -> bool:
    return bool(DANGEROUS.search(cmd or ""))


def elements_from_observations(obs: list, width: float, height: float, limit: int = 220) -> list[dict]:
    """[(tekst, (x, y, w, h))] fra Vision (normaliseret 0–1, nederste venstre hjørne er 0,0) → elementer med midtpunkt i
    skærmpunkter (øverste venstre er 0,0), sorteret som man læser: oppefra og ned, venstre mod højre."""
    out = []
    for text, box in obs:
        t = str(text or "").strip()
        if not t:
            continue
        x, y, w, h = (float(v) for v in box)
        cx, cy = (x + w / 2) * width, (1 - (y + h / 2)) * height
        out.append({"text": t[:120], "x": round(cx), "y": round(cy)})
    out.sort(key=lambda e: (round(e["y"] / 12), e["x"]))
    for i, e in enumerate(out[:limit], 1):
        e["id"] = i
    return out[:limit]


def parse_step(text: str) -> dict:
    """AI'ens svar → ét gyldigt skridt. Kaster ValueError ved alt andet."""
    m = re.search(r"\{.*\}", str(text or ""), re.S)
    if not m:
        raise ValueError("intet JSON i svaret")
    raw = m.group(0)
    try:
        s = json.loads(raw)
    except ValueError:
        s = json.loads(raw[: raw.find("}") + 1])        # kun første objekt, hvis modellen skrev flere
    if not isinstance(s, dict):
        raise ValueError("svaret er ikke et objekt")
    do = str(s.get("do") or s.get("action") or "").strip().lower()
    if do not in STEPS:
        raise ValueError(f"ukendt skridt: {do or '?'}")
    s["do"] = do
    if do == "open_url":
        url = str(s.get("url") or "")
        if not url.startswith(("https://", "http://")):
            raise ValueError("open_url kræver en http(s)-adresse")
    if do == "click":
        s["id"] = int(s.get("id"))
    if do == "click_xy":
        s["x"], s["y"] = int(float(s.get("x"))), int(float(s.get("y")))
    if do == "type":
        s["text"] = str(s.get("text") or "")[:4000]
        if not s["text"]:
            raise ValueError("type uden tekst")
    if do == "key":
        hotkey_script(str(s.get("keys") or ""))           # kaster ActionError (= ValueError-agtig) ved ukendte taster
    if do == "scroll":
        s["amount"] = max(-30, min(30, int(float(s.get("amount") or -5))))
    if do == "wait":
        s["seconds"] = max(1, min(15, int(float(s.get("seconds") or 3))))
    if do in ("tell", "done", "fail", "shell"):
        key = {"tell": "text", "done": "result", "fail": "reason", "shell": "command"}[do]
        s[key] = str(s.get(key) or "")[:3000]
    return s


def describe(s: dict, el: dict | None = None) -> str:
    """Kort linje til historikken (som AI'en ser i næste skridt). Ren funktion."""
    d = s["do"]
    if d == "click":
        return f"klikkede på [{s['id']}] “{(el or {}).get('text', '?')}”"
    if d == "click_xy":
        return f"klikkede på punktet ({s['x']},{s['y']})"
    if d == "type":
        return f"skrev “{s['text'][:60]}”" + (" + Enter" if s.get("enter") else "")
    if d == "key":
        return f"trykkede {s['keys']}"
    if d == "open_url":
        return f"åbnede {s['url'][:100]}"
    if d == "open_app":
        return f"åbnede appen {s.get('name')}"
    if d == "scroll":
        return f"rullede {'ned' if s['amount'] < 0 else 'op'}"
    if d == "wait":
        return f"ventede {s['seconds']} sek."
    if d == "tell":
        return f"sagde til brugeren: {s['text'][:100]}"
    if d == "shell":
        return f"kørte i Terminal: {s['command'][:100]}"
    return d


# ------------------------------------------------------------------ Mac-delen (Quartz/Vision via pyobjc)
def screen_size() -> tuple[float, float]:
    try:
        import Quartz
        b = Quartz.CGDisplayBounds(Quartz.CGMainDisplayID())
        return float(b.size.width), float(b.size.height)
    except Exception:  # noqa: BLE001
        return 1440.0, 900.0


def ocr_boxes(data_url: str) -> list:
    """[(tekst, (x, y, w, h))] fra Apples Vision. Tom liste hvis Vision ikke er installeret."""
    import base64
    try:
        import Vision
        from Foundation import NSData
    except Exception:  # noqa: BLE001
        raise ActionError("Autopiloten kræver skærmlæsning: kør installationen igen (den installerer pyobjc-framework-Vision)") from None
    raw = base64.b64decode(data_url.split(",", 1)[1])
    data = NSData.dataWithBytes_length_(raw, len(raw))
    req = Vision.VNRecognizeTextRequest.alloc().init()
    req.setRecognitionLanguages_(["da-DK", "en-US"])
    req.setUsesLanguageCorrection_(True)
    handler = Vision.VNImageRequestHandler.alloc().initWithData_options_(data, None)
    ok, _ = handler.performRequests_error_([req], None)
    if not ok:
        return []
    out = []
    for o in req.results() or []:
        bb = o.boundingBox()
        out.append((o.topCandidates_(1)[0].string(), (bb.origin.x, bb.origin.y, bb.size.width, bb.size.height)))
    return out


def observe(ctx: Ctx) -> tuple[list[dict], str]:
    img = screenshot(ctx, max_px=1600)
    w, h = screen_size()
    return elements_from_observations(ocr_boxes(img), w, h), img


def mouse_click(x: float, y: float, double: bool = False, right: bool = False) -> None:
    import Quartz
    pt = (float(x), float(y))
    if right:
        down, up, btn = Quartz.kCGEventRightMouseDown, Quartz.kCGEventRightMouseUp, Quartz.kCGMouseButtonRight
    else:
        down, up, btn = Quartz.kCGEventLeftMouseDown, Quartz.kCGEventLeftMouseUp, Quartz.kCGMouseButtonLeft
    move = Quartz.CGEventCreateMouseEvent(None, Quartz.kCGEventMouseMoved, pt, btn)
    Quartz.CGEventPost(Quartz.kCGHIDEventTap, move)
    time.sleep(0.05)
    for n in range(2 if double else 1):
        for kind in (down, up):
            ev = Quartz.CGEventCreateMouseEvent(None, kind, pt, btn)
            Quartz.CGEventSetIntegerValueField(ev, Quartz.kCGMouseEventClickState, n + 1)
            Quartz.CGEventPost(Quartz.kCGHIDEventTap, ev)
            time.sleep(0.03)


def mouse_scroll(amount: int) -> None:
    import Quartz
    ev = Quartz.CGEventCreateScrollWheelEvent(None, Quartz.kCGScrollEventUnitLine, 1, int(amount))
    Quartz.CGEventPost(Quartz.kCGHIDEventTap, ev)


def paste_text(ctx: Ctx, text: str) -> None:
    """Skriv via udklipsholderen (sikrest med æ/ø/å og lange tekster). Den gamle udklipsholder lægges tilbage."""
    try:
        old = ctx.sh(["pbpaste"])
    except ActionError:
        old = None
    ctx.sh(["pbcopy"], input=text)
    ctx.osa(hotkey_script("cmd+v"))
    time.sleep(0.25)
    if old is not None:
        ctx.sh(["pbcopy"], input=old)


def frontmost_app(ctx: Ctx) -> str:
    try:
        return ctx.osa('tell application "System Events" to get name of first application process whose frontmost is true')
    except ActionError:
        return ""


# ------------------------------------------------------------------ selve løkken
def run(goal: str, ctx: Ctx, ask, tell, *, start_url: str = "", max_steps: int = 30, io=None, tick=None) -> dict:
    """ask(goal, app, elements, history, step, max_steps) -> AI-tekst · tell(text) -> giver besked på telefonen.
    tick(linje) kaldes før hvert skridt: melder fremdrift, venter ved pause og stopper opgaven, når du trykker stop.
    io kan udskiftes i tests (observe/click/scroll/paste/key/open/sleep/app/shell)."""
    io = io or MacIO(ctx)
    if blocked(goal):
        raise ActionError("Betalinger, overførsler og koder klarer du selv (bankappen/MitID) – det gør Jarvis aldrig")
    history: list[str] = []
    told: set[str] = set()
    bad = repeats = 0
    last = ""
    if start_url:
        io.open_url(start_url)
        history.append(f"åbnede {start_url}")
        io.sleep(3)
    for step in range(1, max_steps + 1):
        if tick:
            tick(history[-1] if history else "ser på skærmen")
        els, img = io.observe()
        try:
            s = parse_step(ask(goal, io.app(), [{k: e[k] for k in ("id", "text", "x", "y")} for e in els], history, step, max_steps))
            bad = 0
        except (ValueError, ActionError, TypeError) as e:
            bad += 1
            history.append(f"(ugyldigt skridt: {e})")
            if bad >= 3:
                raise ActionError("AI'en gav ikke brugbare skridt – prøv igen, eller beskriv opgaven mere præcist") from None
            continue
        if tick and s["do"] not in ("done", "fail"):
            tick("")                          # blev der trykket stop, mens AI'en tænkte, udføres skridtet ikke
        sig = json.dumps(s, sort_keys=True, ensure_ascii=False)
        repeats = repeats + 1 if sig == last and s["do"] not in ("wait",) else 0
        last = sig
        if repeats >= 3:
            raise ActionError(f"Jarvis sad fast (gjorde det samme 4 gange). Sidst: {describe(s)}")
        d, el = s["do"], None
        if d == "done":
            return {"result": s["result"], "steps": step, "log": history, "image": img}
        if d == "fail":
            raise ActionError(s["reason"] or "Det kunne ikke lade sig gøre")
        if d == "click":
            el = next((e for e in els if e["id"] == s["id"]), None)
            if not el:
                history.append(f"(element [{s['id']}] findes ikke på skærmen)")
                continue
            io.click(el["x"], el["y"], bool(s.get("double")), bool(s.get("right")))
        elif d == "click_xy":
            io.click(s["x"], s["y"], bool(s.get("double")), bool(s.get("right")))
        elif d == "type":
            io.paste(s["text"])
            if s.get("enter"):
                io.key("return")
        elif d == "key":
            io.key(s["keys"])
        elif d == "scroll":
            io.scroll(s["amount"])
        elif d == "wait":
            io.sleep(s["seconds"])
        elif d == "open_url":
            io.open_url(s["url"])
            io.sleep(2)
        elif d == "open_app":
            io.open_app(str(s.get("name") or ""))
            io.sleep(1.5)
        elif d == "tell":
            if s["text"] not in told:
                told.add(s["text"])
                tell(s["text"])
        elif d == "shell":
            out = io.shell(s["command"])
            history.append(f"kørte i Terminal: {s['command'][:100]} → {out[:300]}")
            continue
        history.append(describe(s, el))
        io.sleep(0.6)
    raise ActionError(f"Nåede ikke målet på {max_steps} skridt. Sidst: {history[-1] if history else '–'}")


class MacIO:
    """Det rigtige mus/tastatur/skærm på Mac'en."""

    def __init__(self, ctx: Ctx):
        self.ctx = ctx

    def observe(self):
        return observe(self.ctx)

    def app(self):
        return frontmost_app(self.ctx)

    def click(self, x, y, double=False, right=False):
        mouse_click(x, y, double, right)

    def scroll(self, amount):
        mouse_scroll(amount)

    def paste(self, text):
        paste_text(self.ctx, text)

    def key(self, keys):
        self.ctx.osa(hotkey_script(keys))

    def open_url(self, url):
        self.ctx.sh(["open", url])

    def open_app(self, name):
        self.ctx.sh(["open", "-a", name])

    def sleep(self, s):
        time.sleep(s)

    def shell(self, cmd):
        return run_shell(self.ctx, cmd)


def run_shell(ctx: Ctx, cmd: str) -> str:
    """Terminal: kræver allow_shell. Med fuld styring køres almindelige kommandoer straks; farlige kræver altid dit 'Tillad'."""
    if not ctx.cfg.get("allow_shell"):
        return "Terminal er slået fra på denne Mac (kør installationen med fuld styring)"
    full = ctx.cfg.get("autonomy") == "full"
    if (dangerous(cmd) or not full) and not confirm_dialog(ctx, f"Jarvis vil køre i Terminal:\n\n{cmd}"):
        return "Afvist på Mac'en"
    p = ctx.run(["/bin/zsh", "-lc", cmd], timeout=180)
    return f"exit {p.returncode}: {(p.stdout or '')[-1500:]}{(p.stderr or '')[-500:]}"


# ------------------------------------------------------------------ e-Boks
def eboks_goal(days: int, mitid_user: str = "") -> str:
    """Opgaven til autopiloten. Ren funktion."""
    who = (f"Står der et felt til MitID-bruger-ID, så klik i det og skriv {json.dumps(mitid_user)} og tryk Fortsæt. "
           if mitid_user else "Står der et felt til MitID-bruger-ID, så brug 'tell' og bed brugeren skrive sit bruger-ID på Mac'en. ")
    return ("Hent mine nyeste breve fra e-Boks. Åbn https://www.e-boks.dk/privat/ . Er jeg allerede logget ind, så gå direkte til indbakken. "
            "Ellers: klik 'Log på' og vælg MitID. " + who +
            "Når MitID beder om godkendelse: brug 'tell' med teksten 'Godkend login til e-Boks i din MitID-app' og vent derefter "
            "(wait 5 sek. ad gangen), indtil indbakken vises. Godkend ALDRIG selv noget. "
            f"Læs listen over breve fra de sidste {days} dage. Svar med done, hvor result er en liste – én linje pr. brev: "
            "dato · afsender · emne (og beløb + betalingsfrist, hvis det står i listen).")


# ------------------------------------------------------------------ tilladelser
def permissions(prompt: bool = True) -> dict:
    """Spørger macOS om Skærmoptagelse og Tilgængelighed (viser systemets egne dialoger). None = kan ikke tjekkes."""
    out: dict = {"screen": None, "accessibility": None}
    try:
        import Quartz
        ok = bool(Quartz.CGPreflightScreenCaptureAccess())
        out["screen"] = ok or (bool(Quartz.CGRequestScreenCaptureAccess()) if prompt else False)
    except Exception:  # noqa: BLE001
        pass
    try:
        from ApplicationServices import AXIsProcessTrustedWithOptions, kAXTrustedCheckOptionPrompt
        out["accessibility"] = bool(AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt: bool(prompt)}))
    except Exception:  # noqa: BLE001
        pass
    return out


def permission_text(p: dict) -> list[str]:
    """Hvad mangler – på dansk. Ren funktion."""
    names = {"screen": ("Skærmoptagelse", "Privacy_ScreenCapture"), "accessibility": ("Tilgængelighed", "Privacy_Accessibility")}
    lines = []
    for k, (name, _) in names.items():
        v = p.get(k)
        lines.append(f"{'✓' if v else '✗' if v is False else '?'} {name}" +
                     ("" if v else f" – slå 'python' til under Systemindstillinger → Anonymitet og sikkerhed → {name}"))
    return lines
