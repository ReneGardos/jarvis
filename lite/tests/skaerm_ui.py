"""Fjernsyn som skærm, ende til ende i to rigtige browsere: fjernsynet viser en kode, telefonen siger ja, og telefonen styrer hele appen.

  python lite/tests/skaerm_ui.py            direkte forbindelse (WebRTC) mellem de to
  python lite/tests/skaerm_ui.py relay      uden WebRTC: alt går gennem serverens postkasse
"""
import asyncio, json, os, pathlib, sys, tempfile, time, urllib.request

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import skaerm_server as F
from playwright.async_api import async_playwright

RELAY = "relay" in sys.argv
SHOTS = pathlib.Path(os.environ.get("SHOTS") or tempfile.mkdtemp())
SHOTS.mkdir(parents=True, exist_ok=True)
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
def _png(w=64, h=40):
    import struct, zlib
    raw = b"".join(b"\x00" + b"".join(bytes((x * 4 % 256, y * 6 % 256, 180)) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))  # noqa: E731
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


PNG = _png()


async def until(fn, what, t=20):
    end, v = time.time() + t, None
    while time.time() < end:
        v = fn()
        v = await v if asyncio.iscoroutine(v) else v
        if v:
            return v
        await asyncio.sleep(0.1)
    raise AssertionError(f"Ventede forgæves på: {what} (sidst: {v!r})")


