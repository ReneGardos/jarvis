"""Ende-til-ende: den RIGTIGE hjælper på en rigtig skærm (Xvfb + Chromium), styret fra appen som iPhone, iPad og computer.

  DISPLAY=:77 python lite/tests/styring_e2e.py               mod den falske server (kører overalt)
  DISPLAY=:77 python lite/tests/styring_e2e.py http          det samme uden WebSocket
  … backend                                                  mod den rigtige FastAPI-server med Postgres: TO server-instanser på samme database,
                                                             rigtig login, parring med kode, hjælperen som sit eget program (kører i CI)
"""
import asyncio, json, os, pathlib, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request

HERE = pathlib.Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent.parent / "mac")]
import styring_server as F
from playwright.async_api import async_playwright

REAL, HTTP = "backend" in sys.argv, "http" in sys.argv
SHOTS = pathlib.Path(os.environ.get("SHOTS") or tempfile.mkdtemp())
SHOTS.mkdir(parents=True, exist_ok=True)
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15"
WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140"
PAGE = """<body style='margin:0;background:#264'><h1 style='color:#fff'>Den rigtige computer</h1><textarea id=a style='position:fixed;left:200px;top:200px;width:600px;height:200px;font-size:30px'></textarea>
<button id=b style='position:fixed;left:900px;top:200px;width:200px;height:100px' onclick='this.n=(this.n||0)+1;this.textContent=this.n'>0</button>"""
procs = []


def call(base, path, method="GET", body=None, token=None, headers=None):
    r = urllib.request.Request(base + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                               headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {}), **(headers or {})})
    try:
        with urllib.request.urlopen(r, timeout=40) as x:
            return x.status, json.loads(x.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


async def until(fn, what, t=15):
    end, v = time.time() + t, None
    while time.time() < end:
        v = fn()
        v = await v if asyncio.iscoroutine(v) else v
        if v:
            return v
        await asyncio.sleep(0.1)
    raise AssertionError(f"Ventede forgæves på: {what} (sidst: {v!r})")


def start_backend(origin):
    """To instanser af den rigtige server på samme database – som på Vercel, hvor telefon og computer kan ramme hver sin."""
    env = {**os.environ, "DATABASE_URL": os.environ["TEST_DATABASE_URL"], "JARVIS_MASTER_KEY": "x4yTjJ0e4b3v2Q6c8u9kYqk1tR0pH6m3w8aZbN5sFgE=", "JWT_SECRET": "test-jwt-secret-som-er-lang-nok-til-hs256",
           "ADMIN_EMAIL": "ejer@jarvis.test", "ADMIN_PASSWORD": "Ejer-adgangskode-123", "JARVIS_SERVERLESS": "1", "JARVIS_SCHEDULER": "0", "RUN_MIGRATIONS_ON_START": "1",
           "UPLOAD_DIR": tempfile.mkdtemp(), "BACKUP_DIR": tempfile.mkdtemp(), "QDRANT_URL": "http://127.0.0.1:9", "OLLAMA_URL": "http://127.0.0.1:9", "FRONTEND_ORIGIN": origin}
    urls = []
    for port in (8931, 8932):
        procs.append(subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port), "--log-level", "warning"], cwd=HERE.parent.parent / "backend", env=env))
        urls.append(f"http://127.0.0.1:{port}")
        for _ in range(240):
            try:
                urllib.request.urlopen(urls[-1] + "/api/docs", timeout=2); break
            except OSError:
                time.sleep(0.5)
        else:
            raise SystemExit("serveren startede ikke")
    return urls


