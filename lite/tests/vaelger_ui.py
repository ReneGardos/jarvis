"""Møbelvælgeren på alle skærme: ＋ og værktøjet Møbler åbner det samme, listen har plads, og man kan dreje og sætte flere.

Kør:  python lite/tests/vaelger_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
HUS = """async () => { const c = await import('./core.js'), O = await import('./arkitekt-ord.js'); const m = O.husFraTekst('Tegn et hus på 140 m² med tre værelser').m; m.items = [];
  c.state.settings.cadModel = m; c.state.settings.cadPane = 'plan'; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""
ITEMS = "import('./core.js').then(m => m.state.settings.cadModel.items)"
MAAL = """() => { const q = s => document.querySelector(s), r = q('.cd-menu.on').getBoundingClientRect(), g = q('.cd-menu .cd-grid').getBoundingClientRect();
  return { inde: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, liste: Math.min(g.bottom, innerHeight) - g.top, side: document.documentElement.scrollWidth - innerWidth,
    smaa: [...document.querySelectorAll('.cd-menu button, .cd-menu input')].filter(b => { const k = b.getBoundingClientRect(); return k.width && (k.height < 43.5 || k.width < 43.5); }).map(b => b.textContent.slice(0, 20)),
    valg: [...document.querySelectorAll('.cd-menu [data-om], .cd-menu [data-kat], .cd-menu [data-egne]')].map(b => b.textContent).filter(t => t !== 'Sidst brugte'), antal: document.querySelectorAll('.cd-it').length }; }"""
FRI = """() => { const a = document.querySelector('#planEditor .cd-btn').getBoundingClientRect(); return ['.pe-toolbar', '.pe-naeste:not([hidden])', '#planEditor .pe-show'].filter(s => { const e = document.querySelector(s); if (!e) return false; const b = e.getBoundingClientRect();
  return b.width && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1; }); }"""

Y = "document.querySelector('#planEditor .cd-hint').getBoundingClientRect().top"


async def run(b, navn, w, h, touch, mindst):
    c = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await c.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    p = await c.new_page(); p.set_default_timeout(60000); fejl = []; p.on("pageerror", lambda e: fejl.append(str(e)[:300]))
    await p.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await p.route(BASE + "**", serve)
    await p.goto(BASE + "index.html"); await p.wait_for_function("document.querySelector('#view')?.children.length > 0"); await p.evaluate(HUS); await p.wait_for_selector(".pe-toolbar"); await p.wait_for_timeout(1500)
    tryk = lambda s: p.locator(s).first.tap() if touch else p.locator(s).first.click(); pkt = lambda x, y: p.touchscreen.tap(x, y) if touch else p.mouse.click(x, y)
    async def shot(t):
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await p.screenshot(path=str(SHOTS / f"{navn}-{t}.png"))
    await shot("plan"); assert not (d := await p.evaluate(FRI)), (navn, "＋ ligger oven på", d)
    # 1) ＋ og Møbler viser det samme, og der er plads til listen
    await tryk("#planEditor .cd-btn"); await p.wait_for_selector(".cd-menu.on"); a = await p.evaluate(MAAL); await shot("plus"); await tryk(".cd-luk"); assert not await p.locator(".cd-menu.on").count()
    await tryk(".pe-gb:has-text('Indret')"); await tryk(".pe-fly [data-tool='item']"); await p.wait_for_selector(".cd-menu.on"); m = await p.evaluate(MAAL); await shot("moebler")
    assert a["valg"] == m["valg"] and a["antal"] == m["antal"] and len(a["valg"]) > 8, (navn, a, m)
    for x in (a, m): assert x["inde"] and x["side"] <= 0 and x["liste"] >= mindst and not x["smaa"], (navn, x)
    # 2) Kategori, drej og sæt flere
    await tryk(".cd-kat [data-kat='Borde']"); await p.wait_for_timeout(300); assert await p.get_attribute(".cd-kat [data-kat='Borde']", "aria-selected") == "true"
    await p.fill(".cd-soeg", "sofabord"); await tryk(".cd-it"); await p.wait_for_selector("#planEditor .cd-hint:not([hidden])"); assert not await p.locator(".cd-menu.on").count(); y0 = await p.evaluate(Y); await p.wait_for_timeout(250); assert abs(await p.evaluate(Y) - y0) < 2, (navn, "linjen hopper, når tastaturet går væk"); await tryk("#planEditor [data-h='rot']"); await tryk("#planEditor [data-h='mange']"); await shot("klar")
    r = await p.evaluate("() => { const r = document.querySelector('.pe-roomfill, .pe-room').ownerSVGElement.getBoundingClientRect(); return [...document.querySelectorAll('.pe-room')].map(e => e.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 1).map(q => [q.left + q.width * .3, q.left + q.width * .7, q.top + q.height * .4])[0]; }")
    await pkt(r[0], r[2]); await p.wait_for_function("import('./core.js').then(m => m.state.settings.cadModel.items.length === 1)"); await p.wait_for_timeout(500)
    await pkt(r[1], r[2]); await p.wait_for_function("import('./core.js').then(m => m.state.settings.cadModel.items.length === 2)"); assert all(t["rot"] in (90, 270) for t in await p.evaluate(ITEMS)), (navn, await p.evaluate(ITEMS))
    await tryk("#planEditor [data-h='luk']"); assert not await p.locator("#planEditor .cd-hint:not([hidden])").count()
    # 3) Det sidst brugte ligger først, og Egne komponenter kan nås herfra. Arket ryddes, når man går et andet sted hen
    await p.evaluate("import('./cad-drop-ui.js').then(D => D.aabnMenu('plan'))"); await p.wait_for_selector(".cd-menu.on"); assert await p.inner_text(".cd-kat button") == "Sidst brugte"
    await p.evaluate("document.querySelector('[data-egne]').click()"); assert await p.evaluate("document.querySelector('.pe-svg').dataset.tool") == "komp"
    await p.evaluate("import('./cad-drop-ui.js').then(D => D.aabnMenu('plan'))"); await p.evaluate("import('./app.js').then(a => a.go('chat'))"); await p.wait_for_timeout(700); assert not await p.locator(".cd-menu.on").count(), (navn, "vælgeren blev hængende")
    assert not fejl, (navn, fejl); print("OK", navn, round(a["liste"]), flush=True); await c.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for x in [("lille", 360, 640, True, 300), ("telefon", 390, 844, True, 450), ("telefon-paa-tvaers", 844, 390, True, 200), ("ipad", 820, 1180, True, 400), ("ipad-paa-tvaers", 1180, 820, True, 330), ("computer", 1440, 900, False, 400)]: await run(b, *x)
        await b.close()

if __name__ == "__main__": asyncio.run(main())
