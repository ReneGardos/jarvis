"""Styring på RIGTIGE telefon- og tabletbrowsere mod en testserver med en tegnet skærm.

  python lite/tests/styring_device.py ios "iPhone"      Safari i Apples simulator (macOS)
  python lite/tests/styring_device.py ios "iPad"
  python lite/tests/styring_device.py android           Chrome på en Android-emulator (adb), rigtige tryk med `adb shell input`
  python lite/tests/styring_device.py chromium          hurtig lokal prøve i iPhone- og iPad-størrelse
"""
import base64, io, json, os, pathlib, re, subprocess, sys, time, urllib.error, urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import styring_server as F
from PIL import Image, ImageDraw

SHOTS = pathlib.Path(os.environ.get("SHOTS") or "/tmp/enheder"); SHOTS.mkdir(parents=True, exist_ok=True)
st = F.State(); st.devices = [F.device()]


def draw(ev=()):
    draw.log = (getattr(draw, "log", []) + [json.dumps(e, ensure_ascii=False)[:90] for e in ev if e["k"] != "move"])[-14:]
    im = Image.new("RGB", (1280, 800), "#235")
    d = ImageDraw.Draw(im)
    d.rectangle([220, 120, 420, 280], fill="#e93")
    for i, l in enumerate(draw.log):
        d.text((500, 60 + i * 40), l.encode("ascii", "replace").decode(), fill="white")
    b = io.BytesIO(); im.save(b, "JPEG", quality=70); st.push(b.getvalue(), 1280, 800)


st.on_input = draw
draw()


DEV = None


def small():
    """Billederne i loggen (små), så de kan ses uden at hente noget."""
    for f in sorted(SHOTS.glob("*.png")):
        try:
            im = Image.open(f).convert("RGB"); im.thumbnail((420, 900)); b = io.BytesIO(); im.save(b, "JPEG", quality=45)
            print(f"B64 {f.stem} {base64.b64encode(b.getvalue()).decode()}")
        except Exception as e:  # noqa: BLE001
            print(f, e)


def until(fn, what, t=40):
    global DEV
    end, v = time.time() + t, None
    while time.time() < end:
        try:
            v = fn()
        except Exception as e:  # noqa: BLE001 – siden kan være ved at indlæse
            v = None; err = e
        if v:
            return v
        time.sleep(0.25)
    if DEV:
        try: print("tilstand:", DEV.js("return [document.querySelector('#ccOver')?.innerText,document.querySelector('#ccWho')?.innerText,document.querySelector('#ccStage')?.className,document.querySelector('#ccCanvas')?.width,scrollY,innerWidth,innerHeight,window.__f,window.__e]"))
        except Exception as e: print(e)  # noqa: BLE001
    print("server:", [c[:2] for c in st.calls[-5:]], {k: v for k, v in list(st.sessions.items())[-1:]})
    raise SystemExit(f"FEJL: {what} · {locals().get('err')} · sidste input {st.inputs[-4:]}")


INIT = """localStorage.setItem('jarvis_backend_url',%r);localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_device_account','1');
localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.removeItem('jarvis_cc_tab');"""


