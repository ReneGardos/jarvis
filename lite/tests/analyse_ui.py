"""Fanen Analyse i browseren: overblik, dagslys, sol, klima, modeltjek med rettelser, og varianter der kan sammenlignes og skiftes imellem.

Kør:  python lite/tests/analyse_ui.py [mappe-til-skærmbilleder]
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
    page = await ctx.new_page(); errors = []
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
    # 2) spørg med ord → fanen åbner på det rigtige sted
    TAL = "import('./core.js').then(m => (m.state.settings.cadModel.varianter || []).length)"
    async def fane(k):
        await page.locator(f".an-faner [data-fane='{k}']").click(); await page.wait_for_function("!document.querySelector('.an-krop')?.textContent.startsWith('Regner')", timeout=30000); await page.wait_for_timeout(150)
        r = await page.evaluate("""() => { const a = document.querySelector('.an'), w = a.getBoundingClientRect().right, sm = [...a.querySelectorAll('button,select,input:not([type=checkbox]),label:has([type=checkbox]),summary')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 34).map(b => b.textContent.slice(0, 30)); return { ud: [...a.querySelectorAll('*')].filter(e => !e.closest('svg,.an-faner,.an-tabel') && e.getBoundingClientRect().right > w + 2).length, side: document.documentElement.scrollWidth - innerWidth, sm }; }""")
        assert not r["ud"] and r["side"] <= 1 and not r["sm"], (name, k, r); await shot("an-" + k)
    await skriv("Er der nok dagslys i huset?"); await page.wait_for_selector(".an-plan svg", timeout=30000)
    assert await page.locator(".an-faner [data-fane='lys']").get_attribute("aria-selected") == "true", name
    await fane("overblik"); assert await page.locator(".an-kort").count() == 4, name
    await fane("lys"); assert await page.locator(".an-liste > div").count() >= 4, name
    await fane("sol"); foer = await page.locator(".an-plan").inner_html(); await page.locator("[data-dag='355']").click(); await page.wait_for_selector("[data-dag='355'][aria-pressed='true']"); assert await page.locator(".an-plan").inner_html() != foer, name
    # drej huset: med knappen på Sol, og med ord
    if await page.locator("[data-drej]").count():
        W = "import('./core.js').then(m => JSON.stringify(m.state.settings.cadModel.walls))"; v0 = await page.evaluate(W); await page.locator("[data-drej='180']").click(); await page.wait_for_function("v => import('./core.js').then(m => JSON.stringify(m.state.settings.cadModel.walls) !== v)", arg=v0, timeout=20000); await page.wait_for_selector(".an-plan svg", timeout=30000); await shot("an-drejet")
        v1 = await page.evaluate(W); await skriv("drej huset 180 grader"); await page.wait_for_function("v => import('./core.js').then(m => JSON.stringify(m.state.settings.cadModel.walls) !== v)", arg=v1, timeout=20000); await page.locator('#cadMsg').click(); await page.evaluate("document.querySelector(\".cad-tabs [data-pane='analyse']\").click()"); await page.wait_for_selector(".an-plan svg", timeout=30000)
    # 3) klima: brug et forslag, og se at tallet falder
    await fane("klima"); K = "parseFloat((document.querySelector('.an-krop h3')?.textContent.split(':')[1] || '99').replace(',', '.'))"; a = await page.evaluate(K)
    assert await page.locator("[data-brug]").count() >= 1, name; await page.locator("[data-brug]").first.click(); await page.wait_for_function(f"{K} < {a}", timeout=30000)
    # 4) modeltjek: ret det, Jarvis kan
    await page.evaluate("""async () => { const c = await import('./core.js'), o = await import('./cad-ops.js'), m = c.state.settings.cadModel; m.items = o.applyOps(m, [{ op: 'indret' }]).m.items; const g = m.walls.find(w => w.type !== 'int' && (w.openings || []).some(q => q.type === 'door' && q.style !== 'garage')), d = g.openings.find(q => q.type === 'door' && q.style !== 'garage'), L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1), X = m.walls.flatMap(w => [w.x1, w.x2]), Y = m.walls.flatMap(w => [w.y1, w.y2]), cx = (Math.min(...X) + Math.max(...X)) / 2, cy = (Math.min(...Y) + Math.max(...Y)) / 2, x = g.x1 + (g.x2 - g.x1) * d.pos / L, y = g.y1 + (g.y2 - g.y1) * d.pos / L, lod = Math.abs(g.x2 - g.x1) < 1; m.items.push({ id: 'proeve', type: 'kommode', x: lod ? x + Math.sign(cx - x) * 480 : x, y: lod ? y : y + Math.sign(cy - y) * 480, rot: lod ? 90 : 0, w: 1000, d: 450 }); c.state.settings.cadModel = { ...m }; }""")
    await fane("overblik"); await fane("tjek"); n0 = await page.locator(".an-fund li").count()
    assert n0 >= 1, (name, 'modeltjekket fandt ikke kommoden foran døren')
    if await page.locator("[data-retalt]").count(): await page.locator("[data-retalt]").click(); await page.wait_for_function(f"document.querySelectorAll('.an-fund li').length < {n0} && !document.querySelector('.an-krop')?.textContent.startsWith('Regner')", timeout=30000); await shot("an-tjek-rettet")
    # 5) varianter: gem, lav huset om, sammenlign, skift tilbage
    await fane("var"); await page.fill(".an-gem input", "Første bud"); await page.locator(".an-gem button").click(); await page.wait_for_selector("[data-skift]", timeout=30000); assert await page.evaluate(TAL) == 1, name
    await skriv("taghældning 40°"); await page.wait_for_function("import('./core.js').then(m => m.state.settings.cadModel.roof.pitch === 40)", timeout=20000); assert await page.evaluate(TAL) == 1, name
    await page.evaluate("document.querySelector(\".cad-tabs [data-pane='analyse']\").click()"); await page.wait_for_selector("[data-skift]", timeout=30000); await shot("an-sammenlign"); await page.locator("[data-skift]").click(); await page.wait_for_function("import('./core.js').then(m => m.state.settings.cadModel.roof.pitch !== 40 && m.state.settings.cadModel.varianter.length === 1)", timeout=20000)
    # 6) find den bedste løsning: spørg med ord, søg, gem én som variant, og brug den første
    await skriv("find den bedste løsning"); await page.wait_for_selector("[data-find]", timeout=30000); await page.locator("[data-find]").click(); await page.wait_for_selector(".fb-loes", timeout=120000); await page.wait_for_timeout(200)
    assert await page.locator("[data-fbbrug]").count() >= 1, name; assert await page.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, name; await page.locator(".fb-svg").scroll_into_view_if_needed(); await shot("an-bedste"); await page.locator("[data-fbgem]").first.scroll_into_view_if_needed(); await shot("an-bedste2")
    await page.locator("[data-fbgem]").first.click(); await page.wait_for_function(f"{TAL}.then(n => n === 2)", timeout=30000); await page.wait_for_selector("[data-fbbrug]", timeout=30000)
    B = "import('./core.js').then(m => JSON.stringify([m.state.settings.cadModel.build, m.state.settings.cadModel.walls]))"; b0 = await page.evaluate(B); await page.locator("[data-fbbrug]").first.click(); await page.wait_for_function(f"b => {B}.then(x => x !== b)", arg=b0, timeout=30000); assert await page.evaluate(TAL) == 2, name
    assert not errors, (name, errors[:5]); print("OK", name, flush=True); await ctx.close()


async def main():
    async with async_playwright() as p:
        kw = {"args": ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}
        try: b = await p.chromium.launch(**kw)
        except Exception: b = await p.chromium.launch(channel="chrome", **kw)
        for n, w, h, t in [("telefon", 390, 844, True), ("computer", 1366, 900, False)]: await run(b, n, w, h, t)
        await b.close()

asyncio.run(main())