async def main():
    st = F.State()
    srv, web = F.serve(st)

    def post(path, body, token="tok-a"):
        r = urllib.request.Request(web + path, method="POST", data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
        return json.loads(urllib.request.urlopen(r, timeout=10).read())

    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--disable-features=WebRtcHideLocalIpsWithMdns", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        base = f"localStorage.setItem('jarvis_backend_url','{web}');" + ("delete window.RTCPeerConnection;" if RELAY else "")
        # --- fjernsynet: ikke logget ind, viser en kode
        tc = await b.new_context(viewport={"width": 1280, "height": 720}, service_workers="block", permissions=["camera"])
        await tc.add_init_script(base)
        tv = await tc.new_page(); tv.errs = []; tv.on("pageerror", lambda e: tv.errs.append(str(e)))
        await tv.goto(web + "/tv.html")
        code = await until(lambda: tv.evaluate("(() => { const t = document.getElementById('code').textContent.replace(/\\s/g, ''); return /^[A-Z0-9]{6}$/.test(t) ? t : '' })()"), "koden på fjernsynet")
        assert await tv.locator("#qr svg").count() == 1
        await tv.screenshot(path=SHOTS / "1-fjernsyn-kode.png")
        # --- telefonen: logget ind, skriver koden og siger ja
        me = st.users["tok-a"]
        pc = await b.new_context(viewport={"width": 390, "height": 844}, user_agent=IPHONE, has_touch=True, is_mobile=True, device_scale_factor=2, service_workers="block")
        await pc.add_init_script(base + f"localStorage.setItem('jarvis_backend_token','tok-a');localStorage.setItem('jarvis_backend_user',{json.dumps(json.dumps(me))});localStorage.setItem('jarvis_device_account','1');")
        ph = await pc.new_page(); ph.errs = []; ph.on("pageerror", lambda e: ph.errs.append(str(e)))
        ph.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await ph.goto(web + "/index.html#skaerm")
        await ph.wait_for_selector("#skmCodeIn", timeout=40000)
        assert await ph.locator("#tvBtn").is_visible(), "cast-knappen står altid i toppen, når man er logget ind"
        await ph.screenshot(path=SHOTS / "2-telefon-forbind.png", full_page=True)
        await ph.fill("#skmCodeIn", "zzzzzz"); await ph.click("#skmCode button")
        await until(lambda: ph.evaluate("document.getElementById('toast').textContent.includes('forkert')"), "afvisning af forkert kode")
        await ph.fill("#skmCodeIn", code.lower()); await ph.click("#skmCode button")
        await ph.wait_for_selector(".skm-ask")
        assert "30 dage" in await ph.inner_text(".skm-ask") and st.links[1]["status"] == "pending", "intet sker, før man har sagt ja"
        await ph.screenshot(path=SHOTS / "3-telefon-ja.png")
        await ph.click("[data-skm=yes]")
        await ph.wait_for_selector("#skmPad")
        # --- fjernsynet får sit eget login og starter hele appen
        await tv.wait_for_selector("body.tv .tv-badge", timeout=40000)
        assert await tv.evaluate("localStorage.getItem('jarvis_backend_token')") == st.links[1]["token"] != "tok-a"
        want = "Via serveren" if RELAY else "Direkte forbindelse"
        await until(lambda: ph.evaluate(f"document.getElementById('skmPill').textContent.startsWith('{want}')"), f"forbindelsen: {want}")
        await until(lambda: tv.evaluate("document.querySelector('.tv-badge span').textContent.includes('iPhone')"), "fjernsynet ved, hvem der styrer")
        assert not await ph.locator("#tvBtn").is_hidden()
        # --- gå til en side
        await ph.click("[data-skm='go:chat']")
        await until(lambda: tv.evaluate("document.body.dataset.tab === 'chat' && !!document.getElementById('input')"), "chatten på fjernsynet")
        await until(lambda: ph.evaluate("document.getElementById('skmNow').textContent.includes('viser Chat')"), "telefonen ved, hvad fjernsynet viser")
        # --- pegepladen: en finger der stryger, flytter markøren
        await ph.evaluate("document.getElementById('skmPad').scrollIntoView({ block: 'center' })")
        pad = await ph.locator("#skmPad").bounding_box()
        cur = lambda: tv.evaluate("document.querySelector('.tv-cur').style.transform")  # noqa: E731
        before = await cur()
        cdp = await pc.new_cdp_session(ph)
        touch = lambda kind, pts: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})  # noqa: E731
        x0, y0 = pad["x"] + 60, pad["y"] + pad["height"] / 2
        await touch("touchStart", [(x0, y0)])
        for i in range(1, 9):
            await touch("touchMove", [(x0 + i * 12, y0 + i * 6)])
        await touch("touchEnd", [])
        await until(lambda: tv.evaluate("document.querySelector('.tv-cur').classList.contains('on')"), "markøren vises")
        await until(lambda: asyncio.ensure_future(cur()), "markøren", 5)
        assert await cur() != before, "markøren flyttede sig ikke"

        async def point(sel):
            """Flyt markøren til midten af et element på fjernsynet (prøver igen, hvis siden når at flytte sig)."""
            z = "(+document.documentElement.style.zoom || 1)"
            hit = f"(() => {{ const m = document.querySelector('.tv-cur').style.transform.match(/translate\\(([-\\d.]+)px, ?([-\\d.]+)px/), el = m && document.elementFromPoint(m[1] * {z}, m[2] * {z}); return !!el && !!el.closest({json.dumps(sel)}) }})()"

            async def attempt():
                r = await tv.evaluate(f"(() => {{ const r = document.querySelector({json.dumps(sel)}).getBoundingClientRect(); return [(r.left + r.width / 2) / (innerWidth - 1), (r.top + r.height / 2) / (innerHeight - 1)] }})()")
                post("/api/tv/1/send", {"to": "tv", "msgs": [{"k": "at", "x": r[0], "y": r[1]}]})
                await asyncio.sleep(0.5)
                return await tv.evaluate(hit)
            await until(attempt, f"markøren står på {sel}", 15)
        # --- tryk i chatfeltet på fjernsynet (et tryk på pladen = klik), og skriv fra telefonens tastatur
        await point("#input")
        await touch("touchStart", [(x0, y0)]); await touch("touchEnd", [])
        await until(lambda: tv.evaluate("document.activeElement?.id === 'input'"), "chatfeltet har fokus efter et tryk på pladen")
        await until(lambda: ph.evaluate("document.getElementById('skmNow').textContent.includes('skrivefelt')"), "telefonen ved, at der kan skrives")
        await ph.locator("#skmText").press_sequentially("Hej Jarvos", delay=25)
        await ph.locator("#skmText").press("Backspace"); await ph.locator("#skmText").press("Backspace")
        await ph.locator("#skmText").press_sequentially("is æøå", delay=25)
        await until(lambda: tv.evaluate("document.getElementById('input').value === 'Hej Jarvis æøå'"), "teksten står i chatfeltet på fjernsynet", 10)
        await tv.screenshot(path=SHOTS / "4-fjernsyn-chat.png")
        await ph.screenshot(path=SHOTS / "5-telefon-fjernbetjening.png", full_page=True)
        # --- kast op: tekst og billede på hele skærmen
        await ph.fill("#skmBoard", "Mødet starter kl. 10"); await ph.click("[data-skm=say]")
        await until(lambda: tv.evaluate("document.querySelector('.tv-board-text')?.textContent === 'Mødet starter kl. 10'"), "teksten på fjernsynet")
        await tv.screenshot(path=SHOTS / "6-fjernsyn-tekst.png")
        await ph.set_input_files("#skmFile", {"name": "billede.png", "mimeType": "image/png", "buffer": PNG})
        await until(lambda: tv.evaluate("(document.querySelector('.tv-board img')?.naturalWidth || 0) > 0"), "billedet på fjernsynet")
        await until(lambda: ph.evaluate("!document.getElementById('skmClear').hidden"), "Ryd skærmen-knappen")
        await ph.click("[data-skm=clear]")
        await until(lambda: tv.evaluate("!document.querySelector('.tv-board')"), "skærmen er ryddet")
        # --- et foto til Jarvis lander som vedhæftet billede i chatten
        await ph.set_input_files("#skmShot", {"name": "foto.png", "mimeType": "image/png", "buffer": PNG})
        await until(lambda: tv.evaluate("!!document.querySelector('#attach img')"), "fotoet er vedhæftet i chatten på fjernsynet")
        # --- kameraet ved fjernsynet (Chromes kunstige kamera)
        await ph.click("[data-skm=cam]")
        await until(lambda: tv.evaluate("(document.querySelector('.tv-cam video')?.videoWidth || 0) > 0"), "kameraet ved fjernsynet")
        await until(lambda: ph.evaluate("document.getElementById('skmCam').getAttribute('aria-pressed') === 'true'"), "telefonen ved, at kameraet er tændt")
        await ph.click("[data-skm=cam]")
        await until(lambda: tv.evaluate("!document.querySelector('.tv-cam')"), "kameraet er slukket")
        # --- større skrift, og klik rammer stadig rigtigt
        await ph.click("[data-skm='zoom:1.5']")
        await until(lambda: tv.evaluate("document.documentElement.style.zoom === '1.5'"), "større på fjernsynet")
        await point("#cmdBtn")
        await ph.click("[data-skm=tap]")
        await until(lambda: tv.evaluate("!document.getElementById('cmdk').classList.contains('hidden')"), "klik rammer rigtigt med større skrift")
        await tv.screenshot(path=SHOTS / "7-fjernsyn-stoerre.png")
        await ph.click("[data-skm='key:Escape']")
        await ph.click("[data-skm='zoom:1']")
        # --- knappen i toppen kaster den side, man står på, op på fjernsynet
        await ph.evaluate("location.hash = ''"); await ph.click("#tabs [data-tab=home]"); await ph.click("#tvBtn")
        await until(lambda: tv.evaluate("document.body.dataset.tab === 'home'"), "siden blev kastet op")
        await ph.wait_for_selector("#skmPad")                                   # … og telefonen står ved fjernbetjeningen
        # --- med to fjernsyn vælger man på en liste, som når man caster fra en tv-app
        t2 = post("/api/tv/start", {"name": "Soveværelset"}); post("/api/tv/claim", {"code": t2["code"], "phone": "iPhone"})
        await ph.click("#tabs [data-tab=chat]"); await ph.click("#tvBtn")
        await ph.wait_for_selector(".skm-menu")
        assert await ph.locator(".skm-menu button").count() == 3 and "Soveværelset" in await ph.inner_text(".skm-menu")
        await ph.screenshot(path=SHOTS / "8-telefon-cast.png")
        await ph.click(".skm-menu button:has-text('Chrome på Linux')")
        await until(lambda: tv.evaluate("document.body.dataset.tab === 'chat'"), "det valgte fjernsyn viser siden")
        await ph.wait_for_selector("#skmPad")
        urllib.request.urlopen(urllib.request.Request(web + "/api/tv/2", method="DELETE", headers={"Authorization": "Bearer tok-a"}), timeout=10)
        # --- cast uden kode: Jarvis starter selv fjernsynet (gennem hjemmebasen). Fjernsynet åbner adressen og er forbundet med det samme.
        st.targets = [{"kind": "net", "id": 5, "name": "Stue-TV", "way": "Chromecast", "ready": True, "why": ""}, {"kind": "net", "id": 6, "name": "Køkken-TV", "way": "LG", "ready": False, "why": "Fjernsynet er slukket"}]
        await ph.click("#tabs [data-tab=chat]"); await ph.click("#tvBtn")
        await ph.wait_for_selector(".skm-menu")
        assert "Start Jarvis på" in await ph.inner_text(".skm-menu") and await ph.locator(".skm-menu button:has-text('Køkken-TV')").is_disabled()
        await ph.screenshot(path=SHOTS / "9-telefon-cast-start.png")
        await ph.click(".skm-menu button:has-text('Stue-TV')")
        await until(lambda: st.cast_url, "serveren bad fjernsynet åbne Jarvis")
        t2c = await b.new_context(viewport={"width": 1280, "height": 720}, service_workers="block")
        await t2c.add_init_script(base)
        tv2 = await t2c.new_page(); tv2.errs = []; tv2.on("pageerror", lambda e: tv2.errs.append(str(e)))
        await tv2.goto(st.cast_url)                                               # det, Chromecasten/fjernsynets browser gør
        await tv2.wait_for_selector("body.tv .tv-badge", timeout=40000)
        await until(lambda: tv2.evaluate("document.body.dataset.tab === 'chat'"), "det nystartede fjernsyn viser den side, telefonen stod på", 30)
        await ph.wait_for_selector("#skmPad")
        await until(lambda: ph.evaluate("document.getElementById('skmNow').textContent.startsWith('Stue-TV')"), "telefonen styrer det nye fjernsyn")
        assert not tv2.errs, tv2.errs
        urllib.request.urlopen(urllib.request.Request(web + "/api/tv/3", method="DELETE", headers={"Authorization": "Bearer tok-a"}), timeout=10)
        st.targets = []
        await tv2.close()
        # --- en anden konto kan hverken sende eller læse
        try:
            post("/api/tv/1/send", {"to": "tv", "msgs": [{"k": "go", "page": "chat"}]}, "tok-b"); raise AssertionError("fremmed konto kunne sende")
        except urllib.error.HTTPError as e:
            assert e.code == 404
        # --- afbryd fra telefonen: fjernsynet logges af og viser en ny kode
        await ph.click("[data-tool=skaerm]", force=True) if await ph.locator("[data-tool=skaerm]").is_visible() else await ph.evaluate("document.querySelector('[data-tool=skaerm]').click()")
        await ph.wait_for_selector("[data-skm=unlink]")
        await ph.click("[data-skm=unlink]")
        await tv.wait_for_url("**/tv.html", timeout=20000)
        new = await until(lambda: tv.evaluate("(() => { const t = document.getElementById('code').textContent.replace(/\\s/g, ''); return /^[A-Z0-9]{6}$/.test(t) ? t : '' })()"), "ny kode efter afbrydelse")
        assert new != code and await tv.evaluate("localStorage.getItem('jarvis_backend_token')") is None and await tv.evaluate("localStorage.getItem('jarvis_tv')") is None
        await ph.wait_for_selector("#skmCodeIn")
        assert await ph.locator("#skmPad").count() == 0
        errs = [e for e in tv.errs + ph.errs if "ResizeObserver" not in e]
        assert not errs, errs
        await b.close()
    srv.shutdown()
    print(f"OK – Fjernsyn ({'via serveren' if RELAY else 'direkte forbindelse'}). Billeder: {SHOTS}")


asyncio.run(main())
