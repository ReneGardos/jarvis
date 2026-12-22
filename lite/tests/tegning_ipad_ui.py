"""Tegning og Design på iPad: stående, liggende og delt skærm (touch).

- Design: siden bliver stående, når man vælger noget (hoppede før til toppen), og huset er synligt, mens man vælger.
- Plan: hele tegnefladen med bundlinje kan ses uden at rulle, alle værktøjer er synlige, og planen tilpasses, når iPad'en drejes.
- Ingen vandret scroll, og ingen knapper under 40 px.

Kør:  python lite/tests/tegning_ipad_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
SIZES = {"mini-staaende": (744, 1133), "ipad-staaende": (834, 1194), "ipad-liggende": (1194, 834), "pro-liggende": (1366, 1024), "delt": (507, 1133)}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


SMALL = """() => [...document.querySelectorAll('.cad-app button, .cad-app summary, .cad-app select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height < 40; })
  .map(e => (e.id || e.className || e.textContent).toString().slice(0, 30) + ' ' + Math.round(e.getBoundingClientRect().height))"""


async def run(browser, name, w, h):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=True, is_mobile=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("import('./app.js').then(m => m.go('tegning'))")
    await page.wait_for_selector(".pe-toolbar", timeout=60000)
    await page.wait_for_timeout(1200)

    # Plan: bundlinjen er på skærmen (og over dokken), og alle værktøjer kan ses
    r = await page.evaluate("""() => { const b = s => document.querySelector(s)?.getBoundingClientRect(), dock = b('.dock'), t = document.querySelector('.pe-toolbar');
      return { status: b('.pe-status').bottom, limit: dock?.width ? dock.top : innerHeight, tools: t.scrollWidth - t.clientWidth }; }""")
    assert r["status"] <= r["limit"] + 1, (name, "bundlinjen er skjult", r)
    assert r["tools"] <= 1, (name, "værktøjer skæres af", r)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-plan.png"))

    # Hver fane: ingen vandret scroll og ingen små trykflader
    for p in await page.evaluate("[...document.querySelectorAll('.cad-tabs [data-pane]')].map(b => b.dataset.pane)"):
        await page.evaluate("p => document.querySelector(`.cad-tabs [data-pane=\"${p}\"]`).click()", p)
        await page.wait_for_timeout(500)
        over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        small = await page.evaluate(SMALL)
        assert over <= 1, (name, p, "vandret scroll", over)
        assert not small, (name, p, "små trykflader", small[:6])

    # Design: hop til Facade, vælg – siden må ikke flytte sig, og huset skal kunne ses
    await page.evaluate("document.querySelector('.cad-tabs [data-pane=build]').click()")
    await page.wait_for_selector("[data-facade]")
    await page.evaluate("document.querySelector('[data-jump^=Facade]').click()")
    await page.wait_for_timeout(1200)
    btn = page.locator("[data-facade]:not(.on)").nth(1)
    key = await btn.get_attribute("data-facade")
    before, y0 = await page.evaluate("scrollY"), (await btn.bounding_box())["y"]
    old = await page.evaluate("document.querySelector('.ds-prev').innerHTML")
    await btn.tap()
    await page.wait_for_timeout(600)
    chosen = page.locator(f"[data-facade='{key}']")
    assert before > 300 and abs(await page.evaluate("scrollY") - before) < 60, (name, "siden hoppede", before, await page.evaluate("scrollY"))
    assert abs((await chosen.bounding_box())["y"] - y0) < 3, (name, "valget flyttede sig under fingeren")
    assert await chosen.get_attribute("aria-pressed") == "true"
    assert await page.evaluate("document.querySelector('.ds-prev').innerHTML") != old, (name, "huset skiftede ikke")
    pv = await page.evaluate("(() => { const r = document.querySelector('.ds-prev svg').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()")
    assert pv[0] > 50 and pv[1] < pv[2], (name, "huset er ikke synligt", pv)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-design.png"))

    # Skyder: huset følger med, mens man trækker, og tegningen gemmes først, når man slipper
    live = await page.evaluate("""async () => { const p = () => document.querySelector('.ds-prev').innerHTML, a = p(), r = document.querySelector('[data-pitch]'), { state } = await import('./core.js'), m = state.settings.cadModel;
      r.value = +r.value + 9; r.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(f => setTimeout(f, 200)); return [a !== p(), state.settings.cadModel === m]; }""")
    assert live == [True, True], (name, "skyderen viser ikke ændringen", live)

    # Drej iPad'en: planen tilpasses den nye bredde
    await page.evaluate("document.querySelector('.cad-tabs [data-pane=plan]').click(); scrollTo(0, 0)")
    await page.set_viewport_size({"width": h, "height": w})
    await page.wait_for_timeout(700)
    fit = await page.evaluate("(() => { const s = document.querySelector('.pe-svg'), r = s.getBoundingClientRect(), v = s.viewBox.baseVal; return Math.abs(r.width / r.height - v.width / v.height); })()")
    assert fit < 0.03, (name, "planen blev ikke tilpasset efter drejning", fit)
    assert not errors, (name, errors)
    await ctx.close()
    print("OK", name)


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, (w, h) in SIZES.items():
            await run(browser, name, w, h)
        await browser.close()


asyncio.run(main())
