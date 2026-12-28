"""AI-arkitekten i browseren: beskriv et hus uden AI → tegningssæt → rigtig PDF, Excel og IFC → ret med ord med før/efter → læs IFC ind igen → genindlæs siden.

Kør:  python lite/tests/arkitekt_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, os, pathlib, sys, zipfile
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
BREMS = float(os.environ.get("BREMS", "1"))   # BREMS=6 efterligner en langsom maskine
ORD = "import('./core.js').then(m => JSON.stringify(m.state.settings.cadModel))"


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})


async def run(browser, name, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(120000); errors = []
    if BREMS > 1: await (await ctx.new_cdp_session(page)).send("Emulation.setCPUThrottlingRate", {"rate": BREMS})
    page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    page.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)

    async def aabn():
        await page.goto(BASE + "index.html")
        await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
        await page.evaluate("import('./app.js').then(async m => { m.go('chat'); await new Promise(r => setTimeout(r, 300)); m.go('tegning'); })")
        await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(700)

    async def skriv(t):
        if await page.locator("#cadPrompt").is_hidden(): await page.evaluate("document.querySelector('#wsAsk').click()")
        await page.fill("#cadPrompt", t); await page.locator("#cadGen").click()

    async def shot(n):
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))

    await aabn()
    # 1) nyt hus uden AI
    if await page.locator("#cadPrompt").is_hidden(): await page.evaluate("document.querySelector('#wsAsk').click()")
    if (await page.inner_text("#cadMode")) != "Ny": await page.locator("#cadMode").click()
    KLAR = "import('./core.js').then(m => (m.state.settings.cadModel?.labels || []).some(l => l.text === 'Garage'))"
    for _ in range(2):   # appen kan tegne siden om, mens den starter – så skrives sætningen igen
        await skriv("Design a modern Scandinavian house with 150 square meters, three bedrooms, two bathrooms and integrated garage")
        for _ in range(60):
            if await page.evaluate(KLAR): break
            await page.wait_for_timeout(250)
        else: continue
        break
    try: assert await page.evaluate(KLAR)
    except Exception: raise AssertionError((name, "huset kom ikke", await page.inner_text("#cadMsg"), await page.inner_text("#cadMode"), await page.input_value("#cadPrompt"), errors[:5], (await page.evaluate(ORD) or "")[:200]))
    await page.wait_for_timeout(900); await shot("plan")
    # 2) tegningssættet
    await page.locator(".ws-modes [data-mode='docs']").click(); await page.evaluate("document.querySelector(\".cad-tabs [data-pane='saet']\").click()")
    await page.wait_for_selector(".as-ark svg", timeout=20000)
    await page.wait_for_function("[...document.querySelectorAll('.as-ark image')].every(i => i.getAttribute('href'))", timeout=60000)
    n = await page.locator(".as-liste button").count(); assert n >= 16, n
    await page.fill("[data-pf='navn']", "Hus på Ærø"); await page.locator("[data-pf='navn']").blur(); await page.wait_for_timeout(400)
    await page.fill(".as-revny input", "Første udgave"); await page.locator(".as-revny button").click(); await page.wait_for_timeout(400)
    assert "Hus på Ærø" in await page.inner_html(".as-ark"); await page.wait_for_timeout(900); await shot("saet")
    assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (name, "vandret scroll")
    small = await page.evaluate("[...document.querySelectorAll('#cadSaet button, #cadSaet input:not([type=checkbox]), #cadSaet label:has([type=checkbox]), #cadSaet select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height < 36 }).map(e => e.outerHTML.slice(0,60))"); assert not small, small
    await page.locator(".as-liste button", has_text="Stueplan").first.click(); await page.wait_for_timeout(300); assert "Stueplan" in await page.inner_html(".as-ark"); await shot("stueplan")
    files = {}
    for k in ("pdf", "xlsx", "ifc"):
        async with page.expect_download(timeout=90000) as d: await page.locator(f"[data-as='{k}']").click()
        dl = await d.value; p = pathlib.Path(f"/tmp/ark-{name}.{k}"); await dl.save_as(p); files[k] = p; assert dl.suggested_filename.startswith("Hus på Ærø"), dl.suggested_filename
        await page.wait_for_function("document.querySelector('.as-msg')?.textContent.includes('hentet')", timeout=20000)
    assert files["pdf"].read_bytes().startswith(b"%PDF"); assert "xl/workbook.xml" in zipfile.ZipFile(files["xlsx"]).namelist(); assert b"IFC4" in files["ifc"].read_bytes()[:600]
    try:
        from pypdf import PdfReader
        r = PdfReader(str(files["pdf"])); assert len(r.pages) == n; assert "Facade mod syd" in "".join(x.extract_text() for x in r.pages)
    except ImportError: pass
    # Facaden flottere: før og efter vises, og Annuller ændrer intet
    foer = await page.evaluate("import('./core.js').then(c => JSON.stringify(c.state.settings.cadModel.walls))"); await page.locator("[data-facade]").click(); await page.wait_for_timeout(700); await shot("facade")
    if await page.locator("#arkSpoerg").count(): await page.keyboard.press("Escape"); await page.wait_for_timeout(300)
    assert foer == await page.evaluate("import('./core.js').then(c => JSON.stringify(c.state.settings.cadModel.walls))")
    await page.locator("[data-foto='bad']").check(); assert await page.locator("[data-foto]:checked").count() == 5
    await page.locator(".as-foto summary").click()
    async with page.expect_download(timeout=60000) as d: await page.locator("[data-fotohent]").click()
    py = pathlib.Path(f"/tmp/ark-{name}.py"); await (await d.value).save_as(py); compile(py.read_text(encoding="utf-8"), "blender.py", "exec"); assert "5 billeder" in await page.inner_text(".as-fmsg"); await page.locator(".as-foto").scroll_into_view_if_needed(); await shot("foto")
    assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (name, "vandret scroll, foto")
    # 2b) billedet regnes her i browseren (lille og hurtigt), gemmes og lægges i sættet
    await page.evaluate("import('./foto-vis.js').then(m => Object.assign(m.STR.hurtig, { w: 320, h: 180, prik: 3 }))")
    for k in ("have", "aften", "stue", "bad"): await page.locator(f"[data-foto='{k}']").uncheck()
    await page.locator("[data-fv='kvalitet']").select_option("hurtig"); await page.locator("[data-fotolav]").click()
    await page.wait_for_selector("[data-fv-gem]:visible", timeout=180000); await shot("fotostudie")
    lys = await page.evaluate("(async () => { const i = document.querySelector('.fv-scene img'); await i.decode(); const c = document.createElement('canvas'); c.width = 32; c.height = 18; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 32, 18); const d = [...x.getImageData(0, 0, 32, 18).data].filter((_, k) => k % 4 < 3), m = d.reduce((a, b) => a + b, 0) / d.length; return [i.naturalWidth, m, Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length)]; })()")
    assert lys[0] == 320 and 40 < lys[1] < 220 and lys[2] > 20, lys
    lille = await page.evaluate("[...document.querySelectorAll('#fotoVis button')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44 || r.bottom > innerHeight || r.right > innerWidth) }).map(e => e.outerHTML.slice(0, 80))"); assert not lille, lille
    await page.locator("[data-fv-saet]").click(); await page.wait_for_timeout(500); await page.locator(".fv-luk").click(); assert await page.locator("#fotoVis").count() == 0; assert await page.locator(".as-liste button").count() == n + 1
    # 3) ret med ord: stor ændring spørger først
    await page.locator(".ws-modes [data-mode='plan']").click(); await page.wait_for_timeout(500)
    if await page.locator("#cadPrompt").is_hidden(): await page.evaluate("document.querySelector('#wsAsk').click()")
    if (await page.inner_text("#cadMode")) != "Ret": await page.locator("#cadMode").click()
    foer = await page.evaluate(ORD); await skriv("Make the garage 7 by 9 meters."); await page.wait_for_selector("#arkSpoerg"); await page.wait_for_timeout(300); await shot("spoerg")
    await page.locator("#arkSpoerg [data-nej]").click(); assert await page.evaluate(ORD) == foer, "Annuller må ikke ændre noget"
    await skriv("Make the garage 7 by 9 meters."); await page.wait_for_selector("#arkSpoerg"); await page.locator("#arkSpoerg [data-ja]").click(); await page.wait_for_timeout(600); assert await page.evaluate(ORD) != foer
    await skriv("taghældning 35 grader"); await page.wait_for_function("document.querySelector('#cadMsg').textContent.includes('35')"); assert await page.locator("#arkSpoerg").count() == 0
    # 4) 3D: skilt ad, nat, vejr
    await page.locator(".ws-modes [data-mode='3d']").click(); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_timeout(2500); await shot("3d")
    await page.locator("[data-foto3d]").click(); await page.wait_for_selector("[data-fv-gem]:visible", timeout=180000); assert "Din vinkel" in await page.inner_text(".fv-titel"); await shot("egen"); await page.locator(".fv-luk").click()
    await page.evaluate("document.querySelector(\"[data-v='explode']\").click()"); await page.wait_for_timeout(1500); await shot("skilad"); await page.evaluate("document.querySelector(\"[data-v='explode']\").click()")
    await page.evaluate("(() => { const v = document.querySelector('#v3dVejr'); v.value = 'sky'; v.onchange(); })()"); await page.wait_for_timeout(1200); await shot("overskyet")
    await page.evaluate("(() => { const v = document.querySelector('#v3dVejr'); v.value = ''; v.onchange(); const h = document.querySelector('#v3dHour'); h.value = 23.5; h.oninput(); })()"); await page.wait_for_timeout(1200); await shot("nat")
    # 5) IFC ind igen, og siden genindlæst
    await page.locator(".ws-modes [data-mode='plan']").click()
    # Husk beskeden, når den kommer: lige efter 3D kan maskinen være så travl, at den er væk igen, før der bliver set efter
    await page.evaluate("""() => { window.__ifc = ''; new MutationObserver(() => { const t = document.querySelector('#cadMsg')?.textContent || ''; if (/^✓.*vægge.*læst fra/.test(t)) window.__ifc = t; }).observe(document.body, { childList: true, subtree: true, characterData: true }); }""")
    await page.set_input_files("#cadPhotoFile", str(files["ifc"]))
    await page.wait_for_function("window.__ifc", timeout=90000)
    ind = await page.evaluate("import('./core.js').then(m => m.state.settings.cadModel.projekt.navn)"); assert ind == "Hus på Ærø"
    m1 = await page.evaluate(ORD); await page.wait_for_timeout(1500); await aabn(); assert await page.evaluate(ORD) == m1, "projektet skal være ens efter genindlæsning"
    # 6) hus i to etager: egen plan ovenpå, trappe i 3D
    if await page.locator("#cadPrompt").is_hidden(): await page.evaluate("document.querySelector('#wsAsk').click()")
    if (await page.inner_text("#cadMode")) != "Ny": await page.locator("#cadMode").click()
    await skriv("Tegn et hus på 180 m² i to etager med fire værelser og garage"); await page.wait_for_function("document.querySelector('#cadMsg').textContent.includes('2 etager')", timeout=20000); await page.wait_for_timeout(900); await shot("to-etager-stue")
    await page.locator("#cadMsg").click(); await page.locator("[data-lvl='1']").click(); await page.wait_for_timeout(900); await shot("to-etager-sal"); t = await page.inner_text("#planEditor"); assert "Soveværelse" in t and "Køkken" not in t and "Garage" not in t, (name, t[:300])
    await page.locator(".ws-modes [data-mode='3d']").click(); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_timeout(2500); await shot("to-etager-3d")
    # 7) ny etage på et hus, der allerede er tegnet: før/efter, trappe, egen plan ovenpå
    await page.locator(".ws-modes [data-mode='plan']").click(); await page.wait_for_timeout(600)
    if await page.locator("#cadPrompt").is_hidden(): await page.evaluate("document.querySelector('#wsAsk').click()")
    if (await page.inner_text("#cadMode")) != "Ny": await page.locator("#cadMode").click()
    await skriv("Tegn et hus på 120 m² med tre værelser"); await page.wait_for_function("document.querySelector('#cadMsg').textContent.includes('120')", timeout=20000); await page.wait_for_timeout(700)
    if await page.locator("#cadPrompt").is_hidden(): await page.evaluate("document.querySelector('#wsAsk').click()")
    if (await page.inner_text("#cadMode")) == "Ny": await page.locator("#cadMode").click()
    await skriv("Læg en etage ovenpå med tre værelser og et bad"); await page.wait_for_selector("text=Udfør ændringen", timeout=20000); await page.wait_for_timeout(500); await shot("ny-etage-spoerg")
    await page.locator("text=Udfør ændringen").last.click(); await page.wait_for_function("document.querySelector('#cadMsg').textContent.includes('1. sal')", timeout=20000); await page.locator("#cadMsg").click(); await page.wait_for_timeout(500)
    await page.locator("[data-lvl='1']").click(); await page.wait_for_timeout(900); await shot("ny-etage-sal"); t = await page.inner_text("#planEditor"); assert "Gang" in t and "Bad" in t and "Køkken" not in t, (name, t[:300])
    await page.locator(".ws-modes [data-mode='3d']").click(); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_timeout(2500); await shot("ny-etage-3d")
    # 7b) udearealer: menuen tegner haven med før/efter, og 3D og situationsplan viser den
    await page.evaluate("""async () => { const c = await import('./core.js'), A = await import('./arkitekt-ord.js'), U = await import('./udeareal.js'); c.state.settings.cadModel = U.fjernUdearealer(A.husFraTekst('Tegn et nordisk hus på 150 m² med tre værelser og garage').m); c.save('settings'); }""")
    await page.locator(".ws-modes [data-mode='plan']").click(timeout=120000); await page.wait_for_timeout(500); await page.evaluate("document.querySelector('#cadUde').click()"); await page.wait_for_selector("#arkSpoerg [data-ja]"); await shot("ude-foer-efter"); await page.locator("#arkSpoerg [data-ja]").click(); await page.wait_for_timeout(600)
    assert await page.evaluate("import('./core.js').then(c => c.state.settings.cadModel.site.elementer.length)") >= 3
    await shot("ude-plan"); await page.locator(".ws-modes [data-mode='3d']").click(); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_timeout(1200); await page.evaluate("(() => { const h = document.querySelector('#v3dHour'); if (h) { h.value = 14; h.oninput(); } })()"); await page.wait_for_timeout(2000); await shot("ude-3d")
    # 7c) bygningsingeniøren: spørgsmålet åbner fanen, svarene står øverst, og valgene regner om
    await page.evaluate("(() => { document.querySelector('#cadPrompt').value = 'Kan jeg fjerne væggen mellem stue og køkken?'; document.querySelector('#cadAsk').requestSubmit(); })()")
    await page.wait_for_selector(".ing-del", timeout=15000); assert await page.locator(".ing-del").count() >= 8; await page.locator("[data-del='tag'] summary").click(); await shot("ingenioer")
    foer = await page.inner_text("[data-del='fund'] summary"); await page.locator("[data-ing='jord']").select_option("bloed"); await page.wait_for_timeout(300); assert foer != await page.inner_text("[data-del='fund'] summary"); await page.locator("[data-ing='jord']").select_option("ukendt")
    assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (name, "vandret scroll, ingeniør"); assert "ikke en statisk dokumentation" in await page.inner_text("#cadIng")
    await page.locator(".ing-plan").first.scroll_into_view_if_needed(); await shot("ingenioer-vaegge")
    # 8) vinkelhus: 1. sal over den største del, fløjen i ét plan
    await page.evaluate("""async () => { const c = await import('./core.js'), { state, save } = c, w = (x1, y1, x2, y2, openings = []) => ({ x1, y1, x2, y2, thickness: 300, type: 'ext', openings }), v = (pos) => ({ pos, width: 1200, height: 1200, sill: 900, type: 'window' }); const { applyBuild } = await import('./cad-build.js'), { applyOps } = await import('./cad-ops.js');
      const m = applyBuild({ units: 'mm', wallHeight: 2600, walls: [w(0, 0, 13000, 0, [v(1500), { pos: 5000, width: 1000, height: 2100, sill: 0, type: 'door', front: true }, v(9000)]), w(13000, 0, 13000, 13000, [v(4000), v(10500)]), w(13000, 13000, 8000, 13000, [v(2500)]), w(8000, 13000, 8000, 8000, [v(2500)]), w(8000, 8000, 0, 8000, [v(1500), v(5500)]), w(0, 8000, 0, 0, [v(4000)]), { x1: 8000, y1: 8000, x2: 13000, y2: 8000, thickness: 108, type: 'int', openings: [{ pos: 2500, width: 900, height: 2100, sill: 0, type: 'door' }] }], labels: [{ x: 6000, y: 4000, text: 'Stue' }, { x: 10500, y: 10500, text: 'Værelse' }], items: [], roof: { type: 'gable', pitch: 30, overhang: 400 }, slab: true }, {});
      const o = applyOps(m, [{ op: 'etager', antal: 2, vaer: 3, bad: 1 }]); if (o.fejl.length) throw new Error(o.fejl[0]); state.settings.cadModel = o.m; save('settings'); }""")
    await page.locator(".ws-modes [data-mode='plan']").click(); await page.wait_for_timeout(500); await page.locator(".ws-modes [data-mode='3d']").click(); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_timeout(1200)
    await page.evaluate("(() => { const h = document.querySelector('#v3dHour'); if (h) { h.value = 13; h.oninput(); } })()"); await page.locator("#view3d, .v3d-views, .ws").locator("text=Nord").first.click(); await page.wait_for_timeout(2000); await shot("vinkel-3d")
    assert not errors, (name, errors[:5]); print("OK", name, n, "ark"); await ctx.close()


async def main():
    async with async_playwright() as p:
        kw = {"args": ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}
        try: b = await p.chromium.launch(**kw)
        except Exception: b = await p.chromium.launch(channel="chrome", **kw)
        for n, w, h, t in [("telefon", 390, 844, True), ("computer", 1366, 900, False)]: await run(b, n, w, h, t)
        await b.close()

asyncio.run(main())
