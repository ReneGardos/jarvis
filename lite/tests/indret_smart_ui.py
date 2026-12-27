"""Jarvis tænker med (telefon og computer): skriv et ønske, se karakteren, gør det bedre, byt og få forslag ved en ting i Plan og 3D.

Kør:  python lite/tests/indret_smart_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, math, pathlib, sys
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
    p = await c.new_page(); p.set_default_timeout(120000); fejl = []; p.on("pageerror", lambda e: fejl.append(str(e)[:300]))
    await p.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await p.route(BASE + "**", serve)
    await p.goto(BASE + "index.html"); await p.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await p.evaluate(HUS); await p.wait_for_selector(".pe-svg", timeout=60000); await p.wait_for_timeout(1500)
    model = lambda: p.evaluate(M)
    async def tryk(s): await p.evaluate("(s) => { const e = document.querySelector(s); e.scrollIntoView({ block: 'center', inline: 'center' }); }", s); e = p.locator(s).first; await (e.tap(timeout=90000) if touch else e.click(timeout=90000))
    async def shot(n):
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await p.screenshot(path=str(SHOTS / f"smart-{navn}-{n}.png"))
    vent = lambda js: p.wait_for_function(js, timeout=60000)
    # Skriv et ønske, og byg hjemmet
    await tryk(".ws-modes [data-mode='build']"); await p.wait_for_timeout(600); await tryk("[data-pane='indret']"); await p.wait_for_selector("[data-oenske]", timeout=30000); assert await p.locator(".in-tjek").count() == 0, "ingen karakter uden møbler"
    await p.fill("[data-oenske]", "Et roligt hjem til to børn og en hund, mørkegrønt køkken, og vi elsker film"); await shot("oenske"); await tryk("[data-a='byghjem']"); await p.wait_for_selector(".in-svar", timeout=90000); t = await p.locator(".in-svar").inner_text(); assert "Jeg forstod" in t and "2 børn" in t and "film" in t, (navn, t)
    m = await model(); assert m["meta"]["hjem"]["barn"] == 2 and m["finish"]["bland"]["koek"] == "skov" and len(m["items"]) > 40, navn; await p.wait_for_timeout(900); await shot("bygget")
    # Karakter, og gør det bedre efter at sofaen er væk
    assert await p.locator(".in-tjek .in-ring").count() >= 6; await p.evaluate("import('./core.js').then(async c => { const m = c.state.settings.cadModel; c.state.settings.cadModel = { ...m, items: m.items.filter(t => t.fam !== 'loungesofa' && t.fam !== 'loungebord') }; })")
    await tryk(".ws-modes [data-mode='plan']"); await p.wait_for_timeout(700); await tryk(".ws-modes [data-mode='build']"); await p.wait_for_timeout(600); await tryk("[data-pane='indret']"); await p.wait_for_timeout(700); await tryk(".in-kar [data-rv='Stue']"); await p.wait_for_timeout(500); foer = int(await p.locator(".in-rumtjek .in-ring text").first.text_content()); assert foer < 85, foer
    await p.evaluate("document.querySelector('.in-rumtjek').scrollIntoView({ block: 'center' })"); await shot("rum"); await tryk("[data-a='rumbedre']"); await p.wait_for_function("(f) => +(document.querySelector('.in-rumtjek .in-ring text')?.textContent || 0) > f", arg=foer, timeout=60000); await p.wait_for_timeout(500); await shot("bedre")
    m = await model(); assert any(t.get("fam") == "loungesofa" for t in m["items"]), "sofaen er tilbage"
    await p.evaluate("document.querySelector('.in-tjek').scrollIntoView({ block: 'center' })"); await shot("karakter")
    assert await p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "vandret scroll"; bred = await p.evaluate("(() => { const h = document.querySelector('#cadIndret'), R = h.getBoundingClientRect().right; return [...h.querySelectorAll('*')].filter(e => !e.closest('.in-stil, .in-rumnav, svg') && e.getBoundingClientRect().right > R + 1).map(e => e.tagName + e.className).slice(0, 5); })()"); assert not bred, bred
    smaa = await p.evaluate("[...document.querySelectorAll('#cadIndret button')].filter(e => { const r = e.getBoundingClientRect(); return r.width && Math.round(r.height) < 40; }).map(e => e.outerHTML.slice(0, 80))"); assert not smaa, smaa
    # Plan: tryk på sofaen → byt og forslag; samme id, ny udgave, ét tryk på Fortryd
    await tryk(".ws-modes [data-mode='plan']"); await p.wait_for_selector(".pe-svg"); await p.wait_for_timeout(1200); m = await model(); s = next(t for t in m["items"] if t.get("fam") == "loungesofa")
    v, u = math.radians(s.get("rot") or 0), 250 - s["d"] / 2   # på sofaens ryg, for under midten ligger tæppet
    q = await p.evaluate("([x, y]) => { const e = document.querySelector('.pe-svg'), P = new DOMPoint(x, -y).matrixTransform(e.getScreenCTM()); return [P.x, P.y]; }", [s["x"] + math.sin(v) * u, s["y"] - math.cos(v) * u]); await (p.touchscreen.tap(*q) if touch else p.mouse.click(*q)); await p.wait_for_selector(".pe-panel .sm-r [data-sb]", timeout=20000); await shot("plan-byt"); await tryk(".pe-panel .sm-r [data-sb]"); await p.wait_for_timeout(900)
    m2 = await model(); n = next(t for t in m2["items"] if t["id"] == s["id"]); assert (n["w"], n["d"], n["p"].get("form")) != (s["w"], s["d"], s["p"].get("form")), "sofaen er byttet"; await p.evaluate("document.querySelector('[data-act=undo]').click()"); await p.wait_for_timeout(500); m3 = await model(); assert next(t for t in m3["items"] if t["id"] == s["id"])["w"] == s["w"], "ét tryk på Fortryd"
    # 3D: sæt en ny ting ind, og få rækken med forslag
    await tryk(".ws-modes [data-mode='3d']"); await p.wait_for_selector(".cd-btn.k3d", timeout=60000); await p.wait_for_timeout(3000)
    r = await p.evaluate("(async () => { const D = await import('./cad-drop-ui.js'), c = document.querySelector('#v3dWrap canvas').getBoundingClientRect(); D.goerKlar('fam:hygge:2'); return [c.x + c.width / 2, c.y + c.height * .55]; })()"); await (p.touchscreen.tap(*r) if touch else p.mouse.click(*r)); await p.wait_for_timeout(2500)
    await p.wait_for_selector(".sm-fri [data-sb]", timeout=30000); await shot("3d"); b = await p.evaluate("(() => { const a = document.querySelector('.sm-fri').getBoundingClientRect(), c = document.querySelector('.cd-bar.k3d').getBoundingClientRect(); return [a.left, a.right - innerWidth, a.bottom - c.top]; })()"); assert b[0] >= -1 and b[1] <= 1 and b[2] <= 1, (navn, "rækken må ikke dække linjen", b)
    foer = await model(); await tryk(".sm-fri [data-sb]"); await p.wait_for_timeout(2500); efter = await model(); assert [t.get("navn") for t in foer["items"]] != [t.get("navn") for t in efter["items"]], (navn, "byttet i 3D", await p.evaluate("[...document.querySelectorAll('.toast, #toast, [role=status]')].map(e => e.textContent).join('|').slice(0, 300)"))
    assert not fejl, fejl; print("OK", navn, flush=True); await c.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for navn, w, h, t in [("telefon", 390, 844, True), ("computer", 1366, 900, False)]: await run(b, navn, w, h, t)
        await b.close()

asyncio.run(main())
