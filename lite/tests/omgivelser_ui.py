"""Tegning → 3D → Sted på telefon, iPad og computer: vælg omgivelser, kun grunden og udtryk, og sæt ting ind med fingeren.

- Valgene gemmes i tegningen, kan fortrydes, og panelet er inden for skærmen med trykflader på mindst 40 px.
- Ting: vælg i panelet → tryk på jorden → tryk på tingen → træk den → drej, slet, fortryd. Huset bygges ikke om imens.
- Luftfoto: uden adresse tilbydes adressen; med adresse lægges fotoet på jorden og skæres efter skellet.

Kør:  python lite/tests/omgivelser_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, pathlib, sys
from playwright.async_api import async_playwright
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from tegning_ui import BASE, serve

SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
SIZES = {"telefon": (390, 844, True), "lille-telefon": (360, 640, True), "ipad": (820, 1180, True), "computer": (1440, 900, False)}


async def run(browser, name, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(120000); errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    page.on("console", lambda m: errors.append(m.text[:200]) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    page.set_default_timeout(120000)   # 3D tegnet i software på en travl maskine: det første billede kan tage over 30 sekunder
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("import('./app.js').then(async m => { m.go('chat'); await new Promise(r => setTimeout(r, 300)); m.go('tegning'); })")
    await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(900)
    press = lambda sel: page.locator(sel).first.tap() if touch else page.locator(sel).first.click()
    tryk = lambda p: page.touchscreen.tap(*p) if touch else page.mouse.click(*p)
    omg = lambda js: page.evaluate("async () => { const m = (await import('./core.js')).state.settings.cadModel, o = (await import('./omgivelser.js')).omgOf(m); return " + js + "; }")
    paa = lambda x, y: page.evaluate("([x, y]) => document.querySelector('#v3dWrap').__cd.skaerm(x, y, -150)", [x, y])
    await press(".ws-modes [data-mode='3d']"); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_timeout(700)
    aabn = lambda: page.evaluate("document.querySelector('.v3d-lay.omg').open || document.querySelector('.v3d-lay.omg > summary').click()")

    # Panelet: inden for skærmen og med store nok trykflader
    await press(".v3d-lay.omg > summary"); await page.wait_for_timeout(200); await press("[data-omg-v='frit']"); await page.wait_for_timeout(900)
    r = await page.evaluate("(() => { const r = document.querySelector('#omgMenu').getBoundingClientRect(); return { ok: r.left >= -1 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight, smaa: [...document.querySelectorAll('#omgMenu button')].filter(b => b.getBoundingClientRect().height < 40).length, bred: document.querySelector('#omgMenu').scrollWidth <= document.querySelector('#omgMenu').clientWidth + 1 }; })()")
    assert r["ok"] and not r["smaa"] and r["bred"], (name, "panel", r)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-panel.png"))

    # Sæt et træ ind ved at trykke på jorden syd for huset
    await page.locator("[data-omg-ting='trae']").scroll_into_view_if_needed(); await press("[data-omg-ting='trae']"); await page.wait_for_timeout(200)
    assert await page.locator(".omg-bar").is_visible() and not await page.evaluate("document.querySelector('.v3d-lay.omg').open"), (name, "bjælke")
    hb = await omg("(await import('./site-elements.js')).houseBox(m)"); X, Y = hb["x1"] + 2500, hb["y0"] - 2500
    await tryk(await paa(X, Y)); await page.wait_for_timeout(500)
    t = await omg("o.ting"); assert len(t) == 1 and abs(t[0]["x"] - X) < 400 and abs(t[0]["y"] - Y) < 400, (name, "sat ind", t, X, Y)
    c0 = await page.evaluate("(window.__cv = document.querySelector('#view3d canvas'), 1)")
    await press(".omg-bar [data-a='faerdig']"); await page.wait_for_timeout(100)

    # Vælg det og træk det
    await tryk(await paa(X, Y)); await page.wait_for_timeout(300)
    assert await page.locator(".omg-bar [data-a='slet']").is_visible(), (name, "træet blev ikke valgt")
    a, b = await paa(X, Y), await paa(X - 2500, Y - 1500)
    if touch:   # rigtige fingertryk gennem CDP
        cdp = await ctx.new_cdp_session(page); pt = lambda k: [{"x": a[0] + (b[0] - a[0]) * k, "y": a[1] + (b[1] - a[1]) * k}]
        await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pt(0)})
        for k in range(1, 7): await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pt(k / 6)}); await page.wait_for_timeout(20)
        await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    else:
        await page.mouse.move(*a); await page.mouse.down()
        for k in range(1, 7): await page.mouse.move(a[0] + (b[0] - a[0]) * k / 6, a[1] + (b[1] - a[1]) * k / 6)
        await page.mouse.up()
    await page.wait_for_timeout(500); t = await omg("o.ting")
    assert abs(t[0]["x"] - (X - 2500)) < 600 and abs(t[0]["y"] - (Y - 1500)) < 600, (name, "trukket", t, X - 2500, Y - 1500)
    r0 = t[0]["r"]; await press(".omg-bar [data-a='drej']"); await page.wait_for_timeout(200); assert (await omg("o.ting[0].r")) == (r0 + 15) % 360, (name, "drej")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-ting.png"))
    await press(".omg-bar [data-a='slet']"); await page.wait_for_timeout(300); assert await omg("o.ting.length") == 0, (name, "slet")
    await press(".cd-undo"); await page.wait_for_timeout(400); assert await omg("o.ting.length") == 1, (name, "fortryd")

    # Færdigt sted, kun grunden og de tre udtryk
    await aabn(); await press("[data-omg-sted='have']"); await page.wait_for_timeout(1500); assert await omg("o.ting.length") > 5, (name, "sted")
    await page.locator("[data-omg-grund]").scroll_into_view_if_needed(); await press("[data-omg-grund]"); await page.wait_for_timeout(1200); assert await omg("o.grund"), (name, "kun grunden")
    for s in ("model", "streg", "virkelig"):
        await page.locator(f"[data-omg-stil='{s}']").scroll_into_view_if_needed(); await press(f"[data-omg-stil='{s}']"); await page.wait_for_timeout(1200)
        assert await omg("o.stil") == s and await page.locator(f"[data-omg-stil='{s}'][aria-pressed='true']").count() == 1, (name, s)
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-{s}.png"))

    # Luftfoto: først uden adresse, så med
    await page.locator("[data-omg-v='luft']").scroll_into_view_if_needed(); await press("[data-omg-v='luft']"); await page.wait_for_timeout(900)
    assert await page.locator("[data-omg-adr]").count() == 1, (name, "adresse tilbydes")
    await page.evaluate("""async () => { const L = await import('./tests/luftbillede.js'), F = await import('./luft-foto.js'), s = (await import('./core.js')).state, b = L.luftbillede({ ...L.EKSEMPEL, S: 768 }), c = document.createElement('canvas'); c.width = c.height = 768; const g = c.getContext('2d'), i = g.createImageData(768, 768); i.data.set(b.data); g.putImageData(i, 0, 0);
      const data = c.toDataURL('image/jpeg', 0.9), X = 500000, Y = 6200000; for (const r of [120, 30]) await F.gemFoto({ x: X, y: Y, r }, { data, bbox: [X - r, Y - r, X + r, Y + r], size: 768 }); s.settings.cadModel.site = { frame: { cx: X, cy: Y, theta: 0.2, sx: -5000, sy: -4000 }, foto: { x: X, y: Y, r: 30 }, grundPts: [[-9000, -9000], [20000, -9000], [21000, 18000], [-9000, 17000]] }; 
      const N = await import('./nabohuse.js'), hus = (id, cx, cy, w, d, tags) => ({ type: 'way', id, tags, geometry: [[-w, -d], [w, -d], [w, d], [-w, d], [-w, -d]].map(([a, b]) => { const [lat, lon] = N.latLon32(cx + a / 2, cy + b / 2); return { lat, lon }; }) });
      await N.hentNaboer(X, Y, 125, async () => ({ ok: true, json: async () => ({ elements: [hus(1, X + 45, Y, 12, 8, { building: 'house' }), hus(2, X - 45, Y + 5, 14, 9, { building: 'yes', 'building:levels': '2' }), hus(3, X, Y, 10, 8, { building: 'yes' })] }) })); }""")
    await press("[data-omg-v='have']"); await page.wait_for_timeout(700); await press("[data-omg-v='luft']"); await page.wait_for_timeout(2500)
    for _ in range(40):   # en langsom testmaskine er længe om at tegne: vent, til fotoet er hentet
        status = await page.evaluate("document.querySelector('[data-omg-status]')?.textContent ?? 'intet panel'")
        if not status.startswith("Henter"): break
        await page.wait_for_timeout(500)
    assert await page.locator("[data-omg-traer]").count() == 1 and not status, (name, "luftfoto", status)
    # Kun grunden viser ingen naboer; hele området gør
    assert await page.locator("[data-omg-naboer]").count() == 0, (name, "naboer ved kun grunden")
    await page.locator("[data-omg-grund]").scroll_into_view_if_needed(); await press("[data-omg-grund]"); await page.wait_for_timeout(1500)
    # Nabohusene står der (to: den tredje er huset selv), kilden vises, og de kan slås fra
    naboer = "import('./cad-ui.js').then(m => { let n = 0; m.v3d().scene.traverse(o => n = o.userData.naboer || n); return n; })"
    for _ in range(30):
        if await page.evaluate(naboer): break
        await page.wait_for_timeout(500)
    assert await page.evaluate(naboer) == 2 and await page.locator("#v3dKilde").is_visible(), (name, "nabohuse", await page.evaluate(naboer))
    await page.locator("[data-omg-naboer]").scroll_into_view_if_needed(); await press("[data-omg-naboer]"); await page.wait_for_timeout(1500)
    assert not await page.evaluate(naboer) and not await page.locator("#v3dKilde").is_visible(), (name, "nabohuse slået fra")
    await press("[data-omg-naboer]"); await page.wait_for_timeout(1500)
    if SHOTS: await page.evaluate("document.querySelector('.v3d-lay.omg').open = false"); await page.wait_for_timeout(300); await page.screenshot(path=str(SHOTS / f"{name}-luft.png"))
    assert await page.evaluate("window.__cv === document.querySelector('#view3d canvas')") and c0, (name, "ny WebGL-flade")
    assert not errors, (name, errors); print("OK", name, flush=True); await ctx.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for n, (w, h, t) in SIZES.items(): await run(b, n, w, h, t)
        await b.close()

if __name__ == "__main__": asyncio.run(main())
