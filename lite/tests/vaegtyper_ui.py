"""Vægtyper i Tegning (telefon, iPad og computer): vælg fra biblioteket, beskriv med ord, ret lag, tegn med en type, skriv til Jarvis, lad Jarvis vælge, og se arket.

Kør:  python lite/tests/vaegtyper_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
SIZES = {"telefon": (390, 844, True), "ipad": (834, 1194, True), "computer": (1440, 900, False)}
HUS = """async () => { const O = await import('./arkitekt-ord.js'), c = await import('./core.js'), h = O.husFraTekst('Tegn et hus på 140 m² med tre værelser og et bad'); c.state.settings.cadModel = h.m; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""
M = "import('./core.js').then(m => m.state.settings.cadModel)"


async def run(browser, navn, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate(HUS); await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(1000)
    press = lambda s: page.locator(s).first.tap() if touch else page.locator(s).first.click()
    model = lambda: page.evaluate(M)
    async def shot(n):
        await page.wait_for_timeout(350)
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{navn}-{n}.png"))
    async def fit(n):   # vinduet må ikke gå ud over skærmen, og knapperne skal kunne rammes
        r = await page.evaluate("""() => { const b = document.querySelector('.vt-boks').getBoundingClientRect(), k = document.querySelector('.vt-krop'); return { ud: b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1, rul: k.scrollWidth - k.clientWidth, smaa: [...document.querySelectorAll('.vt-boks button, .vt-boks input, .vt-boks select')].filter(e => { const r = e.getBoundingClientRect(); return r.height && r.height < 40; }).length }; }""")
        assert not r["ud"] and r["rul"] <= 1 and not r["smaa"], (navn, n, r)

    # 1. Tryk på en ydervæg på planen → Vægtype → vælg → brug
    await page.wait_for_function("() => { const c = document.querySelector('.pe-svg')?.getScreenCTM(); if (!c) return false; const n = [c.a, c.e, c.f].map((v) => v.toFixed(2)).join(), t = performance.now(); if (window.__ro?.n !== n) window.__ro = { n, t }; return t - window.__ro.t > 700; }")   # vent, til planen står stille
    p = await page.evaluate("""async () => { const m = await """ + M + """, s = document.querySelector('.pe-svg'); for (let i = 0; i < m.walls.length; i++) { const w = m.walls[i]; if (w.type === 'int' || (w.openings || []).length > 3) continue; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); for (let f = .1; f < .9; f += .05) { if ((w.openings || []).some(o => Math.abs(o.pos - L * f) < o.width / 2 + 300)) continue; const q = s.createSVGPoint(); q.x = w.x1 + (w.x2 - w.x1) * f; q.y = -(w.y1 + (w.y2 - w.y1) * f); if (m.walls.some(v => v.type === 'int' && [[v.x1, v.y1], [v.x2, v.y2]].some(([x, y]) => Math.hypot(x - q.x, y + q.y) < 900))) continue; const z = q.matrixTransform(s.getScreenCTM()), e = document.elementFromPoint(z.x, z.y); if (e?.classList.contains('pe-touch')) return { i, x: z.x, y: z.y }; } } }""")
    await (page.touchscreen.tap(p["x"], p["y"]) if touch else page.mouse.click(p["x"], p["y"])); await page.wait_for_selector("[data-p=vt]:visible"); await page.wait_for_timeout(500); await shot("1-valgt")   # planen glider på plads, og panelet tegnes om undervejs
    await press("[data-p=vt]:visible"); await page.wait_for_selector(".vt-boks"); await fit("liste"); assert await page.locator(".vt-li [data-id]").count() >= 25; await shot("2-liste")
    await press("[data-id=skelet245]"); await page.wait_for_selector(".vt-lag"); await fit("detalje"); assert "0,16" in await page.locator(".vt-tal").inner_text(); await shot("3-lag")
    await press("[data-brug=valgte]"); await page.wait_for_selector(".vt-ov", state="detached"); m = await model(); assert m["walls"][p["i"]]["vt"] == "skelet245" and m["walls"][p["i"]]["thickness"] == 372, m["walls"][p["i"]]
    assert sum(1 for x in m["walls"] if x.get("vt")) == 1; await shot("4-sat")

    # 2. Beskriv med ord, ret et lag, og brug på alle ydervægge
    await press("[data-p=vt]:visible"); await page.fill(".vt-ord input", "108 tegl, 50 marmelade, 100 letbeton"); await press(".vt-ord button"); await page.wait_for_function("document.querySelector('.vt-fejl').textContent.includes('marmelade')")
    await page.fill(".vt-ord input", "108 tegl, 220 isolering, 100 letbeton"); await press(".vt-ord button"); await page.wait_for_selector(".vt-lag"); assert await page.locator(".vt-r").count() == 3
    d = page.locator(".vt-r").nth(1).locator("input"); await d.fill("260"); await d.press("Tab"); await page.wait_for_function("document.querySelector('.vt-tal').textContent.includes('468 mm')"); await shot("5-egen")
    await press("[data-gem]"); await press("[data-brug=alle]"); await page.wait_for_selector(".vt-ov", state="detached"); m = await model(); E = [x for x in m["walls"] if x["type"] != "int"]; assert all(x["thickness"] == 468 for x in E) and len(m["vtyper"]) == 1, [x["thickness"] for x in E]
    assert await page.evaluate("import('./core.js').then(m => m.state.settings.cadVtyper.length)") == 1

    # 3. Tegn en indervæg med en valgt type
    await press("[data-close]") if await page.locator("[data-close]").count() else None
    await press(".pe-gb[data-g='1']"); await press("[data-tool=int].pe-tb"); await page.wait_for_selector(".vt-tegn [data-tv]"); await shot("6-tegn"); await press(".vt-tegn [data-tv]"); await press("[data-id=lyd]"); await fit("tegn"); await press("[data-brug=tegn]"); await page.wait_for_selector(".vt-ov", state="detached")
    n0 = len(m["walls"]); b = await page.locator(".pe-svg").bounding_box()
    for fx in (0.44, 0.56):
        x, y = b["x"] + b["width"] * fx, b["y"] + b["height"] * 0.42; await (page.touchscreen.tap(x, y) if touch else page.mouse.click(x, y)); await page.wait_for_timeout(250)
    m = await model(); assert len(m["walls"]) == n0 + 1 and m["walls"][-1]["vt"] == "lyd" and m["walls"][-1]["thickness"] == 212, m["walls"][-1]
    await press("[data-done]"); await press("[data-act=undo]"); await page.wait_for_timeout(300); assert len((await model())["walls"]) == n0

    # 4. Skriv det til Jarvis (uden AI – nettet er lukket)
    svar = await page.evaluate("""async () => { document.querySelector('#cadPrompt').value = 'skift alle ydervægge til træskelet med 295 mm isolering'; const b = document.querySelector('#cadAsk'); b.requestSubmit(); await new Promise(r => setTimeout(r, 1500)); return document.querySelector('#cadMsg').textContent; }""")
    m = await model(); assert "✓" in svar and all("skelet" in x["vt"] for x in m["walls"] if x["type"] != "int"), (svar, [x.get("vt") for x in m["walls"]])

    # 5. Siden Vægtyper: Jarvis vælger, og arket passer
    await page.evaluate("document.querySelector(\".ws-sub [data-pane='vtyper']\").click()"); await page.wait_for_selector(".vt-ark svg"); await shot("7-side"); await press("[data-auto]"); await page.wait_for_timeout(700)
    m = await model(); assert any(str(x.get("vt", "")).startswith("vaadrum") for x in m["walls"]), [x.get("vt") for x in m["walls"]]; assert await page.locator("[data-auto]").count() == 0
    t = await page.locator(".vt-ark").inner_html(); assert "Vådrumsvæg" in t and "NaN" not in t and "undefined" not in t; assert await page.evaluate("(() => { const p = document.querySelector(\".cad-pane[data-p='vtyper']\"); return p.scrollWidth - p.clientWidth; })()") <= 1; await shot("8-auto")
    await page.evaluate("document.querySelector('.vt-ark').scrollIntoView()"); await shot("9-ark")

    # 6. 3D og plan med de nye vægge
    await page.evaluate("document.querySelector(\".ws-modes [data-mode='3d']\").click()"); await page.wait_for_selector("#view3d canvas", timeout=30000); await page.wait_for_timeout(1500); await shot("10-3d")
    await page.evaluate("document.querySelector(\".ws-modes [data-mode='plan']\").click()"); await page.wait_for_timeout(600); await shot("11-plan")
    # 7. Byggetegninger: skriv det, se alle sider, hent PDF og DXF
    await page.evaluate("""async () => { document.querySelector('#cadPrompt').value = 'vis huset i 2D fra alle sider'; document.querySelector('#cadAsk').requestSubmit(); }"""); await page.wait_for_selector(".as-g figure"); assert await page.locator(".as-g:not(.as-d):not(.as-f) figure").count() == 8; await shot("12-sider")
    assert await page.evaluate("(() => { const p = document.querySelector(\".cad-pane[data-p='sider']\"); return p.scrollWidth - p.clientWidth; })()") <= 1; t = await page.locator(".as-g").first.inner_html(); assert "NaN" not in t and "Murkrone" in t; assert await page.locator(".as-t li").count() > 6
    for sel, ende in (("[data-alle]", ".pdf"), ("[data-dxf]", ".dxf"), ("[data-pdf='1']", ".pdf")):
        async with page.expect_download(timeout=60000) as dl: await press(".cad-pane[data-p=sider] " + sel)
        f = await dl.value; assert f.suggested_filename.endswith(ende) and pathlib.Path(await f.path()).stat().st_size > 5000, f.suggested_filename
        await page.wait_for_timeout(300)
    await press("[data-vis='1']"); await page.wait_for_timeout(500); await shot("13-stor")
    # 8. Samlinger i 1:5 og kontrol mod BR18: smalle døre findes og rettes med ét tryk
    await page.keyboard.press("Escape"); await page.evaluate("document.querySelector('.cad-viewer, .viewer-ov, .ov')?.querySelector('button[aria-label*=\"Luk\"]')?.click()"); await page.wait_for_timeout(300)
    assert await page.locator(".as-f figure").count() == 5; assert "NaN" not in await page.locator(".as-f").inner_html()
    assert await page.locator(".as-d figure").count() >= 9; assert "NaN" not in await page.locator(".as-d").inner_html()
    await page.evaluate("""async () => { const c = await import('./core.js'), a = await import('./app.js'); for (const w of c.state.settings.cadModel.walls) for (const o of w.openings || []) if (o.type === 'door' && w.type === 'int' && !o.open) o.width = 750; a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""); await page.wait_for_selector(".pe-toolbar, .as-g", state="attached"); await page.wait_for_timeout(800)
    await page.evaluate("document.querySelector(\".ws-sub [data-pane='sider']\").click()"); await page.wait_for_selector("[data-ret]"); foer = await page.locator("#asBr18 > ul li").count(); await press("[data-ret]"); await page.wait_for_timeout(1500); assert await page.locator("#asBr18 > ul li").count() < foer
    assert not [o for x in (await model())["walls"] for o in x.get("openings", []) if o["type"] == "door" and o["width"] == 750 and o.get("room") != "Bryggers"]
    await page.locator("#asBr18").scroll_into_view_if_needed(); await page.wait_for_timeout(300); await shot("14-br18"); await page.locator(".as-d").scroll_into_view_if_needed(); await page.wait_for_timeout(300); await shot("15-detaljer")
    assert await page.evaluate("(() => { const p = document.querySelector(\".cad-pane[data-p='sider']\"); return p.scrollWidth - p.clientWidth; })()") <= 1
    assert not errors, (navn, errors); await ctx.close(); print("ok", navn)


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for n, (w, h, t) in SIZES.items(): await run(b, n, w, h, t)
        await b.close()

if __name__ == "__main__": asyncio.run(main())
