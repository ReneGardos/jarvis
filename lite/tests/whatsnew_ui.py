"""Browsertest: "Nyt i Jarvis" på forsiden (telefon + computer) – vises, Åbn fører til siden, × skjuler det og huskes.
Kør:  python lite/tests/whatsnew_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"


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
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    # Forsiden viser højst ét kom-i-gang-kort, og "Kom i gang" går forud – her er det lukket, så nyhederne vises
    await page.evaluate("import('./core.js').then(m => { m.state.settings.forbind = { ...(m.state.settings.forbind || {}), dismissed: true }; })")
    for _ in range(3):
        await page.evaluate("import('./app.js').then(m => m.go('home'))")
        try:
            await page.wait_for_selector("#wnCard", timeout=15000); break
        except Exception:
            pass
    t = await page.inner_text("#wnCard")
<<<<<<< HEAD
    assert "Nyt i Jarvis" in t and "Webstudie" in t, t
=======
    nyt = await page.evaluate("import('./whatsnew.js').then(m => m.NEWS[0])")   # altid den nyeste, så testen ikke skal rettes ved hver nyhed
    assert "Nyt i Jarvis" in t and nyt["title"] in t, t
>>>>>>> origin/main
    assert await page.locator("#wnCard [data-wn-go]").count() == 1                 # kun det nyeste – forsiden skal være kort
    assert await page.locator(".dash-quick [data-go='live']").count() == 1
    if SHOTS: await page.screenshot(path=str(SHOTS / f"nyt-{name}.png"))
    assert await page.evaluate("document.querySelector('#wnCard').offsetHeight") <= 60   # én smal linje, så kortene kommer først
    await page.click("#wnCard summary")                                           # teksten foldes ud
<<<<<<< HEAD
    await page.click("#wnCard [data-wn-go='code']")
    await page.wait_for_function("document.querySelector('#view h2')?.textContent === 'Hvad skal vi lave?'", timeout=15000)
=======
    await page.click(f"#wnCard [data-wn-go='{nyt['go']}']")
    await page.wait_for_selector("#wnCard", state="detached", timeout=15000)   # siden er skiftet
    if nyt["go"] == "lab": await page.wait_for_selector(".lab .lb-hero", timeout=15000)
>>>>>>> origin/main
    await page.evaluate("import('./app.js').then(m => m.go('home'))")
    await page.wait_for_selector("#wnClose")
    await page.click("#wnClose")
    await page.wait_for_function("!document.querySelector('#wnCard')", timeout=10000)
    seen = await page.evaluate("import('./core.js').then(m => m.state.settings.newsSeen)")
<<<<<<< HEAD
    assert seen == 16, seen                                                        # gemt i indstillingerne (følger med til andre enheder)
=======
    assert seen == nyt["id"], seen                                                        # gemt i indstillingerne (følger med til andre enheder)
>>>>>>> origin/main
    await page.evaluate("import('./app.js').then(m => m.go('chat'))")
    await page.evaluate("import('./app.js').then(m => m.go('home'))")
    await page.wait_for_selector(".dash-quick", timeout=20000)
    assert await page.locator("#wnCard").count() == 0                          # lukket = husket
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await browser.close()
    assert not errors, errors
    print("OK", name)


async def main():
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1440, "height": 900})

asyncio.run(main())
