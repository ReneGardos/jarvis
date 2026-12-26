"""Browsertest: Webstudiet er let at finde på telefon og iPad (Værktøjer, chattens +-menu, sidemenu, søgning, egen indretning).

Kør:  python lite/tests/webfind_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


LOGIN = "localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));"
INSIDE = """(s) => { const c = document.querySelector(s), r = c.getBoundingClientRect(), p = c.closest('.sheet-panel').getBoundingClientRect();
  const b = [...c.querySelectorAll('button')].map((x) => x.getBoundingClientRect());
  return r.top >= p.top && r.bottom <= Math.min(innerHeight, p.bottom) && r.left >= 0 && r.right <= innerWidth && b.every((x) => x.height >= 43.5 && x.left >= r.left && x.right <= r.right)
    && [...c.querySelectorAll('.wc-kinds button')].every((x) => x.scrollWidth <= x.clientWidth + 1); }"""


async def run(browser, name, w, h, wide):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=True, service_workers="block"); await ctx.add_init_script(LOGIN)
    page = await ctx.new_page(); errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    shot = lambda n: page.screenshot(path=str(SHOTS / f"find-{name}-{n}.png")) if SHOTS else asyncio.sleep(0)
    kind = lambda k: page.wait_for_function("(k) => document.querySelector(`.web-home [data-kind=${k}]`)?.getAttribute('aria-pressed') === 'true'", arg=k, timeout=15000)
    go = lambda t: page.evaluate("(t) => import('./app.js').then((m) => m.go(t))", t)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0")
    if wide:   # iPad på tværs: fast sidemenu
        await page.wait_for_selector("nav.rail .rail-main [data-rail=code]"); await shot("menu")
        assert await page.locator("nav.rail [data-rail=code]").count() == 1
        await page.click("nav.rail [data-rail=code]"); await kind("side")
    else:
        await page.wait_for_selector("#sheet .web-card", state="attached")
        await page.click("[data-tab=menu]"); await page.wait_for_timeout(400)
        assert await page.evaluate(INSIDE, "#sheet .web-card"), (name, "kortet skal kunne ses uden at rulle"); await shot("vaerktoejer")
        await page.fill("#sheetSearch", "hjemmeside"); assert await page.is_visible("#sheet .web-card")
        await page.fill("#sheetSearch", "faktura"); assert not await page.is_visible("#sheet .web-card")
        await page.fill("#sheetSearch", "")
        await page.click("#sheet .web-card [data-kind=spil]"); await kind("spil"); await shot("spil")
        await go("home"); await page.click("[data-tab=menu]"); await page.click("#sheet .wc-main"); await page.wait_for_selector(".web-home")
        # En menu, man selv har indrettet og skjult Webstudiet i, kan ikke gemme kortet
        await page.evaluate("import('./core.js').then((m) => { m.state.settings.menuLayout = { webPinned: true, hidden: ['code'], order: {}, catOrder: ['Beregnere'], custom: [], dock: null }; m.save('settings'); })")
        await page.wait_for_timeout(300); await page.reload(); await page.wait_for_selector("#sheet .web-card", state="attached")
        await page.click("[data-tab=menu]"); assert await page.is_visible("#sheet .web-card") and await page.locator("#sheet .sheet-grid [data-tool=code]").count() == 0
        await page.click("#sheetClose")
    # Chattens +-menu
    await go("chat"); await page.click("#fnBtn"); await page.wait_for_selector("#fnSheet .web-card"); await page.wait_for_timeout(400)
    assert await page.evaluate(INSIDE, "#fnSheet .web-card"), (name, "+-menuen"); await shot("plus")
    await page.fill(".fn-search", "spil"); assert await page.is_visible("#fnSheet .web-card") and not await page.is_visible(".fn-none")
    await page.fill(".fn-search", ""); await page.click("#fnSheet .web-card [data-kind=program]"); await kind("program")
    await page.wait_for_timeout(700)   # sidens lille indgang (4 px bredere undervejs) er slut
    assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth") and not errs, (name, errs)
    await ctx.close(); print("OK", name)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        for a in [("telefon", 390, 844, False), ("lille-telefon", 320, 568, False), ("ipad", 820, 1180, False), ("ipad-tvaers", 1180, 820, True)]: await run(b, *a)
        await b.close()

asyncio.run(main())