def scenario(d, base, name, want):
    global DEV
    DEV = d
    d.open(base + "/manifest.webmanifest"); d.js(INIT % base); d.open(base + "/index.html#computer")
    d.js("window.__e=window.__e||[];if(!__e.length&&!window.__kal)for(const t of ['touchstart','touchend','pointerdown','pointerup','pointercancel','click'])addEventListener(t,e=>{const p=e.touches?.[0]||e;__e.push(t+':'+(e.target.dataset?.cc||e.target.id||e.target.className||e.target.tagName)+'@'+Math.round(p.clientX)+','+Math.round(p.clientY));if(__e.length>40)__e.shift()},true);window.__f=[];addEventListener('error',e=>__f.push(e.message));addEventListener('unhandledrejection',e=>__f.push(String(e.reason)))")
    until(lambda: d.js("return !!document.querySelector('.sty-pick button')"), "siden åbner", 90)
    vis = lambda s: d.js(f"const e=document.querySelector({json.dumps(s)});return !!e&&e.getBoundingClientRect().height>0")  # noqa: E731
    until(lambda: vis("[data-cc=live]"), "knappen Vis skærmen")
    if hasattr(d, "clear"): time.sleep(6); d.clear()
    d.shot(f"{name}-1"); d.tap("[data-cc=live]")
    until(lambda: d.js("const c=document.querySelector('#ccCanvas');if(!document.querySelector('.sty-stage.on')||c.width!==1280)return false;const p=c.getContext('2d').getImageData(320,200,1,1).data;return p[0]>180&&p[2]<120"), "skærmen vises live")
    seen = list(st.sessions.values())[-1]
    assert seen["controller_name"] == want, seen["controller_name"]
    print("✓ live skærm på", want)
    time.sleep(1)
    before = len(st.inputs); d.tap_canvas(0.25, 0.25)
    c = until(lambda: next((e for e in st.inputs[before:] if e["k"] == "click"), None), "tryk på skærmen")
    assert abs(c["x"] - 0.25) < 0.02 and abs(c["y"] - 0.25) < 0.03, c
    print("✓ tryk rammer rigtigt", c)
    before = len(st.inputs); d.tap("#ccKb"); time.sleep(0.6); d.type("#ccText", "Hej fra Jarvis"); d.tap("#ccType button")
    until(lambda: any(e.get("v") == "Hej fra Jarvis" for e in st.inputs[before:]), "tekst"); print("✓ tastatur")
    d.shot(f"{name}-2"); d.js("document.activeElement.blur()"); time.sleep(1)
    before = len(st.inputs); d.swipe_canvas(0.5, 0.75, 0.5, 0.25)
    until(lambda: any(e["k"] == "wheel" and e["dy"] < 0 for e in st.inputs[before:]), "stryg = rul"); print("✓ rul")
    d.tap("#ccFull"); time.sleep(0.8)
    r = d.js("const r=document.querySelector('.sty').getBoundingClientRect();return [r.left,r.top,innerWidth-r.right,innerHeight-r.bottom].map(Math.round)")
    assert all(abs(x) <= 2 for x in r), ("fuld skærm", r)
    before = len(st.inputs); d.tap_canvas(0.75, 0.6)
    c = until(lambda: next((e for e in st.inputs[before:] if e["k"] == "click"), None), "tryk i fuld skærm"); assert abs(c["x"] - 0.75) < 0.02 and abs(c["y"] - 0.6) < 0.03, c
    d.shot(f"{name}-3"); d.tap("#ccFull"); time.sleep(0.5); print("✓ fuld skærm")
    assert d.js("return document.documentElement.scrollWidth-innerWidth") <= 1, "vandret rul"
    d.js("scrollTo(0,0)"); d.tap("[data-cc=stopall]"); until(lambda: st.stopped, "nødstop"); until(lambda: vis("[data-cc=release]"), "nødstop vises"); d.shot(f"{name}-4")
    d.tap("[data-cc=release]"); until(lambda: not st.stopped, "ophævet"); print("✓ nødstop")
    errs = [e for e in d.js("return window.__f||[]") if "ServiceWorker" not in e and "fetch" not in e.lower() and "Load failed" not in e]
    assert not errs, errs
    print("ALT OK", name)


CENTER = "const e=document.querySelector(%s);e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]"
CANVAS = "const e=document.querySelector('#ccCanvas');if(!document.querySelector('.sty.full'))e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width*%s,r.y+r.height*%s]"


class Base:
    def tap(self, sel):
        self.js(CENTER % json.dumps(sel)); time.sleep(0.3)
        self.at(*self.js(CENTER % json.dumps(sel)))

    def tap_canvas(self, x, y):
        self.js(CANVAS % (x, y)); time.sleep(0.4)
        self.at(*self.js(CANVAS % (x, y)))

    def swipe_canvas(self, x0, y0, x1, y1):
        self.js(CANVAS % (x0, y0)); time.sleep(0.4)
        self.swipe(self.js(CANVAS % (x0, y0)), self.js(CANVAS % (x1, y1)))


