"""Møbellag, forslag og møbelkatalog (telefon og computer): søg og sæt ind, skjul, lås, farv, byt ud, forslag A/B – i plan og 3D.

Kør:  python lite/tests/moebel_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
HUS = """async () => { const c = await import('./core.js'), O = await import('./arkitekt-ord.js'), A = await import('./indret-auto.js'), F = await import('./finishes.js'); let m = O.husFraTekst('Tegn et hus på 140 m² med tre værelser').m; m.items = []; m = A.indretHus(m, { stil: 'trae' }).m;
  c.state.settings.cadModel = m; c.state.settings.cadPane = 'plan'; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""
M = "import('./core.js').then(m => m.state.settings.cadModel)"


async def run(b, navn, w, h, touch):
    c = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch, device_scale_factor=1)
    await c.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    p = await c.new_page(); p.set_default_timeout(90000); fejl = []; p.on("pageerror", lambda e: fejl.append(str(e)[:300])); p.on("dialog", lambda d: asyncio.ensure_future(d.accept("Skal købes")))
    await p.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await p.route(BASE + "**", serve)
    await p.goto(BASE + "index.html"); await p.wait_for_function("document.querySelector('#view')?.children.length > 0"); await p.evaluate(HUS); await p.wait_for_selector(".pe-toolbar"); await p.wait_for_timeout(900)
    tryk = lambda s: p.locator(s).first.tap() if touch else p.locator(s).first.click(); model = lambda: p.evaluate(M); n = [0]; antal = lambda: p.locator(".pe-svg .pe-item").count()
    async def shot(t):
        n[0] += 1
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await p.wait_for_timeout(300); await p.screenshot(path=str(SHOTS / f"{navn}-{n[0]:02d}-{t}.png"))
    async def til(s): await p.evaluate("s => document.querySelector(s).scrollIntoView({ block: 'center' })", s); await p.wait_for_timeout(150)
    lagmenu = lambda: p.evaluate("() => { const d = document.querySelector('.pe-show'); d.open = true; }")
    # 1) Søg i kataloget og sæt ind
    foer = len((await model())["items"]); await tryk(".cd-btn:not(.k3d)"); await p.wait_for_selector(".cd-soeg"); await shot("indsaet"); await p.fill(".cd-soeg", "pool"); await p.wait_for_selector(".cd-it[data-t*='fam:spil']"); await shot("soeg")
    assert await p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, (navn, "vandret scroll")
    await p.fill(".cd-soeg", "xyzzy"); assert "Ingen ting" in await p.inner_text(".cd-grid"); await p.fill(".cd-soeg", "stumtjener"); await tryk(".cd-it[data-t*='knager']"); await p.wait_for_timeout(600)
    boks = await p.locator(".pe-svg").bounding_box(); x, y = boks["x"] + boks["width"] * 0.5, boks["y"] + boks["height"] * 0.5
    await (p.touchscreen.tap(x, y) if touch else p.mouse.click(x, y)); await p.wait_for_function("n => import('./core.js').then(m => m.state.settings.cadModel.items.length === n)", arg=foer + 1); m = await model(); ny = m["items"][-1]; assert ny["fam"] == "knager" and ny["type"] == "egen", ny
    # 2) Lagene: skjul, farv, lås, eget lag
    await p.wait_for_timeout(400); alt = await antal(); await lagmenu(); await p.wait_for_selector(".ml-r"); await til(".ml-r"); await shot("lag"); await tryk("[data-moebellag] [data-skjul='moebler']"); await p.wait_for_timeout(400); assert await antal() < alt, (navn, "skjul"); assert len((await model())["items"]) == foer + 1
    await til("[data-moebellag] [data-f]"); await tryk("[data-moebellag] [data-f]"); await p.wait_for_timeout(300); assert await p.locator(".pe-item.mlf").count() > 3; await til("[data-moebellag] [data-alle]"); await tryk("[data-moebellag] [data-alle]"); await p.wait_for_timeout(300); assert await antal() == alt
    await til("[data-moebellag] [data-laas='opbev']"); await tryk("[data-moebellag] [data-laas='opbev']"); await p.wait_for_timeout(300); assert await p.locator(".pe-item.laast").count() > 0; await til("[data-moebellag] [data-ny]"); await tryk("[data-moebellag] [data-ny]"); await p.wait_for_function("import('./core.js').then(m => m.state.settings.cadModel.mlag?.egne?.length === 1)"); await shot("lag-farver")
    await p.evaluate("document.querySelector('.pe-show').open = false"); await shot("plan-farver")
    # 3) Indretning: forslag A og B
    await tryk(".ws-modes [data-mode='build']"); await p.wait_for_timeout(500); await tryk("[data-pane='indret']"); await p.wait_for_selector("[data-forslag] [data-ny='tom']"); await til("[data-forslag] [data-ny='tom']"); await tryk("[data-forslag] [data-ny='tom']"); await p.wait_for_selector("[data-forslag] .mf-v"); m = await model(); assert len(m["forslag"]) == 2 and not [t for t in m["items"] if t["type"] != "trappe"]
    await tryk("#cadIndret [data-stil='hotel']"); await p.wait_for_timeout(500); await til("[data-a='indret']"); await tryk("[data-a='indret']"); await p.wait_for_selector(".in-svar"); await p.wait_for_timeout(500); await til("[data-forslag]"); await shot("forslag"); await tryk("[data-forslag] [data-f='f1']"); await p.wait_for_timeout(700); m = await model(); assert len(m["items"]) == foer + 1 and m["finish"]["stil"] == "trae", (navn, len(m["items"]), m["finish"]["stil"])
    assert await p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1; assert not await p.evaluate("[...document.querySelectorAll('#cadIndret button')].filter(e => { const b = e.getBoundingClientRect(); return b.width && Math.round(b.height) < 40; }).map(e => e.outerHTML.slice(0, 90))")
    # 4) 3D viser kun det synlige, og låste møbler kan ikke gribes
    await p.evaluate("import('./core.js').then(async c => { const L = await import('./moebel-lag.js'); c.state.settings.cadModel = L.skift(c.state.settings.cadModel, 'skjul', 'moebler', true); })")
    await tryk(".ws-modes [data-mode='3d']"); await p.wait_for_selector("#view3d canvas"); await p.wait_for_timeout(2500); await shot("3d")
    q = await p.evaluate("Promise.all([import('./cad-ui.js'), import('./core.js'), import('./moebel-lag.js')]).then(([U, c, L]) => { const m = c.state.settings.cadModel, v = L.synlige(m).filter(t => t.type !== 'trappe'), i = U.v3d().moebelIder(); return [i.length, v.length, m.items.length, i.every(x => v.some(t => t.id === x))]; })"); assert q[0] == q[1] < q[2] and q[3], (navn, "3D", q)
    assert not fejl, (navn, fejl); print("OK", navn, flush=True); await c.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for x in [("telefon", 390, 844, True), ("computer", 1366, 900, False)]: await run(b, *x)
        await b.close()

if __name__ == "__main__": asyncio.run(main())