async def main():
    st = F.State(); st.devices = [F.device()]
    if HTTP: st.ws_ok = False
    _, web = F.serve(st)
    token, agent, lv, th = "t", None, None, None
    A = B = web
    if REAL:
        A, B = start_backend(web)
        token = call(A, "/api/auth/login", "POST", {"email": "ejer@jarvis.test", "password": "Ejer-adgangskode-123"})[1]["access_token"]
        me = call(A, "/api/auth/me", token=token)[1]
        code = call(A, "/api/devices/pair", "POST", token=token)[1]["code"]
        env = {**os.environ, "JARVIS_MAC_HOME": tempfile.mkdtemp(), "PYTHONPATH": str(HERE.parent.parent / "mac")}
        run = [sys.executable, "-m", "jarvis_mac"]
        subprocess.run([*run, "full"], env=env, check=True)
        cfgf = pathlib.Path(env["JARVIS_MAC_HOME"]) / "config.json"
        share = tempfile.mkdtemp()
        cfgf.write_text(json.dumps({**json.loads(cfgf.read_text()), "folders": [share], "network": False}))
        subprocess.run([*run, "pair", code, "--server", A, "--name", "Stue-pc"], env=env, check=True)
        assert subprocess.run([*run, "pair", code, "--server", A], env={**env, "JARVIS_MAC_HOME": tempfile.mkdtemp()}).returncode == 1, "koden virkede to gange"
        agent = subprocess.Popen([*run, "run"], env=env); procs.append(agent)
        did = (await until(lambda: call(A, "/api/control/overview", token=token)[1]["devices"], "computeren"))[0]["id"]
    else:
        me = {"id": 1, "role": "super_admin", "email": "r@x"}
    async with async_playwright() as p:
        tb = await p.chromium.launch(headless=False, args=["--window-position=0,0", "--window-size=1280,800"])
        t = await (await tb.new_context(no_viewport=True)).new_page()
        await t.set_content(PAGE)
        vb = await p.chromium.launch()

        async def dev(name, w, h, ua, touch, api):
            c = await vb.new_context(viewport={"width": w, "height": h}, user_agent=ua, has_touch=touch, is_mobile=touch and w < 600, device_scale_factor=2 if touch else 1, service_workers="block")
            await c.add_init_script(f"localStorage.setItem('jarvis_backend_url','{api}');localStorage.setItem('jarvis_backend_token','{token}');localStorage.setItem('jarvis_backend_user',{json.dumps(json.dumps(me))});localStorage.setItem('jarvis_device_account','{me['id']}');")
            g = await c.new_page(); g.errs = []; g.on("pageerror", lambda e: g.errs.append(str(e)))
            g.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
            await g.goto(web + "/index.html#computer"); await g.wait_for_selector(".sty-pick button", timeout=40000)
            return g

        async def live(g):
            await g.click("[data-cc=live]", timeout=15000)

        g = await dev("tlf", 390, 844, IPHONE, True, A)
        await live(g)
        if not REAL:
            from jarvis_mac import live as L
            from jarvis_mac.client import Client
            from jarvis_mac.desk import desk
            await until(lambda: st.sessions, "session")
            lv = L.Live(1, Client(web, "jdv_x"), desk()); th = threading.Thread(target=lv.run, daemon=True); th.start()
        await g.wait_for_selector(".sty-stage.on", timeout=25000)
        W, H = await t.evaluate("[screen.width, screen.height]")
        a, b = await t.evaluate("""() => { const f = (e) => { const r = document.querySelector(e).getBoundingClientRect(); return [r.x + r.width / 2 + screenX + (outerWidth - innerWidth) / 2, r.y + r.height / 2 + screenY + outerHeight - innerHeight]; }; return [f('#a'), f('#b')]; }""")

        async def pt(g, q):
            r = await g.locator("#ccCanvas").bounding_box()
            return r["x"] + q[0] / W * r["width"], r["y"] + q[1] / H * r["height"]
        val, btn = (lambda: t.evaluate("a.value")), (lambda: t.inner_text("#b"))

        async def is_(fn, want, what, sec=15):
            async def f(): return (await fn()) == want
            await until(f, what, sec)
        # 1 iPhone: tryk i feltet, skriv, tryk på knappen
        await g.touchscreen.tap(*await pt(g, a)); await g.click("#ccKb"); await g.fill("#ccText", "Hej fra iPhone æøå €"); await g.press("#ccText", "Enter")
        await is_(val, "Hej fra iPhone æøå €", "teksten fra telefonen"); print("✓ iPhone: tryk og skriv")
        await g.touchscreen.tap(*await pt(g, b)); await is_(btn, "1", "knappen"); await g.screenshot(path=str(SHOTS / "telefon.png"))
        # 2 iPad på den ANDEN server: ser den samme session, kan ikke styre før "Tag styringen"
        ip = await dev("ipad", 834, 1112, IPAD, True, B)
        await until(lambda: ip.locator("#ccOver:has-text('Fortsæt her')").count(), "fortsæt her")
        await live(ip); await ip.wait_for_selector(".sty-stage.on", timeout=25000)
        assert "iPhone styrer" in await ip.inner_text("#ccWho"), await ip.inner_text("#ccWho")
        await ip.touchscreen.tap(*await pt(ip, b)); await asyncio.sleep(1.5); assert await btn() == "1", "en enhed uden styring måtte klikke"
        await ip.click("#ccTake"); await until(lambda: ip.locator("#ccWho:has-text('Du styrer')").count(), "styring"); await ip.touchscreen.tap(*await pt(ip, b))
        await is_(btn, "2", "klik fra iPad"); await until(lambda: g.locator("#ccWho:has-text('Mac styrer'), #ccWho:has-text('iPad styrer')").count(), "telefonen ser skiftet")
        print("✓ iPad: samme session" + (" gennem en anden server" if REAL else "") + ", tager styringen"); await ip.screenshot(path=str(SHOTS / "tablet.png"))
        # 3 computer: mus og tastatur, inkl. genvejstaster
        pc = await dev("pc", 1440, 900, WIN, False, A)
        await live(pc); await pc.wait_for_selector(".sty-stage.on", timeout=25000); await pc.click("#ccTake"); await until(lambda: pc.locator("#ccWho:has-text('Du styrer')").count(), "styring")
        await pc.mouse.click(*await pt(pc, a)); await pc.keyboard.press("Control+a"); await pc.keyboard.type("Fra Windows @ 1"); await pc.keyboard.press("Enter")
        await is_(val, "Fra Windows @ 1\n", "teksten fra computeren"); print("✓ Computer: mus, tastatur og Ctrl+A"); await pc.screenshot(path=str(SHOTS / "computer.png"))
        # 4 pause: intet når frem
        await pc.click("#ccHold"); await until(lambda: pc.locator("#ccWho:has-text('På pause')").count(), "pause"); await pc.mouse.click(*await pt(pc, b)); await asyncio.sleep(1.5)
        assert await btn() == "2"; await pc.click("#ccHold"); await until(lambda: pc.locator("#ccWho:has-text('Du styrer')").count(), "fortsæt"); print("✓ Pause og fortsæt")
        for q in (g, ip, pc):
            assert await q.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "vandret rul"
        if REAL:
            await real(A, B, token, did, share, agent)
        # 5 nødstop fra telefonen rammer alle
        await g.click("[data-cc=stopall]"); await until(lambda: pc.locator("#ccStopped:has-text('Alt er stoppet')").count(), "nødstop på computeren", 20)
        n = await btn(); await pc.mouse.click(*await pt(pc, b)) if await pc.locator(".sty-stage.on").count() else None; await asyncio.sleep(1); assert await btn() == n
        if REAL:
            s, r = call(B, f"/api/devices/{did}/actions", "POST", {"action": "battery", "args": {}}, token); assert s == 409, (s, r)
            assert not call(A, "/api/control/overview", token=token)[1]["sessions"]
        else:
            await until(lambda: not th.is_alive(), "hjælperen slipper skærmen")
        await g.click("[data-cc=release]"); await until(lambda: g.locator("[data-cc=live]").count(), "ophævet", 20); print("✓ Nødstop og ophæv")
        if REAL:                                           # fjernet adgang: nøglen dør med det samme
            assert call(A, f"/api/devices/{did}", "DELETE", token=token)[0] == 200
            await until(lambda: agent.poll() is not None, "hjælperen stopper, når adgangen fjernes", 40); print("✓ Fjernet adgang lukker hjælperen")
        assert not (g.errs + ip.errs + pc.errs), (g.errs, ip.errs, pc.errs)


