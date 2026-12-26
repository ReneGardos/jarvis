"""Design i Tegning (telefon + computer): forslag på eget hus, ønsker med ord, flere materialer, detaljer, egne farver, tryk på et vindue, gem og sammenlign – med rigtig 3D.

Kør:  python lite/tests/design_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
PRO = "import('./core.js').then(m => m.state.settings.cadModel.design?.pro || {})"


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    page.on("console", lambda m: errors.append(m.text[:300]) if (m.type == "error" and "ERR_" not in m.text and "404" not in m.text) or "facadedetaljer" in m.text or "Shader" in m.text else None)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("""async () => { const c = await import('./core.js'), P = await import('./plan.js'), I = await import('./interior.js');
      c.state.settings.cadModel = I.completeInterior(P.programToModel(P.normalizeProgram({ rum: ['Entré', 'Køkken', 'Stue', 'Bad', 'Bryggers', 'Soveværelse', 'Værelse'].map((navn) => ({ navn })) }))).model; c.save('settings'); }""")
    await page.evaluate("import('./app.js').then(async m => { m.go('chat'); await new Promise(r => setTimeout(r, 300)); m.go('tegning'); })")
    await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(900)
    press = lambda sel: page.locator(sel).first.tap() if touch else page.locator(sel).first.click()
    n = [0]
    async def shot(navn):
        n[0] += 1
        if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await page.screenshot(path=str(SHOTS / f"{name}-{n[0]:02d}-{navn}.png"))
    async def afsnit(navn): await press(f"[data-jump^='{navn}']"); await page.wait_for_timeout(500)

    await press(".ws-modes [data-mode='build']"); await page.wait_for_selector("[data-jump]"); await page.wait_for_timeout(900)
    # Forslag: tegnet på huset, og ét tryk sætter det på
    await afsnit("Forslag"); await page.wait_for_selector("[data-dpforslag] svg"); assert await page.locator("[data-dpforslag] svg.cad-facade").count() == 9
    await shot("forslag"); await press("[data-dpforslag='svensk']"); await page.wait_for_timeout(1500)
    p = await page.evaluate(PRO); assert p["farver"]["facade"] == "#703731" and p["hjoerner"], p
    await shot("svensk")
    # Gem, og skriv et ønske med ord
    await page.fill("#dpNavn", "Rødt hus"); await press("[data-dpgem]"); await page.wait_for_timeout(700); assert await page.locator(".dp-k.gemt").count() == 1
    await shot("gemt")
    await page.fill("#dpOrd", "hvid puds, lærk i gavlen, sorte vinduer og sokkel på 30 cm"); await page.press("#dpOrd", "Enter"); await page.wait_for_timeout(1500)
    p = await page.evaluate(PRO); assert p["gavl"] == "trae_natur" and p["sokkel"]["h"] == 300 and "hjoerner" not in p, p
    assert "Gavl i lærk" in await page.locator(".dp-svar").inner_text(); await press("[data-dpside='east']"); await page.wait_for_timeout(500); await shot("ord")
    # Nye idéer: seks ad gangen, låse og ønsker, og et tryk sætter designet på
    await afsnit("Nye idéer"); await page.wait_for_selector("[data-dmide] svg"); assert await page.locator("[data-dmide]").count() == 6
    foer = await page.locator("[data-dmide] > span:not(.dp-mini)").all_inner_texts(); await press("[data-dmny]"); await page.wait_for_timeout(900); efter = await page.locator("[data-dmide] > span:not(.dp-mini)").all_inner_texts(); assert not set(foer) & set(efter), (foer, efter)
    await press("[data-dmlaas='tag']"); await page.wait_for_timeout(700); await page.select_option("[data-dmsel='oenske']", "nem"); await page.wait_for_timeout(900); assert len(set(t.split(" rammer")[0].split(" og ")[1].split(",")[0] for t in await page.locator("[data-dmide] > span:not(.dp-mini)").all_inner_texts())) == 1; await shot("ideer")
    d0 = await page.evaluate("import('./core.js').then(m => JSON.stringify(m.state.settings.cadModel.design))"); await press("[data-dmide='0']"); await page.wait_for_timeout(1300); assert d0 != await page.evaluate("import('./core.js').then(m => JSON.stringify(m.state.settings.cadModel.design))"); await shot("ide-sat")
    # Vurdering: point, rettelse i ét tryk og 50 år
    await page.evaluate("import('./core.js').then(async (c) => { const D = await import('./design.js'), P = await import('./design-pro.js'); c.state.settings.cadModel = P.medPro(D.applyDesign(c.state.settings.cadModel, { facade: 'trae_sort', window: { color: 'sort' } }), { sokkel: { h: 0 }, delt: null }); })")
    await afsnit("Vurdering"); s0 = int(await page.locator(".dm-score > b").inner_text()); await shot("vurdering"); await page.locator("[data-dmret]", has_text="sokkel").click(); await page.wait_for_timeout(1000); assert int(await page.locator(".dm-score > b").inner_text()) > s0; assert "I alt over 50 år" in await page.locator(".dp-maal").inner_text()
    await page.locator(".dp-maal").scroll_into_view_if_needed(); await shot("50-aar")
    # Udstyr: markiser, lamper, husnummer og aften
    await afsnit("Udstyr"); await page.select_option("[data-dmsel='sted-markiser']", "alle"); await page.wait_for_timeout(900); await page.select_option("[data-dmsel='sted-espalier']", "alle"); await page.wait_for_timeout(900); await page.select_option("[data-dmsel='lamper']", "opned"); await page.wait_for_timeout(900); await page.select_option("[data-dmsel='baldakin']", "skraa"); await page.wait_for_timeout(900)
    await page.fill("[data-dmnr]", "14b"); await page.locator("[data-dmnr]").blur(); await page.wait_for_timeout(1200); p = await page.evaluate(PRO); assert p["udstyr"] == {"markiser": "alle", "espalier": "alle", "lamper": "opned", "baldakin": "skraa", "nummer": "14b"}, p
    await page.evaluate("document.querySelector('.dp-prev').scrollIntoView()"); await press("[data-dpside='south']"); await page.wait_for_timeout(500); await shot("udstyr"); await press("[data-dpnat]"); await page.wait_for_timeout(500); assert await page.locator(".dp-svg .nat").count() == 1; await shot("aften"); await press("[data-dpnat]"); await page.wait_for_timeout(400)
    # Sammenlign: før og nu, skyderen, tabellen og arket som pdf
    await afsnit("Sammenlign"); assert await page.locator(".dm-del svg.cad-facade").count() == 2 and await page.locator(".dm-tab tbody tr").count() == 6; await page.evaluate("(r => { r.value = 25; r.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('[data-dmdel]'))"); assert "25%" in await page.get_attribute(".dm-del", "style"); await shot("sammenlign")
    async with page.expect_download() as dl: await press("[data-dmark]")
    ark = pathlib.Path(await (await dl.value).path()).read_bytes(); assert ark[:5] == b"%PDF-" and len(ark) > 5000
    await press(".ws-modes [data-mode='3d']"); await page.wait_for_timeout(3000); await shot("3d-udstyr"); await press(".ws-modes [data-mode='build']"); await page.wait_for_selector("[data-jump]"); await page.wait_for_timeout(700)
    # Facade: nederste del i et andet materiale
    await afsnit("Facade"); await page.select_option("[data-dpsel='under']", "tegl_sort"); await page.wait_for_timeout(1200)
    p = await page.evaluate(PRO); assert p["delt"] == {"under": "tegl_sort", "h": 1000}, p
    assert await page.locator("[data-dprange='delt']").count() == 1; await shot("facade")
    await page.evaluate("document.querySelector('[data-dpsel=under]').scrollIntoView({block:'center'})"); await shot("facade-valg")
    # Detaljer
    await afsnit("Detaljer"); await press("[data-dpind='trae']"); await page.wait_for_timeout(900); await press("[data-dpsko='lamel']"); await page.wait_for_timeout(900)
    p = await page.evaluate(PRO); assert p["indfatning"] == "trae" and p["skodder"] == "lamel", p
    await page.evaluate("document.querySelector('.dp-prev').scrollIntoView()"); await press("[data-dpside='south']"); await page.wait_for_timeout(500); assert await page.locator(".dp-svg .skodde").count() >= 2; await shot("detaljer")
    # Farver
    await afsnit("Farver"); await press("[data-dpfarve='doer|#114232']"); await page.wait_for_timeout(900); await shot("farver")
    p = await page.evaluate(PRO); assert p["farver"]["doer"] == "#114232", p
    # Ét vindue ad gangen
    await afsnit("Vinduer"); await page.locator(".dp-prev.vaelg [data-op]").first.dispatch_event("click"); await page.wait_for_selector(".dp-valgt"); await page.wait_for_timeout(400)
    before = await page.evaluate("import('./core.js').then(m => m.state.settings.cadModel.walls.flatMap(w => w.openings || []).filter(o => o.type !== 'door').map(o => o.height).sort().join())")
    await page.fill("[data-dpmaal='height']", "1500"); await page.locator("[data-dpmaal='height']").blur(); await page.wait_for_timeout(1000); await shot("et-vindue")
    after = await page.evaluate("import('./core.js').then(m => m.state.settings.cadModel.walls.flatMap(w => w.openings || []).filter(o => o.type !== 'door').map(o => o.height).sort().join())")
    assert before != after and after.count("1500") == before.count("1500") + 1, (before, after)
    # Det gemte design sættes tilbage
    await afsnit("Forslag"); await press(".dp-k.gemt .btn[data-dpbrug]"); await page.wait_for_timeout(1200); p = await page.evaluate(PRO); assert p["farver"]["facade"] == "#703731" and "delt" not in p, p
    await press(".ws-modes [data-mode='3d']"); await page.wait_for_timeout(3000); await shot("3d")
    assert await page.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "vandret scroll"
    small = await page.evaluate("[...document.querySelectorAll('.ds-wrap button, .ds-wrap select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && Math.round(r.height) < 40; }).map(e => e.className + e.textContent.slice(0, 20))")
    assert not small, small
    assert not errors, errors
    print("OK", name); await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for name, w, h, touch in [("telefon", 390, 844, True), ("ipad", 1024, 768, True), ("computer", 1366, 900, False)]: await run(browser, name, w, h, touch)
        await browser.close()

asyncio.run(main())
