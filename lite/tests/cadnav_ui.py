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
    page = await ctx.new_page(); fejl = []; page.on("pageerror", lambda e: fejl.append(str(e)[:200])); page.on("console", lambda m: fejl.append(m.text[:200]) if m.type == "warning" and ("navigation" in m.text or "miniature" in m.text) else None)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("Promise.all([import('./core.js'), import('./cad.js')]).then(([m, c]) => { m.state.settings.cadModel = c.demoHouse(); m.save('settings'); })"); await page.evaluate("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(1200)
    tryk = lambda s: page.locator(s).first.tap() if touch else page.locator(s).first.click(); ev = page.evaluate; bred = await ev("document.querySelector('.ws-host').clientWidth >= 1000")
    shot = lambda n: page.screenshot(path=str(SHOTS / f"nav-{name}-{n}.png")) if SHOTS else asyncio.sleep(0)
    pane = lambda: ev("document.querySelector('.cad-app').dataset.pane"); smal = lambda: ev("document.documentElement.scrollWidth - innerWidth")
    assert await ev("document.querySelector('.cad-app').classList.contains('lys')"), (name, "lyst papir er standard")
    # Tegninger åbner som oversigt, og alle miniaturer er rigtige billeder
    await tryk(".ws-modes [data-mode='docs']"); assert await pane() == "docs0"; n = await page.locator(".nv-kort").count(); assert n >= 7
    await page.wait_for_function("n => document.querySelectorAll('#cadDocs .nv-ark.klar').length === n", arg=n, timeout=60000); await page.wait_for_timeout(350); await shot("tegninger")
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
    await tryk(".nv-find"); await page.wait_for_timeout(350); await shot("find"); assert await page.locator(".nv-fl").count() > 25; await page.keyboard.press("Escape"); await page.wait_for_timeout(250); assert await page.locator(".nv-p").count() == 0
    await soeg("planløsnig"); assert "Planløsning" in await page.locator(".nv-x").first.inner_text(); await page.keyboard.press("Enter"); await page.wait_for_timeout(300); assert await pane() == "forbedr"
    await soeg("sofabord"); await tryk(".nv-x"); await page.wait_for_timeout(500); assert await pane() == "plan" and "sofabord" in await page.locator(".cd-hint").first.inner_text(); await shot("indsaet"); await tryk(".cd-hint button")
    await soeg("versioner"); await page.keyboard.press("Enter"); await page.wait_for_selector(".cad-ov, .cad-ovbox", timeout=5000); await page.keyboard.press("Escape"); await ev("document.querySelectorAll('.cad-ov').forEach(e => e.remove())")
    await ev("window.__sendt = null; document.querySelector('#cadAsk').onsubmit = (e) => { e.preventDefault(); window.__sendt = document.querySelector('#cadPrompt').value; }; 0"); await soeg("gør stuen større"); assert "Bed Jarvis" in await page.locator(".nv-x").first.inner_text(); await shot("besked"); await page.keyboard.press("Enter"); assert await ev("window.__sendt") == "gør stuen større"
    if not touch: await page.keyboard.press("Control+k"); await page.wait_for_selector(".nv-p"); await page.keyboard.press("Escape"); await page.wait_for_timeout(250)
    # Mørkt papir huskes
    await ev("document.querySelector('.nv-papir').click()"); await ev("import('./app.js').then(m => m.go('chat'))"); await page.wait_for_timeout(300); await ev("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar"); assert not await ev("document.querySelector('.cad-app').classList.contains('lys')"), (name, "valget af papir blev glemt")
    assert await smal() <= 0, (name, "vandret scroll"); assert not fejl, (name, fejl[:4]); await ctx.close(); print("OK", name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for n, w, h, t in (("telefon", 390, 844, True), ("ipad", 834, 1194, True), ("computer", 1366, 900, False)): await run(b, n, w, h, t)
        await b.close()
if __name__ == "__main__": asyncio.run(main())
