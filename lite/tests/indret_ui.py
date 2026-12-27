"""Design → Indretning (telefon, iPad, computer): stil, hvem bor her, indret hele huset, forslag til ét rum, Troldtekt i loftet, del og læg sammen – og 3D indefra.

Kør:  python lite/tests/indret_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
HUS = """async () => { const c = await import('./core.js'), O = await import('./arkitekt-ord.js'), m = O.husFraTekst('Tegn et hus på 160 m² med tre værelser og to bade').m; m.items = [];
  c.state.settings.cadModel = m; c.state.settings.cadPane = 'plan'; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""
M = "import('./core.js').then(m => m.state.settings.cadModel)"


async def run(b, navn, w, h, touch):
    c = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await c.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    p = await c.new_page(); p.set_default_timeout(120000); fejl = []; p.on("pageerror", lambda e: fejl.append(str(e)[:300])); p.on("console", lambda m: fejl.append(m.text[:300]) if "lofter" in m.text or "Shader" in m.text or "rumforslag" in m.text else None)
    await p.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await p.route(BASE + "**", serve)
    await p.goto(BASE + "index.html"); await p.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await p.evaluate(HUS); await p.wait_for_selector(".pe-toolbar", timeout=60000); await p.wait_for_timeout(1000)
    tryk = lambda s: p.locator(s).first.tap() if touch else p.locator(s).first.click(); model = lambda: p.evaluate(M); n = [0]
    async def shot(t):
        n[0] += 1
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await p.wait_for_timeout(350); await p.screenshot(path=str(SHOTS / f"{navn}-{n[0]:02d}-{t}.png"))
    async def til(s): await p.evaluate("s => document.querySelector(s).scrollIntoView({ block: 'start' })", s)
    await tryk(".ws-modes [data-mode='build']"); await p.wait_for_timeout(600); await tryk("[data-pane='indret']"); await p.wait_for_selector("#cadIndret [data-stil]", timeout=30000); await shot("start")
    # Stil, hvem bor her, og ét tryk indretter hele huset
    await tryk("#cadIndret [data-stil='trae']"); await p.wait_for_timeout(700); await tryk("[data-hj='barn|1']"); await p.wait_for_timeout(500); await tryk("[data-hj='baby|1']"); await p.wait_for_timeout(500); await tryk("[data-hjt='kontor']"); await p.wait_for_timeout(500); await til(".in-hjem"); await shot("hjem")
    await tryk("[data-a='indret']"); await p.wait_for_selector(".in-svar"); await p.wait_for_timeout(700); m = await model(); f = {t.get("fam") for t in m["items"]}
    assert len(m["items"]) > 35 and {"tremmeseng", "seng", "gardin", "loungesofa"} <= f, (navn, f); assert m["finish"]["stil"] == "trae" and m["meta"]["hjem"]["barn"] == 1; await til("[data-a='indret']"); await shot("indrettet"); await til(".in-plan"); await shot("plan")
    # Tryk på et rum på planen, og vælg et andet forslag
    q = await p.evaluate("(() => { const e = document.querySelector('.in-plan [data-rumtryk=Stue]').getBoundingClientRect(); return [e.x + e.width / 2, e.y + e.height / 2]; })()"); await (p.touchscreen.tap(*q) if touch else p.mouse.click(*q)); await p.wait_for_timeout(900)
    assert await p.locator("[data-rv='Stue'][aria-selected=true]").count() == 1 and await p.locator("[data-bud] svg").count() >= 4; foer = await p.locator("[data-bud][aria-pressed=true] b").inner_text(); await shot("rum"); await tryk("[data-bud][aria-pressed=false]"); await p.wait_for_timeout(900); assert await p.locator("[data-bud][aria-pressed=true] b").inner_text() != foer
    # Loft
    await p.select_option("[data-k='loft']", "trold_sort"); await p.wait_for_timeout(800); m = await model(); assert m["finish"]["rum"]["Stue"]["loft"] == "trold_sort"; assert "Troldtekt, sort" in await p.locator("#cadIndret").inner_text(); await p.evaluate("document.querySelector('[data-k=loft]').scrollIntoView({ block: 'center' })"); await shot("loft")
    # Del rummet, og fortryd ved at lægge sammen igen
    v = len(m["walls"]); await tryk("[data-dels='kontor']"); await p.wait_for_selector("[data-delv] svg", timeout=20000); await til("[data-del]"); await shot("del"); await tryk("[data-delv='0']"); await p.wait_for_timeout(1200); m = await model(); assert len(m["walls"]) > v and sum(1 for l in m["labels"] if l["text"].startswith("Kontor")) >= 1, (navn, m["labels"])
    await tryk("[data-sam]"); await p.wait_for_timeout(1000); assert "bærende" in await p.locator(".in-svar").inner_text()
    await p.evaluate("[...document.querySelectorAll('.in-list')].at(-1).scrollIntoView()"); assert "Troldtekt" in await p.evaluate("[...document.querySelectorAll('.in-list')].at(-1).innerText"); await shot("materialer")
    assert await p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "vandret scroll"; bred = await p.evaluate("(() => { const h = document.querySelector('#cadIndret'), R = h.getBoundingClientRect().right; return [...h.querySelectorAll('*')].filter(e => !e.closest('.in-stil, .in-rumnav, svg') && e.getBoundingClientRect().right > R + 1).map(e => e.tagName + e.className + Math.round(e.getBoundingClientRect().right - R)).slice(0, 5); })()"); assert not bred, bred
    smaa = await p.evaluate("[...document.querySelectorAll('#cadIndret button, #cadIndret select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && Math.round(r.height) < 40; }).map(e => e.outerHTML.slice(0, 80))"); assert not smaa, smaa
    # 3D indefra: loftet er med
    await tryk(".ws-modes [data-mode='3d']"); await p.wait_for_timeout(3500); r = await p.evaluate("(async () => { const c = await import('./core.js'), F = await import('./finishes.js'), U = await import('./cad-ui.js'), m = c.state.settings.cadModel, r = F.roomsOf(m).find(x => /alrum/i.test(x.name)).bbox; U.v3d().fra([r.x0 + 600, r.y0 + 600, 1500], [r.x1, r.y1, 1700], 60, true); return true; })()"); await p.wait_for_timeout(2500); await shot("3d-inde"); assert r
    assert not fejl, fejl; print("OK", navn); await c.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for navn, w, h, t in [("telefon", 390, 844, True), ("ipad", 1024, 768, True), ("computer", 1366, 900, False)]: await run(b, navn, w, h, t)
        await b.close()

asyncio.run(main())
