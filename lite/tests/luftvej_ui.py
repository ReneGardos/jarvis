"""Tegning → Fra adresse med et hus, man har tegnet: Jarvis finder garage, træer, hæk, terrasse og indkørsel på fotoet, man slår fra og
retter, planen lægges på det rigtige hus, og det hele kan ses og rettes i Plan og 3D. Kør: python lite/tests/luftvej_ui.py [telefon|ipad|computer] [mappe til skærmbilleder]"""
import asyncio, json, pathlib, sys
from urllib.parse import urlparse
from playwright.async_api import async_playwright
sys.path.insert(0, str(pathlib.Path(__file__).parent)); import luft_ui as U

SHOTS = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None


async def run(b, N):
    w, h, touch = U.SIZES[N]; ctx = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); fejl, foto = [], {}; page.on("pageerror", lambda e: fejl.append(str(e)[:300]))

    async def net(r):
        u = urlparse(r.request.url); c = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json"}
        if r.request.method == "OPTIONS": return await r.fulfill(status=204, headers=c)
        if u.path.endswith("/dossier"): return await r.fulfill(status=200, headers=c, body=json.dumps(U.dossier(True)))
        if u.path.endswith("/luftfoto"): return await r.fulfill(status=200, headers=c, body=json.dumps({"bbox": [U.X - 40, U.Y - 40, U.X + 40, U.Y + 40], "size": 768, "data": foto["d"], "kilde": "Tegnet til test", "skarp": True}))
        await r.abort()
    await page.route("**/*", net); await page.route(U.BASE + "**", U.serve); await page.goto(U.BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    foto["d"] = await page.evaluate("async () => { const L = await import('./tests/luftbillede.js'), b = L.luftbillede({ ...L.HAVEN, S: 768 }), c = document.createElement('canvas'); c.width = c.height = 768; const g = c.getContext('2d'), i = g.createImageData(768, 768); i.data.set(b.data); g.putImageData(i, 0, 0); return c.toDataURL('image/png'); }")
    await page.evaluate("""async () => { const { state, save } = await import('./core.js'), P = [[0, 0], [15200, 0], [15200, 8200], [0, 8200]]; state.settings.cadModel = { units: 'mm', wallHeight: 2500, slab: true, roof: { type: 'gable', pitch: 25, overhang: 500 }, walls: [...P.map((a, i) => { const b = P[(i + 1) % 4]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], thickness: 350, type: 'ext', openings: i === 0 ? [{ type: 'door', width: 1000, height: 2100, sill: 0, pos: 5000 }] : [] }; }), { x1: 6000, y1: 0, x2: 6000, y2: 8200, thickness: 100, type: 'int', openings: [] }], labels: [{ x: 3000, y: 4000, text: 'Stue' }, { x: 10000, y: 4000, text: 'Køkken' }], items: [] }; state.settings.cadProjectId = 'p1'; save('settings'); const m = await import('./app.js'); m.go('chat'); await new Promise(r => setTimeout(r, 300)); m.go('tegning'); }""")
    await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(700)
    press = lambda s: page.locator(s).first.tap() if touch else page.locator(s).first.click(); tap = lambda q: page.touchscreen.tap(*q) if touch else page.mouse.click(*q)
    shot = lambda n: page.screenshot(path=str(SHOTS / f"vej-{N}-{n}.png")) if SHOTS else asyncio.sleep(0)
    await press("#wsAdr") if await page.locator("#wsAdr").is_visible() else (await press(".cad-more > summary"), await press("#cadAddr"))
    await page.fill("#lfAdr", "Testvej 1, 7430 Ikast"); await press(".lf-go"); await page.wait_for_selector("#lfPanel:not([hidden])", timeout=30000)
    await page.wait_for_function("document.querySelector('#lfVent').hidden && !document.querySelector('.lf-go').disabled", timeout=60000); await page.wait_for_timeout(300); await shot("1-fundet")
    # Fundet af sig selv – og slået fra og til igen
    t = await page.inner_text("#lfHint"); assert all(k in t for k in ("garage", "udhus", "3 træer", "terrasse", "indkørsel", "hæk")), f"{N}: {t}"
    n = await page.locator(".lf-ude").count(); await press("[data-fra='Træ']"); assert await page.locator(".lf-ude").count() == n - 3; await press("[data-fra='Træ']"); assert await page.locator(".lf-ude").count() == n
    # Sæt et træ ind, fjern det, og vælg terrassen med et tryk
    paa = lambda x, y: page.evaluate("([x, y]) => { const r = document.querySelector('#lfImg').getBoundingClientRect(); return [r.left + x / 80 * r.width, r.top + y / 80 * r.height]; }", [x, y])
    await press("[data-m='vaelg']"); await press("[data-ny='Træ']"); await tap(await paa(46, 58)); await page.wait_for_timeout(200); assert await page.input_value("[data-type]") == "Træ" and await page.locator(".lf-ude").count() == n + 1; await shot("2-nyt-trae")
    await press("[data-r='fjern']"); await tap(await paa(35.6, 47)); await page.wait_for_timeout(200); assert await page.input_value("[data-type]") == "Terrasse"
    # Grunden: et tryk på en side giver et nyt hjørne, et tryk på hjørnet fjerner det
    await press("[data-m='grund']"); await page.wait_for_timeout(300); await shot("3-grund"); s = await page.evaluate("(() => { const r = [...document.querySelectorAll('.lf-gside')].map(q => q.getBoundingClientRect()).sort((a, b) => a.left - b.left)[0]; return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    await tap(s); await page.wait_for_timeout(200); assert await page.locator(".lf-pt").count() == 5; await tap(s); await page.wait_for_timeout(200); assert await page.locator(".lf-pt").count() == 4, f"{N}: hjørnet blev ikke fjernet"
    # Planen lægges på huset
    await press("[data-go='om']"); await page.wait_for_selector("#lfPladsOk"); await page.wait_for_timeout(300); await shot("4-plads"); await press("[data-pl='90']"); await press("[data-pl='find']"); await page.wait_for_timeout(300); await press("#lfPladsOk")
    await page.wait_for_selector("#luftOv", state="detached", timeout=40000); await page.wait_for_timeout(600)
    if await page.locator("#cadSheetOv [data-x]").count(): await press("#cadSheetOv [data-x]")
    m = await page.evaluate("import('./core.js').then(q => { const m = q.state.settings.cadModel, f = m.site.frame; return { ting: m.omg.ting.map(t => t.t), v: m.omg.v, el: m.site.elementer.map(e => e.type).sort(), ud: m.site.udhuse.map(u => u.type).sort(), v0: f.theta * 180 / Math.PI, tag: m.design?.cover }; })")
    assert m["ting"].count("trae") == 3 and "haek" in m["ting"] and m["el"] == ["indkoersel", "terrasse"] and m["ud"] == ["Garage", "Udhus"] and m["v"] == "luft" and m["tag"] == "tegl_roed", f"{N}: {m}"
    assert min(abs((m["v0"] + 23) % 180), abs((m["v0"] + 23) % 180 - 180)) < 2, f"{N}: planen er drejet {m['v0']:.1f}°, huset ligger 23° skævt"
    # Garagen vælges i Plan og bliver til en carport
    await page.wait_for_timeout(6500); q = await page.evaluate("(() => { const r = [...document.querySelectorAll('[data-udhus]')].find(q => q.nextElementSibling.textContent === 'Garage').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * .7]; })()"); await tap(q); await page.wait_for_timeout(500); await shot("5-garage"); assert "Garage" in await page.inner_text(".pe-props")
    if not await page.locator("[data-ude='type']").is_visible(): await press(".pe-mere")
    await page.select_option("[data-ude='type']", "Carport"); await page.wait_for_timeout(300); assert await page.evaluate("import('./core.js').then(q => q.state.settings.cadModel.site.udhuse.some(u => u.type === 'Carport'))")
    await page.evaluate("document.querySelector(\"[data-pane='3d']\").click()"); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_timeout(9000); await page.evaluate("import('./cad-ui.js').then(m => m.v3d().fra([-24000, -52000, 40000], [12000, -6000, 0], 1))"); await page.wait_for_timeout(1000); await shot("6-3d")
    assert not fejl, f"{N}: {fejl[:4]}"; print("OK", N, flush=True); await ctx.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for n in ([sys.argv[1]] if len(sys.argv) > 1 else ["telefon", "ipad"]): await run(b, n)
        await b.close()
if __name__ == "__main__": asyncio.run(main())
