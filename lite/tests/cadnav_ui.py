"""Tegning – navigationen (cad-nav.js) på telefon, iPad og computer: oversigter med miniaturer, titelmenu, søgefeltet, glidende markør, lyst papir.
Kør: python lite/tests/cadnav_ui.py [mappe-til-skærmbilleder]"""
import asyncio, pathlib, sys
from playwright.async_api import async_playwright
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None

async def run(b, name, w, h, touch):
    ctx = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(120000); fejl = []; page.on("pageerror", lambda e: fejl.append(str(e)[:200])); page.on("console", lambda m: fejl.append(m.text[:200]) if m.type == "warning" and ("navigation" in m.text or "miniature" in m.text) else None)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("Promise.all([import('./core.js'), import('./cad.js')]).then(([m, c]) => { m.state.settings.cadModel = c.demoHouse(); m.save('settings'); })"); await page.evaluate("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(1200)
    tryk = lambda s: page.locator(s).first.tap() if touch else page.locator(s).first.click(); ev = page.evaluate; bred = await ev("document.querySelector('.ws-host').clientWidth >= 1000")
    shot = lambda n: page.screenshot(path=str(SHOTS / f"nav-{name}-{n}.png")) if SHOTS else asyncio.sleep(0)
    pane = lambda: ev("document.querySelector('.cad-app').dataset.pane"); smal = lambda: ev("document.documentElement.scrollWidth - innerWidth")
    assert await ev("!document.querySelector('.cad-app').classList.contains('lys') && document.getElementById('cadLys').media === 'not all' && getComputedStyle(document.querySelector('.ws-top, .cad-app')).colorScheme !== 'light'"), (name, "Tegning skal være mørk som resten af appen fra start")
    # Tegninger åbner som oversigt, og alle miniaturer er rigtige billeder
    await tryk(".ws-modes [data-mode='docs']"); assert await pane() == "docs0"; n = await page.locator(".nv-kort").count(); assert n >= 7
    await page.wait_for_function("n => document.querySelectorAll('#cadDocs .nv-ark.klar').length === n", arg=n, timeout=60000); await page.wait_for_timeout(350); await shot("tegninger")
    for _ in range(25):   # markøren glider; på en langsom maskine tager det længere end de 280 ms
        if await ev("document.querySelector('.nv-flyt').getAnimations().length") == 0: break
        await page.wait_for_timeout(200)
    m = await ev("(() => { const a = document.querySelector('.nv-flyt').getBoundingClientRect(), b = document.querySelector('.ws-modes [aria-selected=true]').getBoundingClientRect(); return Math.abs(a.left - b.left) + Math.abs(a.width - b.width) + Math.abs(a.top - b.top); })()"); assert m < 3, (name, "markøren sidder forkert", m)
    await tryk(".nv-kort[data-til='facader']"); assert await pane() == "facader"; await page.wait_for_timeout(300)
    if not bred:
        assert await page.locator(".nv-titel").inner_text() == "Facader"; await tryk(".nv-titel"); await page.wait_for_timeout(250); await shot("titelmenu"); await tryk(".nv-menu [data-til='snit']"); assert await pane() == "snit"; assert await page.locator(".nv-menu").count() == 0
        await tryk(".nv-side [data-til='docs0']"); assert await pane() == "docs0"
    else: await tryk(".ws-sub [data-pane='snit']"); assert await pane() == "snit"
    # Et andet sted hen og tilbage: man lander, hvor man slap. Et tryk mere giver oversigten
    await ev("document.querySelector('.ws-sub [data-pane=tag]').click()"); await tryk(".ws-modes [data-mode='proj']"); assert await pane() == "proj0"; await shot("projekt"); assert await page.locator(".nv-t").count() == 4
    await tryk(".ws-modes [data-mode='docs']"); assert await pane() == "tag"; await tryk(".ws-modes [data-mode='docs']"); assert await pane() == "docs0"
    # Søgefeltet: gå til, stavefejl, indsæt, menulinje og besked til Jarvis
    async def soeg(t): await tryk(".nv-find"); await page.wait_for_selector(".nv-p"); await page.wait_for_timeout(220); await page.locator(".nv-s input").fill(t)
    await tryk(".nv-find"); await page.wait_for_timeout(350); await shot("find"); assert await page.locator(".nv-fl").count() > 25; await page.keyboard.press("Escape"); await page.wait_for_function("!document.querySelector('.nv-p')", timeout=15000)
    await soeg("planløsnig"); assert "Planløsning" in await page.locator(".nv-x").first.inner_text(); await page.keyboard.press("Enter"); await page.wait_for_timeout(300); assert await pane() == "forbedr"
    await soeg("sofabord"); await tryk(".nv-x"); await page.wait_for_timeout(500); assert await pane() == "plan" and "sofabord" in await page.locator(".cd-hint").first.inner_text(); await shot("indsaet"); await tryk(".cd-hint [data-h=luk]")
    await soeg("versioner"); await page.keyboard.press("Enter"); await page.wait_for_selector(".cad-ov, .cad-ovbox", timeout=5000); await page.keyboard.press("Escape"); await ev("document.querySelectorAll('.cad-ov').forEach(e => e.remove())")
    await ev("window.__sendt = null; document.querySelector('#cadAsk').onsubmit = (e) => { e.preventDefault(); window.__sendt = document.querySelector('#cadPrompt').value; }; 0"); await soeg("gør stuen større"); assert "Bed Jarvis" in await page.locator(".nv-x").first.inner_text(); await shot("besked"); await page.keyboard.press("Enter"); assert await ev("window.__sendt") == "gør stuen større"
    if not touch: await page.keyboard.press("Control+k"); await page.wait_for_selector(".nv-p"); await page.keyboard.press("Escape"); await page.wait_for_timeout(250)
    # Hvor meget der står på planen, og 3D i hjørnet
    synlig = lambda s: ev("(s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; }", s)
    await ev("document.querySelector(\"[data-pv='alt']\").click()"); await page.wait_for_timeout(150); assert await synlig(".pe-axb") and await synlig(".pe-dimtxt"); await ev("document.querySelector(\"[data-pv='enkel']\").click()"); await page.wait_for_timeout(300); assert not await synlig(".pe-dimtxt") and not await synlig(".pe-axb") and await synlig(".pe-label"), (name, "enkel plan")
    if touch and w < 700: assert not await synlig("#view3d"); await tryk(".pip-paa")
    await page.wait_for_function("(() => { const c = document.querySelector('#view3d canvas'); return c && c.getBoundingClientRect().width > 100 && c.getBoundingClientRect().width < 300; })()", timeout=30000); await page.wait_for_timeout(600); await shot("hjoerne")
    # Projektets forside: billedet af huset, næste skridt og rumfordeling. Bagefter er 3D gemt igen
    await ev("document.querySelector('.ws-sub [data-pane=proj0]').click()"); await page.wait_for_selector(".tvis-bil.klar", timeout=60000); await page.wait_for_timeout(900); await shot("forside"); assert await page.locator(".tvis-sk li").count() >= 5 and await page.locator(".tvis-ring").count() == 2; assert await ev("document.querySelector('[data-p=\"3d\"]').hidden"), (name, "3D blev stående fremme")
    # Fremvisning: alle sider fylder skærmen, og Escape lukker
    await tryk(".tvis-kn [data-vis]"); await page.wait_for_selector(".tvis-bj", timeout=90000); n = await page.locator(".tvis-side").count(); assert n == 6, (name, "sider", n)
    br = await ev("[...document.querySelectorAll('.tvis-side')].map((e, i) => [Math.round(e.getBoundingClientRect().width), Math.round(e.offsetLeft - i * innerWidth), ...[...e.querySelectorAll('.fuld img')].map(q => Math.round(q.getBoundingClientRect().width / innerWidth * 10))])"); assert all(q[0] == w and q[1] == 0 and all(z >= 10 for z in q[2:]) for q in br), (name, "siderne fylder ikke", br)
    await tryk(".tvis-bj [data-f='1']"); await page.wait_for_function("document.querySelector('.tvis-spor').scrollLeft > innerWidth * .9", timeout=8000); await shot("fremvis"); await page.keyboard.press("Escape"); await page.wait_for_timeout(200); assert await page.locator(".tvis-frem").count() == 0
    # Stilkort: et billede af huset i hver stil
    await tryk(".ws-modes [data-mode='build']"); await page.wait_for_function("(() => { const a = document.querySelectorAll('.ds-style'), b = document.querySelectorAll('.ds-style img'); return a.length > 4 && a.length === b.length; })()", timeout=60000); await shot("stil"); await tryk(".ws-modes [data-mode='plan']")
    # Tegning er mørk som resten af appen; lyst udseende kan slås til og huskes
    await ev("document.querySelector('.nv-papir').click()"); await ev("import('./app.js').then(m => m.go('chat'))"); await page.wait_for_timeout(300); await ev("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar"); assert await ev("document.querySelector('.cad-app').classList.contains('lys') && document.getElementById('cadLys').media === 'all'"), (name, "valget af udseende blev glemt")
    assert await smal() <= 0, (name, "vandret scroll"); assert not fejl, (name, fejl[:4]); await ctx.close(); print("OK", name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for n, w, h, t in (("telefon", 390, 844, True), ("ipad", 834, 1194, True), ("computer", 1366, 900, False)): await run(b, n, w, h, t)
        await b.close()
if __name__ == "__main__":
    asyncio.run(main())
    import naeste_ui   # næste skridt, frihånd og flugt-linjer kører i samme job
    asyncio.run(naeste_ui.main())
    import afstand_ui   # afstand og låse, og Jarvis går planen igennem
    asyncio.run(afstand_ui.main())