async def real(A, B, token, did, share, agent):
    def act(action, args, base=B):
        s, r = call(base, f"/api/devices/{did}/actions", "POST", {"action": action, "args": args}, token)
        assert s == 200, (action, s, r)
        return r
    import base64
    r = await asyncio.to_thread(act, "file_put", {"folder": share, "name": "hej.txt", "data": base64.b64encode("Hej æøå".encode()).decode()})
    assert r["status"] == "done", r
    assert (pathlib.Path(share) / "hej.txt").read_text() == "Hej æøå"
    r = await asyncio.to_thread(act, "file_get", {"path": share + "/hej.txt"}); assert base64.b64decode(r["result"]["data"]).decode() == "Hej æøå"
    r = await asyncio.to_thread(act, "file_get", {"path": "/etc/passwd"}); assert r["status"] == "failed", "filer uden for mapperne må ikke kunne hentes"
    r = await asyncio.to_thread(act, "file_op", {"op": "trash", "path": share + "/hej.txt"}); assert r["status"] == "done" and not (pathlib.Path(share) / "hej.txt").exists()
    r = await asyncio.to_thread(act, "shell", {"command": "echo $((40+2))"}); assert r["result"].get("stdout", "").strip() == "42", r
    r = await asyncio.to_thread(act, "shell", {"command": "rm -rf ~/noget"}); assert r["status"] == "failed", "farlig kommando uden ja"
    print("✓ Filer og terminal – og grænserne holder")
    assert call(A, f"/api/devices/{did}", "PATCH", {"perm": {"terminal": False}}, token)[0] == 200
    s, r = call(B, f"/api/devices/{did}/actions", "POST", {"action": "shell", "args": {"command": "echo 1"}}, token); assert s == 409, (s, r)
    print("✓ Rettigheder pr. computer")


try:
    asyncio.run(main())
    print("ALT OK", SHOTS)
finally:
    for x in procs:
        x.kill()
