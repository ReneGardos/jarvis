"""Browsertest: siden Animationer (30 skabeloner, egen tekst, skift skabelon) – telefon og computer.

Kør:  python lite/tests/anim_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
INK = "(() => { const c = document.querySelector('#animCv'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const seen = new Set(); for (let i = 0; i < d.length; i += 4 * 97) seen.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); return seen.size; })()"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)

    # Værktøjer-menuen har knappen, og den åbner siden
    await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
    await page.wait_for_selector("#sheet:not(.hidden)", timeout=20000)
    await page.locator('#sheet button[data-tool="animationer"]').click()
    await page.wait_for_selector("#animCv", timeout=30000)
    assert await page.locator("#animGrid [data-anim]").count() == 30
    await page.wait_for_function(f"{INK} > 2", timeout=15000)                    # lærredet er ikke tomt

    # Egen tekst gemmes og tegnes; skift af skabelon bevarer teksten
    await page.fill('#animForm [name="titel"]', "Min egen titel")
    assert not await page.locator('#animForm [name="tal"]').is_visible()          # Overskrift bruger ikke tal
    assert await page.evaluate("import('./core.js').then((m) => m.state.settings.anim.data.titel)") == "Min egen titel"
    await page.locator('#animGrid [data-anim="graf"]').click()
    await page.wait_for_function("document.querySelector('#animName')?.textContent === 'Graf der tegner sig'", timeout=15000)
    assert await page.input_value('#animForm [name="titel"]') == "Min egen titel"
    await page.fill('#animForm [name="tal"]', "10 20 15 40")
    assert await page.locator('#animGrid [data-anim="graf"]').get_attribute("aria-pressed") == "true"
    await page.wait_for_function(f"{INK} > 2", timeout=15000)
    for b in ["#animPlay", "#animRec", "#animPng"]:
        assert await page.locator(b).is_visible(), b
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=10000)
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert w <= 1, f"vandret scroll {w}px ({name})"
    if SHOTS:
        await page.wait_for_timeout(4500)
        await page.evaluate("window.scrollTo(0, 0)")
        await page.screenshot(path=str(SHOTS / f"anim-{name}.png"), full_page=True)
    assert not errors, errors
    await browser.close()
    print("ok", name)


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 800})

asyncio.run(main())
