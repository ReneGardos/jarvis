"""Vælg område i planen (ramme, lasso, streg, rum, filter), vælg funktion bagefter, og saml vægge – med finger og mus.

Kør:  python lite/tests/plan_valg_ui.py [mappe-til-skærmbilleder] [kun telefon|ipad|computer]
"""
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
HUS = """async () => { const c = await import('./core.js'); const v = (x1, y1, x2, y2, type = 'ext', openings = []) => ({ x1, y1, x2, y2, type, thickness: type === 'int' ? 100 : 300, openings });
  c.state.settings.cadModel = { wallHeight: 2600, walls: [v(0, 0, 10000, 0, 'ext', [{ type: 'window', pos: 7000, width: 1200, height: 1200, sill: 900 }]), v(10000, 0, 10000, 6000), v(10000, 6000, 0, 6000), v(0, 6000, 0, 0), v(4000, 350, 4000, 6000, 'int', [{ type: 'door', pos: 2650, width: 900, height: 2100, sill: 0 }]), v(6000, 2000, 6000, 3500, 'int')],
    items: [{ id: 'bord', type: 'bord', x: 8000, y: 4200, w: 1600, d: 900, rot: 0 }, { id: 'seng', type: 'seng', x: 1500, y: 4000, w: 1600, d: 2000, rot: 0 }], labels: [{ x: 8000, y: 1500, text: 'Stue' }, { x: 2000, y: 1500, text: 'Værelse' }], detalje: [] };
  c.state.settings.cadPane = 'plan'; c.state.settings.cadNaeste = false; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""
M = "import('./core.js').then(m => m.state.settings.cadModel)"
PKT = "([x, y]) => { const s = document.querySelector('.pe-svg'), p = s.createSVGPoint(); p.x = x; p.y = -y; const q = p.matrixTransform(s.getScreenCTM()); return [q.x, q.y]; }"


async def run(b, navn, w, h, touch):
    c = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await c.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_cad_pip','0');localStorage.setItem('jarvis_cad_split','0');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    p = await c.new_page(); p.set_default_timeout(45000); fejl = []; p.on("pageerror", lambda e: fejl.append(str(e)[:300])); cdp = await c.new_cdp_session(p)
    await p.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await p.route(BASE + "**", serve)
    await p.goto(BASE + "index.html"); await p.wait_for_function("document.querySelector('#view')?.children.length > 0"); await p.evaluate(HUS); await p.wait_for_selector(".pe-toolbar"); await p.wait_for_timeout(1000)
    n = [0]; model = lambda: p.evaluate(M); tryk = lambda s: p.locator(s).first.tap() if touch else p.locator(s).first.click()
    async def shot(t):
        n[0] += 1
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await p.wait_for_timeout(250); await p.screenshot(path=str(SHOTS / f"{navn}-{n[0]:02d}-{t}.png"))
    async def ro():   # planen glider på plads, når værktøjet skiftes – et punkt skal først findes, når den står stille
        a = None
        for _ in range(40):
            b_ = await p.evaluate("document.querySelector('.pe-svg').getAttribute('viewBox')"); await p.wait_for_timeout(90)
            if a == b_: return
            a = b_
    async def paa(x, y): await ro(); q = await p.evaluate(PKT, [x, y]); await (p.touchscreen.tap(*q) if touch else p.mouse.click(*q)); await p.wait_for_timeout(420)
    async def traek(*P, foto=None, hold=0):
        await ro(); Q = [await p.evaluate(PKT, list(x)) for x in P]; T = lambda t, q=None: cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": q[0], "y": q[1]}] if q else []})
        if touch: await T("touchStart", Q[0])
        else: await p.mouse.move(*Q[0]); await p.mouse.down()
        if hold: await p.wait_for_timeout(hold)
        for a, z in zip(Q, Q[1:]):
            for k in range(1, 7): q = [a[0] + (z[0] - a[0]) * k / 6, a[1] + (z[1] - a[1]) * k / 6]; await (T("touchMove", q) if touch else p.mouse.move(*q)); await p.wait_for_timeout(20)
        if foto: await shot(foto)
        await (T("touchEnd") if touch else p.mouse.up()); await p.wait_for_timeout(350)
    vaerk = lambda g, t: p.evaluate("([g, t]) => { const b = document.querySelector(`.pe-toolbar [data-tool='${t}']`); b.click(); }", [g, t])
    async def vent(ok):   # wait_for_function venter ikke på et løfte fra import(), så her spørges der igen og igen
        for _ in range(60):
            if ok(await model()): return
            await p.wait_for_timeout(250)
        raise AssertionError((navn, "ændringen kom ikke", (await model())["walls"], await p.evaluate("[...document.querySelectorAll('.toast')].map(e => e.textContent)")))
    titel = lambda: p.inner_text(".pe-flere .row b"); fri = lambda: p.evaluate("""() => { const a = document.querySelector('.pe-vb').getBoundingClientRect(); const ov = ['.pe-toolbar', '.pe-float', '.pe-show', '.cd-btn:not(.k3d)', '.pe-props'].filter(s => { const e = [...document.querySelectorAll(s)].find(x => x.getBoundingClientRect().width); if (!e) return false; const b = e.getBoundingClientRect(); return a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1; });
      return { ov, ud: a.left < 0 || a.right > innerWidth, smaa: [...document.querySelectorAll('.pe-vb button, .pe-fn button, .pe-fk button')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 39 || r.width < 40); }).map(e => e.textContent) }; }""")
    # 1) Et tomt sted: hold fingeren nede og træk (mus: bare træk). Mod venstre = alt den rører
    await traek((9300, 5200), (5200, 1000), foto="ramme", hold=700 if touch else 0); assert "1 væg" in await titel() or "2 valgt" in await titel(), await titel(); f = await fri(); assert not f["ov"] and not f["ud"] and not f["smaa"], (navn, f); await shot("valgt")
    # 2) Funktionen bagefter: flyt 500 mm til højre, set på planen før man siger ja, og fortryd
    await tryk(".pe-fn [data-op=flyt]"); await p.fill(".pe-fk [data-n=afst]", "500"); await tryk(".pe-fk [data-dir=h]"); await p.wait_for_timeout(200); foer = await model(); assert foer["items"][0]["x"] == 8000, "intet gemmes, før man siger ja"; await shot("flyt"); f = await fri(); assert not f["smaa"], (navn, f); await tryk(".pe-fk [data-fk=ja]"); await p.wait_for_timeout(300); m = await model(); assert m["items"][0]["x"] == 8500 and m["walls"][5]["x1"] == 6500, (navn, m["items"][0])
    # 3) Filter: kun møbler, lasso rundt om sengen
    await tryk(".pe-panel [data-m=faerdig]" if await p.locator(".pe-panel [data-m=faerdig]").is_visible() else ".pe-toolbar .pe-gb"); await vaerk("Vælg", "multi"); await tryk(".pe-vb [data-filter]"); await tryk(".pe-vb [data-hvad=moebler]"); await tryk(".pe-vb [data-maade=lasso]"); await shot("filter"); await traek((300, 2700), (3700, 2700), (3700, 5500), (300, 5500), (300, 2900), foto="lasso"); assert await titel() == "1 møbel", (navn, await titel())
    await tryk(".pe-fn [data-op=drej]"); await tryk(".pe-fk [data-grad='90']"); await shot("drej"); await tryk(".pe-fk [data-fk=ja]"); await p.wait_for_timeout(300); assert (await model())["items"][1]["rot"] == 90
    # 4) Rum: væggene og det, der står i rummet
    await vaerk("Vælg", "multi"); await tryk(".pe-vb [data-filter]"); await tryk(".pe-vb [data-hvad='']"); await tryk(".pe-vb [data-filter]"); await tryk(".pe-vb [data-maade=rum]"); await paa(8000, 1200); assert "valgt" in await titel() or "vægge" in await titel(), await titel(); await shot("rum")
    # 5) Stræk: huset bliver 1 m længere, og vinduet bliver stående
    await vaerk("Vælg", "multi"); await tryk(".pe-vb [data-maade=ramme]"); await traek((9400, 6400), (10500, -400)); await tryk(".pe-fn [data-op=straek]"); await p.fill(".pe-fk [data-n=afst]", "1000"); await tryk(".pe-fk [data-dir=h]"); await p.wait_for_timeout(200); await shot("straek"); await tryk(".pe-fk [data-fk=ja]"); await p.wait_for_timeout(300); m = await model(); assert m["walls"][1]["x1"] == 11000 and m["walls"][0]["x2"] == 11000 and m["walls"][0]["openings"][0]["pos"] == 7000, (navn, m["walls"][:2])
    # 6) Saml: den løse væg går ud til ydervæggen. Trim fjerner et stykke, Del deler
    await vaerk("Ret", "saml"); await shot("samlinger"); assert await p.locator(".pe-aaben").count() == 1, (navn, await p.locator(".pe-aaben").count(), (await model())["walls"]); await paa(6500, 2700); await paa(5500, 0); await vent(lambda m: m["walls"][5]["y1"] == 0); m = await model(); assert m["walls"][5]["y1"] == 0, (navn, m["walls"][5])
    await vaerk("Ret", "rens"); await p.wait_for_selector(".pe-fk [data-r=alle]"); await shot("ret-alle"); await tryk(".pe-fk [data-r=alle]"); await p.wait_for_timeout(300); m = await model(); assert m["walls"][4]["y1"] == 0 and m["walls"][4]["openings"][0]["pos"] == 3000 and "som de skal" in await p.inner_text(".pe-fk"), (navn, m["walls"][4])
    await vaerk("Ret", "del"); antal = len(m["walls"]); await paa(2000, 6000); await vent(lambda m: len(m["walls"]) == antal + 1)
    await vaerk("Ret", "fillet"); await tryk("[data-hj=rund]"); await p.fill(".pe-hj input", "1500"); await paa(11000, 3000); await shot("hjoerne"); await paa(8800, 6000); await vent(lambda m: sum(1 for x in m["walls"] if x.get("bue")) >= 5); m = await model(); assert sum(1 for x in m["walls"] if x.get("bue")) >= 5, (navn, "rundt hjørne"); assert m["items"][1]["x"] == 1500 and m["items"][0]["x"] == 8500, (navn, "møblerne skal blive stående", m["items"])
    await vaerk("Vælg", "select"); await shot("slut")
    if not touch:   # kommandoer og taster som i AutoCAD
        await vaerk("Vælg", "multi"); await paa(8500, 4200); await p.keyboard.type("co"); await p.keyboard.press("Enter"); await p.keyboard.type("@0,-1500"); await p.keyboard.press("Enter"); await p.wait_for_timeout(300); assert len((await model())["items"]) == 3; await p.keyboard.press("Escape")
    assert not fejl, (navn, fejl); print("ok", navn, flush=True); await c.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for x in [("telefon", 390, 844, True), ("ipad", 820, 1180, True), ("computer", 1440, 900, False)]:
            if len(ARG) < 2 or ARG[1] == x[0]: await run(b, *x)
        await b.close()

if __name__ == "__main__": asyncio.run(main())