SHIM = """<script>window.__e=[];for(const t of ['pointerdown','pointerup','pointercancel','click'])addEventListener(t,e=>{__e.push([t,e.clientX,e.clientY,e.target.dataset?.cc||e.target.id||e.target.tagName]);if(__e.length>60)__e.shift()},true);
(function loop(){fetch('/__cmd').then(r=>r.json()).then(async c=>{if(!c.id)return;let v;try{v=Function(c.js)()}catch(e){v={__err:String(e)}}await fetch('/__res',{method:'POST',body:JSON.stringify({id:c.id,v:v===undefined?null:v})})}).catch(()=>new Promise(r=>setTimeout(r,500))).then(loop)})()</script>"""


class Ios(Base):
    """Rigtig Safari i Apples simulator, uden automatisering i browseren: rigtige klik på simulatorens vindue (= en finger), og siden svarer selv på spørgsmål."""

    def __init__(self, base):
        import queue
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "mac"))
        from jarvis_mac.desk import desk
        self.d, self.base, self.q, self.res, self.n, self.k = desk(), base, queue.Queue(), {}, 0, None
        self.u = os.environ["IOS_UDID"]
        me = self

        def cmd(h):
            try: c = me.q.get(timeout=4)
            except queue.Empty: c = {}
            h.out(200, c)
        F.HOOKS["/__cmd"] = cmd
        F.HOOKS["/__kal"] = lambda h: h.out(200, b"<!doctype html><meta name=viewport content='width=device-width,initial-scale=1,viewport-fit=cover'><body style='margin:0;height:100dvh;background:#264;touch-action:none'>" + SHIM.encode(), "text/html")
        F.HOOKS["/index.html"] = lambda h: h.out(200, (F.LITE / "index.html").read_bytes().replace(b"<head>", b"<head>" + SHIM.encode(), 1), "text/html")
        F.HOOKS["/__res"] = lambda h, b: (me.res.__setitem__(b["id"], b), h.out(200, {}))
        subprocess.run(["osascript", "-e", 'tell application "Simulator" to activate', "-e", "delay 1", "-e", 'tell application "System Events" to keystroke "4" using command down'])
        time.sleep(3)
        subprocess.run(["xcrun", "simctl", "openurl", self.u, base + "/__kal"], check=True)
        until(lambda: self.js("return innerWidth"), "Safari i simulatoren", 120); time.sleep(3)
        print("enhed:", self.js("return navigator.userAgent+' '+innerWidth+'x'+innerHeight"), "vindue", self.win())
        x, y, w, h = self.win(); pts = []
        for fx, fy in ((0.4, 0.4), (0.6, 0.6)):
            self.js("__e.length=0"); a = (x + w * fx, y + h * fy)

            def hit():
                self.quiet(); self.finger(*a); time.sleep(1.5); return self.js("return __e.find(x=>x[0]=='pointerdown')")
            try: e = until(hit, "et tryk når frem til Safari", 25)
            except SystemExit:
                (SHOTS / "mac.png").write_bytes(self.d.grab(1200, 60)[0]); self.shot("sim"); raise
            pts.append((a, e[1:3])); time.sleep(1)
        (a0, b0), (a1, b1) = pts
        self.k = [((a1[i] - a0[i]) / (b1[i] - b0[i]), a0[i] - b0[i] * (a1[i] - a0[i]) / (b1[i] - b0[i])) for i in (0, 1)]; print("skala", self.k)

    def finger(self, x, y):
        """Som en finger: ned, et øjeblik, op (et lynhurtigt museklik overses af simulatoren)."""
        self.d.move(x, y); time.sleep(0.1); self.d.button("left", True); time.sleep(0.09); self.d.button("left", False)

    def quiet(self):
        """macOS spørger på en helt ny maskine, om Python må søge på netværket – og dækker simulatoren. Svar nej."""
        import Quartz
        for w in Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, 0):
            b = w["kCGWindowBounds"]
            if w.get("kCGWindowOwnerName") == "UserNotificationCenter" and b["Height"] > 80:
                print("lukker systemdialog", dict(b)); self.finger(b["X"] + b["Width"] * 0.28, b["Y"] + b["Height"] * 0.88); time.sleep(1.5)

    def win(self):
        import Quartz
        for w in Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, 0):
            b = w["kCGWindowBounds"]
            if w.get("kCGWindowOwnerName") == "Simulator" and b["Height"] > 200 and w.get("kCGWindowLayer") == 0:
                return b["X"], b["Y"], b["Width"], b["Height"]
        raise RuntimeError("intet simulatorvindue")

    def js(self, s):
        self.n += 1; me = self.n; self.q.put({"id": me, "js": s}); end = time.time() + 12
        while time.time() < end:
            if me in self.res:
                v = self.res.pop(me)["v"]
                if isinstance(v, dict) and "__err" in v: raise RuntimeError(v["__err"])
                return v
            time.sleep(0.03)
        raise RuntimeError("siden svarede ikke")

    def open(self, u):
        self.js(f"setTimeout(()=>{{location.href={json.dumps(u.replace('/manifest.webmanifest', '/__kal'))}}},200)"); time.sleep(6)

    def shot(self, n):
        subprocess.run(["xcrun", "simctl", "io", self.u, "screenshot", str(SHOTS / f"{n}.png")], capture_output=True)

    def mac(self, x, y): return self.k[0][0] * x + self.k[0][1], self.k[1][0] * y + self.k[1][1]

    def at(self, x, y):
        self.quiet(); self.js("__e.length=0"); self.finger(*self.mac(x, y)); time.sleep(1); print("tryk", round(x), round(y), "→", self.js("return __e"))

    def swipe(self, a, b):
        self.d.move(*self.mac(*a)); time.sleep(0.05); self.d.button("left", True)
        for i in range(1, 13):
            self.d.move(*self.mac(a[0] + (b[0] - a[0]) * i / 12, a[1] + (b[1] - a[1]) * i / 12)); time.sleep(0.03)
        self.d.button("left", False)

    def type(self, sel, text):
        self.tap(sel); time.sleep(2)
        subprocess.run(["osascript", "-e", f'tell application "System Events" to keystroke {json.dumps(text)}']); time.sleep(2)

    def quit(self): pass


