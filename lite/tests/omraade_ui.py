"""Vælg et område i Tegning (telefon med finger og computer med mus): træk cirka → rum med vægge, dør og møbler; træk et felt → køkken; skift opstilling og farve; også i 3D.

Kør:  python lite/tests/omraade_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
HUS = """async () => { const m = await import('./core.js'), E = (x1, y1, x2, y2, o = []) => ({ x1, y1, x2, y2, type: 'ext', thickness: 398, openings: o }), V = (pos) => ({ type: 'window', pos, width: 1200, height: 1200, sill: 900 });
  m.state.settings.cadModel = { wallHeight: 2500, items: [], labels: [], roof: { type: 'gable', pitch: 25, overhang: 500 }, slab: true, walls: [E(0, 0, 12000, 0, [{ type: 'door', pos: 6000, width: 1000, height: 2100, sill: 0 }]), E(12000, 0, 12000, 8000, [V(4000)]), E(12000, 8000, 0, 8000, [V(3000), V(7000)]), E(0, 8000, 0, 0)] };
  m.state.settings.cadPane = 'plan'; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }"""
M = "import('./core.js').then(m => m.state.settings.cadModel)"


async def run(b, navn, w, h, touch):
    c = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await c.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    p = await c.new_page(); p.set_default_timeout(120000); fejl = []; p.on("pageerror", lambda e: fejl.append(str(e)[:300])); cdp = await c.new_cdp_session(p)
    await p.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await p.route(BASE + "**", serve)
    await p.goto(BASE + "index.html"); await p.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await p.evaluate(HUS); await p.wait_for_selector(".pe-toolbar", timeout=60000); await p.wait_for_timeout(1200)
    tryk = lambda s: p.locator(s).first.tap() if touch else p.locator(s).first.click(); tekst = lambda: p.locator(".om-txt").inner_text(); model = lambda: p.evaluate(M)
    async def shot(n):
        if SHOTS: await p.wait_for_timeout(300); await p.screenshot(path=str(SHOTS / f"omr-{navn}-{n}.png"))
    async def traek(P, kind="plan", rundt=False):   # rigtige berøringer på telefonen, mus på computeren
        S = [await p.evaluate("([k, x, y]) => import('./cad-drop-ui.js').then(d => d.tilSkaerm(k, x, y))", [kind, x, y]) for x, y in P]
        if not rundt: a, z = S; S = [[a[0] + (z[0] - a[0]) * k / 8, a[1] + (z[1] - a[1]) * k / 8] for k in range(9)]
        T = lambda t, q: cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": q[0], "y": q[1]}] if q else []})
        if touch: await T("touchStart", S[0])
        else: await p.mouse.move(*S[0]); await p.mouse.down()
        for q in S[1:]:
            await (T("touchMove", q) if touch else p.mouse.move(*q)); await p.wait_for_timeout(25)
        await (T("touchEnd", None) if touch else p.mouse.up()); await p.wait_for_timeout(500)
    # 1) Lav et rum: træk cirka
    await tryk(".cd-btn"); await tryk("[data-om=rum]"); await traek([(300, 4500), (3900, 7700)]); t = await tekst(); assert t.startswith("Soveværelse på"), (navn, t); await shot("rum")
    m = await model(); assert sum(1 for q in m["walls"] if q["type"] == "int") == 2 and any(l["text"] == "Soveværelse" for l in m["labels"]) and any(i.get("fam") == "seng" for i in m["items"]), (navn, m["labels"])
    # … og et til lige ved siden af, tegnet frit rundt om stedet
    import math
    await traek([(5350 + 1050 * math.cos(k / 24 * 6.2 + 0.8), 6400 + 1200 * math.sin(k / 24 * 6.2 + 0.8)) for k in range(25)], rundt=True); t = await tekst(); assert t.startswith("Bad på"), (navn, t)
    m = await model(); assert len([o for q in m["walls"] if q["type"] == "int" for o in q["openings"]]) == 2, (navn, "en dør til hvert rum")
    await tryk(".om-pan [data-a=ok]"); assert await p.locator(".om-pan").count() == 0
    # 2) Fyld et område: Jarvis foreslår, man skifter til køkken, prøver et andet og en farve
    await tryk(".cd-btn"); await tryk("[data-om=indret]"); await traek([(7400, 400), (11700, 3600)]); assert "sat ind" in await tekst(), (navn, await tekst())
    await tryk(".om-pan [data-k='Køkken']"); await p.wait_for_timeout(300); k1 = await tekst(); assert "køkken" in k1.lower() or "ø" in k1, (navn, k1); await shot("koekken")
    r = await p.evaluate("(() => { const b = document.querySelector('.om-pan').getBoundingClientRect(); return { ud: b.left < -1 || b.right > innerWidth + 1 || b.top < 0 || b.bottom > innerHeight + 1, smaa: [...document.querySelectorAll('.om-pan button')].filter(q => q.getBoundingClientRect().height < 43).length, bred: document.documentElement.scrollWidth - innerWidth }; })()"); assert not r["ud"] and not r["smaa"] and r["bred"] <= 1, (navn, r)
    n1 = len((await model())["items"]); await tryk(".om-pan [data-o='k-lige']"); await p.wait_for_timeout(300); assert (await tekst()).startswith("Lige køkken"); await p.evaluate("document.querySelector('.om-pan [data-u=groen]').click()"); await p.wait_for_timeout(300)
    m = await model(); kk = [i for i in m["items"] if i.get("fam") == "koekken"]; assert kk and all(i["p"]["farve"] == "groen" for i in kk) and len(m["items"]) <= n1, (navn, "skiftet, ikke lagt oveni")
    await p.evaluate("document.querySelector('.om-pan [data-a=fjern]').click()"); await p.wait_for_timeout(300); assert not [i for i in (await model())["items"] if i.get("fam") == "koekken"], (navn, "Fjern tager det væk igen")
    await p.keyboard.press("Escape"); assert await p.locator(".om-lag").count() == 0
    # Flere forslag er ét tryk på Fortryd
    n0 = len((await model())["items"]); await tryk(".cd-btn"); await tryk("[data-om=indret]"); await traek([(7400, 400), (11700, 3600)]); await p.evaluate("document.querySelector('.om-pan [data-a=nyt]').click()"); await p.wait_for_timeout(250); await p.evaluate("document.querySelector('.om-pan [data-a=nyt]').click()"); await p.wait_for_timeout(250); await tryk(".om-pan [data-a=ok]")
    assert len((await model())["items"]) != n0; await p.evaluate("document.querySelector('[data-act=undo]').click()"); await p.wait_for_timeout(300); assert len((await model())["items"]) == n0, (navn, "ét tryk på Fortryd")
    # Hele huset: ét tryk, andet forslag, andet udseende, Fjern – og med ord
    await tryk(".cd-btn"); await tryk("[data-om=hus]"); await p.wait_for_timeout(500); t = await tekst(); assert "indrettet" in t, (navn, t); await shot("hus"); m = await model(); assert len(m["items"]) > 0
    u = await p.evaluate("(() => { const b = document.querySelector('.om-pan').getBoundingClientRect(); return b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || [...document.querySelectorAll('.om-pan button')].some(q => q.getBoundingClientRect().height < 43); })()"); assert not u, (navn, "panelet skal kunne være der")
    await p.evaluate("document.querySelector('.om-pan [data-stil=japandi]').click()"); await p.wait_for_timeout(400); assert (await model())["finish"]["stil"] == "japandi", (navn, "stilen følger med")
    await tryk(".om-pan [data-a=husnyt]"); await p.wait_for_timeout(400); m2 = await model(); assert [i["id"] for i in m2["items"]] != [i["id"] for i in m["items"]]; await tryk(".om-pan [data-a=fjern]"); await p.wait_for_timeout(300); assert len((await model())["items"]) == n0 and await p.locator(".om-pan").count() == 0, (navn, "Fjern giver huset tilbage")
    r = await p.evaluate("import('./cad-ops.js').then(async o => { const m = (await import('./core.js')).state.settings.cadModel; return (await o.editWithAI(() => { throw new Error('AI'); }, m, 'indret soveværelset i valnød')).tekst; })"); assert r.startswith("✓ Soveværelse"), (navn, r)
    # 3) Samme i 3D
    await p.evaluate("document.querySelector('.ws-modes [data-mode=\\'3d\\'], .ws-modes [data-pane=\\'3d\\']').click()"); await p.wait_for_selector(".cd-btn.k3d", timeout=60000); await p.wait_for_timeout(2500); await tryk(".cd-btn.k3d"); await p.wait_for_timeout(1800); await tryk(".cd-menu.k3d [data-om=indret]"); await p.wait_for_timeout(400)
    n = len((await model())["items"]); await traek([(500, 500), (3700, 3700)], "3d"); await p.wait_for_function("document.querySelector('.om-txt')?.textContent.includes('sat ind')", timeout=20000); assert len((await model())["items"]) > n; await shot("3d")
    # Med ord: form og stof, og farveprikkerne skifter betræk
    await tryk(".om-pan [data-a=skriv]"); await p.locator(".om-skriv input").fill("hjørnesofa i petrol"); await p.keyboard.press("Enter"); await p.wait_for_function("document.querySelector('.om-txt')?.textContent.startsWith('Hjørnesofa')", timeout=20000)
    so = [i for i in (await model())["items"] if i.get("fam") == "loungesofa"]; assert so and so[-1]["p"]["stof"] == 6 and so[-1]["p"]["form"] == 2, (navn, so)
    await p.evaluate("document.querySelector('.om-pan [data-s=\\'8\\']').click()"); await p.wait_for_timeout(400); so = [i for i in (await model())["items"] if i.get("fam") == "loungesofa"]; assert so[-1]["p"]["stof"] == 8, (navn, "nyt betræk")
    await tryk(".om-pan [data-a=ok]")
    assert not fejl, (navn, fejl); print("ok", navn); await c.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as q:
        b = await q.chromium.launch()
        for a in (("telefon", 390, 844, True), ("computer", 1440, 900, False)): await run(b, *a)
        await b.close()

asyncio.run(main())
