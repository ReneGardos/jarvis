"""Stilarter og den store møbelsamling (telefon og computer): find en stil, overrask mig, bland selv, søg i ＋ Indsæt og sæt en pejs ind – i Plan og 3D.

Kør:  python lite/tests/stilarter_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
HUS = """async () => { const c = await import('./core.js'), O = await import('./arkitekt-ord.js'), m = O.husFraTekst('Tegn et hus på 160 m² med tre værelser og to bade').m; m.items = [];
  c.state.settings.cadModel = m; c.state.settings.cadPane = 'plan'; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""
M = "import('./core.js').then(m => m.state.settings.cadModel)"


async def run(b, navn, w, h, touch):
    c = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await c.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    p = await c.new_page(); p.set_default_timeout(120000); fejl = []; p.on("pageerror", lambda e: fejl.append(str(e)[:300]))
    await p.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await p.route(BASE + "**", serve)
    await p.goto(BASE + "index.html"); await p.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await p.evaluate(HUS); await p.wait_for_selector(".pe-svg", timeout=60000); await p.wait_for_timeout(1500)
    model = lambda: p.evaluate(M)
    async def tryk(s): await p.evaluate("(s) => { const e = document.querySelector(s); e.scrollIntoView({ block: 'center', inline: 'center' }); }", s); e = p.locator(s).first; await (e.tap(timeout=90000) if touch else e.click(timeout=90000))
    async def shot(n):
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await p.screenshot(path=str(SHOTS / f"stil-{navn}-{n}.png"))
    vent = lambda js: p.wait_for_function(js, timeout=60000)
    # ＋ Indsæt: søg, og sæt en pejs ind
    await tryk(".cd-btn"); await p.wait_for_selector(".cd-soeg"); await p.fill(".cd-soeg", "kamin"); await vent("[...document.querySelectorAll('.cd-it span')].some(e => e.textContent === 'Klassisk kamin')"); await shot("soeg")
    assert await p.evaluate("document.activeElement === document.querySelector('.cd-soeg')"), "man skal kunne skrive videre"
    ud = await p.evaluate("(() => { const m = document.querySelector('.cd-menu').getBoundingClientRect(); return m.right > innerWidth + 1 || m.bottom > innerHeight + 1 || [...document.querySelectorAll('.cd-soeg')].some(e => e.getBoundingClientRect().right > m.right || e.getBoundingClientRect().height < 43); })()"); assert not ud, (navn, "menuen går ud over kanten")
    await tryk(".cd-it[data-t='fam:pejs:0']"); await p.wait_for_selector(".cd-hint:not([hidden])"); r = await p.evaluate("(() => { const s = document.querySelector('.pe-svg').getBoundingClientRect(); return [s.x + s.width * .5, s.y + s.height * .45]; })()"); await (p.touchscreen.tap(*r) if touch else p.mouse.click(*r)); await p.wait_for_timeout(700)
    m = await model(); assert [t.get("fam") for t in m["items"]] == ["pejs"], (navn, m["items"]); await shot("pejs")
    await p.evaluate("import('./core.js').then(c => { c.state.settings.cadModel = { ...c.state.settings.cadModel, items: [] }; })"); await p.evaluate(HUS); await p.wait_for_timeout(1500)
    # Design → Indretning: find en stil i en gruppe, indret, bland selv, overrask
    await tryk(".ws-modes [data-mode='build']"); await p.wait_for_timeout(600); await tryk("[data-pane='indret']")
    await p.wait_for_selector("#cadIndret [data-gr]", timeout=30000); alle = await p.locator("#cadIndret .in-stil [data-stil]").count(); assert alle == 22, alle
    await tryk("#cadIndret [data-gr='moerkt']"); await p.wait_for_timeout(300); assert 3 <= await p.locator("#cadIndret .in-stil [data-stil]").count() < 12; await shot("stilarter")
    await tryk("#cadIndret [data-stil='artdeco']"); await vent("document.querySelector('#cadIndret [data-stil=artdeco]')?.getAttribute('aria-selected') === 'true'"); await tryk("#cadIndret [data-a='indret']"); await p.wait_for_selector(".in-svar", timeout=60000)
    m = await model(); assert m["finish"]["stil"] == "artdeco" and len(m["items"]) > 20; await tryk(".in-bland summary"); await p.wait_for_timeout(300); await tryk("[data-bk='skov']"); await p.wait_for_function(M + ".then(m => m.finish.bland?.koek === 'skov')", timeout=60000); await p.wait_for_timeout(500)
    m = await model(); assert any((t.get("p") or {}).get("farve") == "skov" for t in m["items"]), "køkkenet skifter farve"; assert await p.locator(".in-bland[open]").count() == 1; await p.evaluate("document.querySelector('.in-bland').scrollIntoView()"); await shot("bland")
    await tryk("[data-gr='']"); await tryk("[data-a='overrask']"); await p.wait_for_timeout(1500); m = await model(); assert m["finish"]["stil"] != "artdeco" and "bland" not in m["finish"]
    assert await p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "vandret scroll"
    smaa = await p.evaluate("[...document.querySelectorAll('#cadIndret button')].filter(e => { const r = e.getBoundingClientRect(); return r.width && Math.round(r.height) < 40; }).map(e => e.outerHTML.slice(0, 80))"); assert not smaa, smaa
    assert not fejl, fejl; print("OK", navn, flush=True); await c.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for navn, w, h, t in [("telefon", 390, 844, True), ("computer", 1366, 900, False)]: await run(b, navn, w, h, t)
        await b.close()

asyncio.run(main())