class Pw(Base):
    def __init__(self, page, touch): self.pg, self.t = page, touch
    def open(self, u): self.pg.goto(u)
    def js(self, s): return self.pg.evaluate("(s)=>Function(s)()", s)
    def shot(self, n): self.pg.screenshot(path=str(SHOTS / f"{n}.png"))
    def at(self, x, y): self.pg.touchscreen.tap(x, y)
    def type(self, sel, text): self.pg.fill(sel, text)

    def swipe(self, a, b):       # Playwright kan ikke stryge – send de samme pointer-hændelser, som en finger giver
        self.js(f"""const c=document.querySelector('#ccStage'),e=(t,x,y)=>c.dispatchEvent(new PointerEvent(t,{{pointerId:7,pointerType:'touch',clientX:x,clientY:y,bubbles:true}}));c.setPointerCapture=()=>{{}};
          e('pointerdown',{a[0]},{a[1]});for(let i=1;i<9;i++)e('pointermove',{a[0]}+({b[0]}-{a[0]})*i/8,{a[1]}+({b[1]}-{a[1]})*i/8);e('pointerup',{b[0]},{b[1]})""")


class Android(Pw):
    """Chrome på Android: siden læses gennem DevTools, men alle tryk er rigtige fingre fra Android selv."""

    def clear(self):
        """Luk Chromes egne beskeder ("få notifikationer", "føj til startskærm"), der ligger oven på siden."""
        for _ in range(4):
            sh("uiautomator", "dump", "/sdcard/u.xml"); x = sh("cat", "/sdcard/u.xml")
            m = re.search(r'(?:text|content-desc)="(?:No thanks|Close|Got it|Dismiss)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]', x)
            if not m: return
            a = list(map(int, m.groups())); sh("input", "tap", str((a[0] + a[2]) // 2), str((a[1] + a[3]) // 2)); time.sleep(2)

    def place(self):
        """Hvor på telefonens skærm ligger siden? (statuslinje og adresselinje oven over)."""
        dpr = self.js("return devicePixelRatio")
        sh("uiautomator", "dump", "/sdcard/u.xml"); x = sh("cat", "/sdcard/u.xml")
        m = re.search(r'class="android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]', x) or re.search(r'compositor_view_holder[^>]*bounds="\[(\d+),(\d+)\]', x)
        return dpr, int(m[1]) if m else 0, int(m[2]) if m else 0

    def px(self, x, y):
        k, l, t = self.place(); ox, oy = self.js("return [visualViewport.offsetLeft,visualViewport.offsetTop]"); return round(l + (x - ox) * k), round(t + (y - oy) * k)

    def at(self, x, y): sh("input", "tap", *map(str, self.px(x, y)))
    def swipe(self, a, b): sh("input", "swipe", *map(str, (*self.px(*a), *self.px(*b), 500)))

    def type(self, sel, text):
        self.tap(sel); time.sleep(1.5); sh("input", "text", text.replace(" ", "%s")); time.sleep(1)

    def shot(self, n): (SHOTS / f"{n}.png").write_bytes(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def sh(*a): return subprocess.run(["adb", "shell", *a], capture_output=True, text=True, timeout=60).stdout


if __name__ == "__main__":
    import atexit; atexit.register(small)
    srv, base = F.serve(st, 8944); mode = sys.argv[1]
    if mode == "ios":
        kind = sys.argv[2]; d = Ios(base)
        try: scenario(d, base, kind.lower(), kind)
        except BaseException:
            d.shot(kind.lower() + "-fejl"); print(d.js("return document.querySelector('.sty')?.innerText"), d.js("return window.__f")); raise
        finally: d.quit()
    else:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            if mode == "android":
                subprocess.run(["adb", "reverse", "tcp:8944", "tcp:8944"], check=True)
                sh("pm", "grant", "com.android.chrome", "android.permission.POST_NOTIFICATIONS")
                sh("am", "set-debug-app", "--persistent", "com.android.chrome")
                subprocess.run(["adb", "shell", "echo 'chrome --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line"])
                sh("am", "start", "-n", "com.android.chrome/com.google.android.apps.chrome.Main", "-d", base + "/manifest.webmanifest")
                subprocess.run(["adb", "forward", "tcp:9222", "localabstract:chrome_devtools_remote"], check=True)
                until(lambda: urllib.request.urlopen("http://127.0.0.1:9222/json/version", timeout=3).read(), "Chrome på Android", 90)
                b = p.chromium.connect_over_cdp("http://127.0.0.1:9222"); pg = until(lambda: next((x for x in b.contexts[0].pages if "8944" in x.url), None), "fanen")
                print("enhed:", sh("getprop", "ro.product.model").strip(), "Android", sh("getprop", "ro.build.version.release").strip(), b.version)
                d = Android(pg, True); tab = "tablet" in sys.argv
                try: scenario(d, base, "android-tablet" if tab else "android-telefon", "Android-tablet" if tab else "Android-telefon")
                except BaseException: d.shot("android-fejl"); print(sh("logcat", "-d", "-t", "4000", "*:E")[-6000:]); raise
            else:
                b = (p.chromium if mode == "chromium" else p.webkit).launch()
                for n, want in (("iPhone 15", "iPhone"), ("iPad Pro 11", "iPad")):
                    c = b.new_context(**p.devices[n]); pg = c.new_page()
                    if want == "iPad": pg.add_init_script("Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5})")
                    scenario(Pw(pg, True), base, "webkit-" + want.lower(), want); st.stopped = ""; st.sessions.clear()
