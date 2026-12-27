"""3D med fingre: drej, knib, vrid, flyt, dobbelttryk, hold for at gribe et møbel, og gå rundt. Rigtige berøringer via Chrome."""
import asyncio, math, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]; BASE = "http://jarvis.test/"
async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"; f = ROOT / path
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else mimetypes.guess_type(str(f))[0] or "application/octet-stream"})

async def run(b, navn, w, h):
    ctx = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=True, is_mobile=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(120000); fejl = []; page.on("pageerror", lambda e: fejl.append(str(e)[:200]))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000); ev = page.evaluate
    await ev("Promise.all([import('./core.js'), import('./cad.js'), import('./cad-items.js')]).then(([m, c, i]) => { let h = c.demoHouse(); h.items = [{ id: 'sofa1', type: 'sofa', x: 7000, y: 2500, w: 2400, d: 900, rot: 0 }]; m.state.settings.cadModel = h; m.save('settings'); })")
    await ev("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(900)
    await ev("document.querySelector(\"[data-pane='3d']\").click()"); await page.wait_for_selector("#view3d canvas", timeout=60000)
    kam = lambda: ev("import('./cad-ui.js').then(m => m.v3d().kam())")
    async def ro():   # vent, til kameraet står stille
        a = await kam()
        for _ in range(60):
            await ev("new Promise(r => { let n = 0; const t = () => (++n > 3 ? r() : requestAnimationFrame(t)); requestAnimationFrame(t); })"); await page.wait_for_timeout(120); c = await kam()
            if all(abs(a[k] - c[k]) < 1e-9 for k in ("az", "el", "dist", "tx", "ty", "tz", "wx", "wz", "yaw")): return c
            a = c
        raise AssertionError((navn, "kameraet falder ikke til ro"))
    await page.wait_for_timeout(1500); await ro(); cdp = await ctx.new_cdp_session(page)
    pos = lambda x, y, z=0: ev("([x, y, z]) => document.querySelector('#v3dWrap').__cd.skaerm(x, y, z)", [x, y, z])
    async def ryk(n, *veje, trin=8, hvil=0, foerst=0):   # veje: [(x0, y0, x1, y1), …] = en finger pr. vej
        pt = lambda k: [{"x": a + (c - a) * k, "y": b_ + (d - b_) * k, "id": i} for i, (a, b_, c, d) in enumerate(veje)]
        start = asyncio.ensure_future(cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pt(0)})); await asyncio.sleep(0.01)
        if foerst: await start; await page.wait_for_timeout(foerst)   # ellers ikke: på en langsom maskine blev strøget til et langt hold, mens testen ventede på svar
        for k in range(1, trin + 1): await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pt(k / trin)}); await page.wait_for_timeout(25)
        await page.wait_for_timeout(hvil)
        for i in range(len(veje) - 1, -1, -1): await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": pt(1)[:i]}); await page.wait_for_timeout(15)
        return await ro()
    sted = lambda: ev("import('./core.js').then(m => { const t = m.state.settings.cadModel.items.find(i => i.id === 'sofa1'); return [t.x, t.y]; })")
    r = await ev("(() => { const q = document.querySelector('#view3d canvas').getBoundingClientRect(); return [q.left, q.top, q.width, q.height]; })()"); mx, my = r[0] + r[2] / 2, r[1] + r[3] / 2

    # Én finger drejer om huset uden at flytte det
    a = await kam(); c = await ryk("drej", (mx - 60, my, mx + 60, my), hvil=150); assert c["az"] - a["az"] > 0.3 and abs(c["dist"] - a["dist"]) < 1 and abs(c["tx"] - a["tx"]) < 1, (navn, "drej", a, c)
    # Knib: tættere på, og stedet mellem fingrene bliver mellem fingrene
    await ev("import('./cad-ui.js').then(m => m.v3d().action('top'))"); await page.wait_for_timeout(900); await ro(); p0 = await pos(9000, 1000); a = await kam()
    c = await ryk("knib", (p0[0] - 30, p0[1], p0[0] - 75, p0[1]), (p0[0] + 30, p0[1], p0[0] + 75, p0[1]), hvil=150); p1 = await pos(9000, 1000)
    assert 0.3 < c["dist"] / a["dist"] < 0.55 and math.dist(p0, p1) < 26 and abs(c["az"] - a["az"]) < 0.02, (navn, "knib", a["dist"], c["dist"], p0, p1)
    # Vrid med to fingre drejer
    q = lambda v: (mx - 70 * math.cos(v), my - 70 * math.sin(v), mx + 70 * math.cos(v), my + 70 * math.sin(v)); s0, s1 = q(0), q(0.9); a = await kam()
    c = await ryk("vrid", (s0[0], s0[1], s1[0], s1[1]), (s0[2], s0[3], s1[2], s1[3]), hvil=150); assert 0.4 < a["az"] - c["az"] < 1.1, (navn, "vrid", a["az"], c["az"])
    # To fingre flytter
    a = await kam(); c = await ryk("flyt", (mx - 40, my, mx + 20, my), (mx + 40, my, mx + 100, my), hvil=150); assert math.dist((a["tx"], a["tz"]), (c["tx"], c["tz"])) > 300 and abs(c["dist"] / a["dist"] - 1) < 0.05, (navn, "flyt", a, c)
    # Dobbelttryk: hele huset igen, og så tættere på
    async def dobbelt(x, y):
        await page.wait_for_timeout(2500)   # arkitektlyset regnes i software her og optager maskinen et øjeblik
        # Sendes på én gang: venter man på svar imellem, bliver det på en langsom maskine til to enkelte tryk
        t = lambda ty, l: cdp.send("Input.dispatchTouchEvent", {"type": ty, "touchPoints": l}); pt = [{"x": x, "y": y, "id": 0}]
        await asyncio.gather(t("touchStart", pt), t("touchEnd", []), t("touchStart", pt), t("touchEnd", []))
        await page.wait_for_timeout(800); return await ro()
    hele = await ev("import('./cad-ui.js').then(m => m.v3d().hele())"); c = await dobbelt(mx, my); assert abs(c["dist"] / hele - 1) < 0.02, (navn, "hele huset", c["dist"], hele)
    c = await dobbelt(mx, my); assert c["dist"] < hele * 0.6, (navn, "tættere på", c["dist"])
    await dobbelt(mx, my); await ev("document.querySelector('.v3d-laymenu [data-v=roof][aria-pressed=true]')?.click()"); await ev("import('./cad-ui.js').then(m => m.v3d().action('top'))"); await page.wait_for_timeout(900); await ro()
    # Et strøg, der starter på sofaen, drejer kameraet. Sofaen bliver stående
    await ev("document.querySelector('.cd-bar.k3d [data-a=ok]')?.click()"); await page.wait_for_timeout(300); assert await page.locator('.sm-fri').count() == 0, (navn, 'forslagene forsvinder med valget')   # dobbelttrykket kan have valgt sofaen, og så ligger knapperne over græsset
    g = await pos(4700, -2300); await page.touchscreen.tap(*g); await page.wait_for_timeout(500)   # et tryk på græsset: intet er valgt
    s0 = await sted(); p = await pos(7000, 2500, 400); a = await kam(); c = await ryk("over sofa", (p[0], p[1], p[0] - 90, p[1]), hvil=150); assert await sted() == s0 and abs(c["az"] - a["az"]) > 0.2, (navn, "sofaen blev flyttet", s0, await sted(), a["az"], c["az"])
    # Også når billederne hakker: strøget når først frem, efter at tiden for et hold er gået på uret
    await ev("import('./cad-ui.js').then(m => m.v3d().action('top'))"); await page.wait_for_timeout(900); await ro(); p = await pos(7000, 2500, 400)
    await ev("(() => { const raf = window.requestAnimationFrame; addEventListener('pointerdown', () => { window.requestAnimationFrame = (f) => setTimeout(() => raf(f), 350); setTimeout(() => { window.requestAnimationFrame = raf; }, 2000); }, { once: true, capture: true }); })()")
    await ryk("hak", (p[0], p[1], p[0] - 90, p[1]), foerst=600, hvil=1800); assert await sted() == s0, (navn, "sofaen blev flyttet, da billedet hakkede", s0, await sted())
    # Hold på sofaen, så følger den fingeren
    await ev("import('./cad-ui.js').then(m => m.v3d().action('top'))"); await page.wait_for_timeout(900); await ro(); p = await pos(7000, 2500, 400); a = await kam()
    t = await pos(8000, 2500, 400); c = await ryk("hold", (p[0], p[1], t[0], t[1]), foerst=2500, hvil=150); await page.wait_for_timeout(600); s1 = await sted(); assert s1[0] - s0[0] > 400 and abs(c["az"] - a["az"]) < 0.02, (navn, "sofaen kunne ikke trækkes", s0, s1)
    # Gå ind: tryk på gulvet, og man går derhen
    await ev("document.querySelector('[data-v=walk]').click()"); await page.wait_for_timeout(600); a = await ro(); assert a["walk"]; await ryk("se ned", (mx, my + 60, mx, my - 40), hvil=150); a = await kam(); await page.touchscreen.tap(mx, r[1] + r[3] * 0.62); await page.wait_for_timeout(1400); c = await ro(); assert math.dist((a["wx"], a["wz"]), (c["wx"], c["wz"])) > 200, (navn, "gik ikke", a, c)
    a = c; c = await ryk("se dig om", (mx - 50, my, mx + 50, my), hvil=150); assert c["yaw"] < a["yaw"] - 0.05, (navn, "se dig om")
    assert not fejl, (navn, fejl[:4]); await ctx.close(); print("OK", navn)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for n, w, h in (("telefon", 390, 844), ("ipad", 834, 1194)):
            if len(sys.argv) < 2 or sys.argv[1] == n: await run(b, n, w, h)
        await b.close()
asyncio.run(main())
