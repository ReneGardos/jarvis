"""Møblerne lever med (telefon og computer): træk i en væg, så følger møblerne med. Flyt med ord, bedste plads og karakter ved den valgte ting.

Kør:  python lite/tests/indret_levende_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, math, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
HUS = """async () => { const c = await import('./core.js'), O = await import('./arkitekt-ord.js'), m = O.husFraTekst('Tegn et hus på 160 m² med tre værelser og to bade').m; m.items = []; const S = await import('./indret-smart.js'), q = S.bygHjem(m, 'roligt hjem til to børn og en hund').m; Object.assign(m, q);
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
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await p.screenshot(path=str(SHOTS / f"levende-{navn}-{n}.png"))
    vent = lambda js: p.wait_for_function(js, timeout=60000)
    # Find væggen bag sofaen, vælg den, og træk i grebet på midten
    await p.wait_for_timeout(1200); m0 = await model(); sofa = lambda m: next(t for t in m["items"] if t.get("fam") == "loungesofa")
    i = await p.evaluate("""async () => { const c = await import('./core.js'), S = await import('./indret-smart.js'), m = c.state.settings.cadModel, s = m.items.find(t => t.fam === 'loungesofa'), [bx, by] = S.VED(s, 0, -s.d / 2 - 200); let i = -1, b = 1e9;
      m.walls.forEach((w, k) => { const v = Math.abs(w.x1 - w.x2) < 5, a = Math.abs((v ? w.x1 : w.y1) - (v ? bx : by)), q = v ? s.y : s.x, l = Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), h = Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2); if (q > l && q < h && a < b) { b = a; i = k; } }); return i; }"""); w0 = m0["walls"][i]; lod = abs(w0["x1"] - w0["x2"]) < 5
    skaerm = lambda x, y: p.evaluate("([x, y]) => { const e = document.querySelector('.pe-svg'), P = new DOMPoint(x, -y).matrixTransform(e.getScreenCTM()); return [P.x, P.y]; }", [x, y])
    v = math.radians(sofa(m0).get("rot") or 0); ud = (-math.sin(v), math.cos(v))   # væk fra rummet, bag sofaen
    async def vaelg():
        L = math.hypot(w0["x2"] - w0["x1"], w0["y2"] - w0["y1"])
        for f in (.08, .92, .3, .7, .2, .8):
            q = await skaerm(w0["x1"] + (w0["x2"] - w0["x1"]) * f, w0["y1"] + (w0["y2"] - w0["y1"]) * f); await (p.touchscreen.tap(*q) if touch else p.mouse.click(*q)); await p.wait_for_timeout(450)
            if await p.locator("[data-grip='m']").count() and await p.evaluate("([x, y]) => { const r = document.querySelector('[data-grip=m]').getBoundingClientRect(); return Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y) < 3; }", await skaerm((w0["x1"] + w0["x2"]) / 2, (w0["y1"] + w0["y2"]) / 2)): return
        raise AssertionError((navn, "væggen kunne ikke vælges", L))
    async def traek(a, b, midt=None):
        if touch:
            cdp = await c.new_cdp_session(p); t = lambda ty, q: cdp.send("Input.dispatchTouchEvent", {"type": ty, "touchPoints": [{"x": q[0], "y": q[1], "id": 0}] if q else []}); await t("touchStart", a)
            for k in range(1, 11): await t("touchMove", [a[0] + (b[0] - a[0]) * k / 10, a[1] + (b[1] - a[1]) * k / 10]); await p.wait_for_timeout(60)
            if midt: await midt()
            await t("touchEnd", None)
        else:
            await p.mouse.move(*a); await p.mouse.down(); await p.mouse.move(*b, steps=10); await p.wait_for_timeout(300)
            if midt: await midt()
            await p.mouse.up()
        await p.wait_for_timeout(1200)
    if not touch: await p.mouse.move(480, 500); await p.mouse.wheel(0, 260); await p.wait_for_timeout(600)   # panelet må ikke dække væggen
    await vaelg(); a = await skaerm((w0["x1"] + w0["x2"]) / 2, (w0["y1"] + w0["y2"]) / 2); b = await skaerm((w0["x1"] + w0["x2"]) / 2 + ud[0] * 700, (w0["y1"] + w0["y2"]) / 2 + ud[1] * 700)
    midte = lambda: p.evaluate("(id) => { const r = document.querySelector(`[data-item=\"${id}\"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }", sofa(m0)["id"]); s0 = await midte()
    async def undervejs(): s1 = await midte(); assert math.hypot(s1[0] - s0[0], s1[1] - s0[1]) > 3, (navn, "sofaen glider med, mens man trækker", s0, s1); await shot("traek")
    await traek(a, b, undervejs); m1 = await model(); flyttet = math.hypot(sofa(m1)["x"] - sofa(m0)["x"], sofa(m1)["y"] - sofa(m0)["y"]); w1 = m1["walls"][i]; dv = abs((w1["x1"] - w0["x1"]) if lod else (w1["y1"] - w0["y1"])); assert dv > 300 and abs(flyttet - dv) < 25, (navn, "sofaen bliver ved væggen", flyttet, dv); await shot("efter")
    await p.evaluate("document.querySelector('[data-act=undo]').click()"); await p.wait_for_timeout(600); m2 = await model(); assert m2["walls"] == m0["walls"] and sofa(m2)["x"] == sofa(m0)["x"] and sofa(m2)["y"] == sofa(m0)["y"], (navn, "ét tryk på Fortryd")
    # Flyt med ord
    await p.evaluate("(t) => { document.querySelector('#cadPrompt').value = t; document.querySelector('#cadAsk').requestSubmit(); }", "flyt sofaen op ad nordvæggen"); await p.wait_for_timeout(1500); m3 = await model(); assert (sofa(m3).get("rot") or 0) == 0, (navn, sofa(m3), await p.evaluate("document.querySelector('#cadMsg')?.textContent"))
    # Vælg lænestolen: rummets karakter og bedste plads
    s = next(t for t in m3["items"] if t.get("fam") == "laenestol"); q = await skaerm(s["x"], s["y"]); await (p.touchscreen.tap(*q) if touch else p.mouse.click(*q)); await p.wait_for_selector(".pe-panel .sm-r [data-sk]", timeout=20000); assert "Stue" in await p.locator(".pe-panel .sm-r [data-sk]").inner_text(); await shot("valgt")
    await p.wait_for_timeout(700); lav = await p.evaluate("[...document.querySelectorAll('.pe-panel .sm-r button')].filter(e => Math.round(e.getBoundingClientRect().height) < 44).length"); assert not lav; await tryk(".pe-panel .sm-r [data-sp]"); await p.wait_for_timeout(1500); assert await p.evaluate("import('./core.js').then(async c => (await import('./indret-smart.js')).rumTjek(c.state.settings.cadModel, 'Stue').score)") >= await p.evaluate("(m) => import('./indret-smart.js').then(S => S.rumTjek(m, 'Stue').score)", m3), navn; await shot("bedst")
    # Kan slås fra
    await tryk(".ws-modes [data-mode='build']"); await p.wait_for_timeout(600); await tryk("[data-pane='indret']"); await p.wait_for_selector("[data-foelg]", timeout=30000); assert await p.locator("[data-foelg]").is_checked(); await p.locator("[data-foelg]").scroll_into_view_if_needed(); await shot("valg"); await tryk(".in-foelg"); assert await p.evaluate("import('./core.js').then(m => m.state.settings.cadFoelg)") is False
    assert await p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "vandret scroll"; assert not fejl, fejl; print("OK", navn, flush=True); await c.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for navn, w, h, t in [("telefon", 390, 844, True), ("computer", 1366, 900, False)]: await run(b, navn, w, h, t)
        await b.close()

asyncio.run(main())
