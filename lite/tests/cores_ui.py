"""Browsertest: sidemenu (ét Agent-HQ-punkt, kan skjules), partikel-kernen i toppen (telefon → Hjem) og
tale fra kernen/tale-knappen på computer. Falsk mikrofon, ingen netværk.
Kør:  python lite/tests/cores_ui.py [mappe-til-skærmbilleder]"""
import asyncio, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"

async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix == ".js" else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})

async def open_page(browser, vp):
    ctx = await browser.new_context(viewport=vp, device_scale_factor=1.5, service_workers="block", permissions=["microphone"])
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")  # login-skærmen springes over
    page = await ctx.new_page()
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab=home]"); await page.wait_for_timeout(900)
    await page.evaluate("import('./core.js').then(({ state }) => { state.settings.voiceBrief = false; })")   # intet oplæst overblik i testen
    await page.evaluate(WATCH)
    return ctx, page, errs

WATCH = """(() => { window.__voice = []; new MutationObserver(() => window.__voice.push(document.body.dataset.voice))
  .observe(document.body, { attributes: true, attributeFilter: ["data-voice"] }); })()"""

async def voice_on(page):
    # talen startede (headless har ingen rigtig mikrofon, så den kan stoppe igen – det vigtige er at trykket startede den)
    await page.wait_for_function("(window.__voice || []).some((v) => v && v !== 'off')", timeout=8000)
    await page.evaluate("import('./voice.js').then((v) => v.stopVoice())"); await page.wait_for_timeout(200)
    await page.evaluate("window.__voice = []")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        # ---- Computer
        ctx, page, errs = await open_page(b, {"width": 1440, "height": 900})
        await page.wait_for_selector("nav.rail .rail-core canvas")
        labels = await page.evaluate("[...document.querySelectorAll('nav.rail .rail-main [data-rail]')].map((x) => x.dataset.rail)")
        assert labels == ["home", "chat", "voice", "company", "code"], labels
        await page.evaluate("import('./app.js').then((m) => m.go('firma'))"); await page.wait_for_selector(".firm")
        assert await page.is_visible("#talkFab"), "tale-knappen skal vises på computer"
        if SHOTS: await page.screenshot(path=str(SHOTS / "kerne-computer.png"))
        await page.click("#talkFab"); await voice_on(page)
        await page.click("nav.rail .rail-core"); await voice_on(page)
        # skjul menuen → kernen i toppen tager over og taler
        await page.click("nav.rail .rail-hide"); await page.wait_for_timeout(400)
        assert await page.evaluate("document.querySelector('nav.rail').getBoundingClientRect().right <= 1"), "menuen skal være væk"
        assert await page.is_visible("#railShow") and await page.is_visible("#orb canvas")
        if SHOTS: await page.screenshot(path=str(SHOTS / "kerne-computer-skjult.png"))
        await page.click("#orb"); await voice_on(page)
        await page.reload(); await page.wait_for_selector("nav.rail"); await page.wait_for_timeout(500)
        assert await page.evaluate("document.body.classList.contains('rail-hidden')"), "valget huskes"
        await page.click("#railShow"); await page.wait_for_timeout(400)
        await page.wait_for_function("document.querySelector('nav.rail').getBoundingClientRect().left >= -1", timeout=3000)   # glidningen er færdig (tolerér en brøkdel af en pixel)
        assert not errs, errs
        await ctx.close(); print("computer: OK")
        # ---- Telefon
        ctx, page, errs = await open_page(b, {"width": 390, "height": 844})
        assert await page.is_visible("#orb canvas"), "partikel-kernen i toppen"
        assert not await page.is_visible("#talkFab")
        await page.evaluate("import('./app.js').then((m) => m.go('firma'))"); await page.wait_for_selector(".firm")
        await page.click("#orb"); await page.wait_for_selector(".dash-panel, .dash", timeout=5000)
        assert await page.evaluate("document.body.dataset.tab") == "home"
        if SHOTS: await page.screenshot(path=str(SHOTS / "kerne-mobil.png"))
        assert not errs, errs
        await ctx.close(); print("mobil: OK")
        await b.close()

asyncio.run(main())
