"""Browsertest: Universer. Hjælp og tjek + Investering er samlet i universet "Jura, tjek og penge", alle beregnere i "Beregnere".
Felterne kan flyttes, gøres større, fjernes og tilføjes; man kan lave sit eget univers; værktøjerne virker stadig i chatten,
og chatten kan åbne et univers. Telefon, iPad og computer. Falsk AI – ingen netværk.
Kør:  python lite/tests/univers_ui.py [mappe-til-skærmbilleder]"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:8765/"   # localhost er en sikker kontekst, så mikrofonen findes

def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"

async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix == ".js" else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})

async def send(page, text):
    for _ in range(100):
        if await page.evaluate("!document.querySelector('#composer')?.classList.contains('sending') && !document.querySelector('.msg.streaming, .typing')"): break
        await page.wait_for_timeout(150)
    await page.evaluate("(t) => { const i = document.querySelector('#input'); i.value = t; i.dispatchEvent(new Event('input')); document.querySelector('#composer').requestSubmit(); }", text)

async def shot(page, name):
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); await page.screenshot(path=str(SHOTS / f"{name}.png"))

async def run(b, name, vp):
    ctx = await b.new_context(viewport=vp, service_workers="block", reduced_motion="reduce", has_touch=vp["width"] < 1100)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    seen = []

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        msgs = body.get("messages") or []
        sysm = "\n".join(m.get("content", "") for m in msgs if m.get("role") == "system")
        last = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "user"), "")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"): return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        seen.append({"last": last, "univ": "univers_open" in sysm})
        if last.startswith("Hjælp mig med: Firmatjek"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Hvad er firmaets navn eller CVR-nummer?"}]))
        if last.startswith("Regn mit anneks"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Jeg regner det ud.\n```json\n{"tool":"univers_solve","problem":"Anneks på 5 x 4 m med 30 grader tag","navn":"Beregnere"}\n```'}]))
        if last.startswith("Fjern moms"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Det gør jeg.\n```json\n{"tool":"univers_edit","navn":"Beregnere","fjern":["moms"],"stor":["beton"]}\n```'}]))
        if last.startswith("Åbn beregnere"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Åbner det.\n```json\n{"tool":"univers_open","navn":"Beregnere"}\n```'}]))
        return await route.fulfill(status=200, headers=h, body=sse([{"text": "OK"}]))

    await page.route("**/*", lambda r: r.abort() if not (r.request.url.startswith(BASE) or "/api/chat" in r.request.url or "/api/stt" in r.request.url or "/api/markets/quotes" in r.request.url) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/markets/quotes**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*"}, body=json.dumps({"kurser": [
        {"symbol": "NOVO-B.CO", "navn": "Novo Nordisk", "kurs": 412.5, "aendring_pct": 1.84, "spark": [400, 405, 403, 410, 412.5]},
        {"symbol": "AAPL", "navn": "Apple", "kurs": 251.2, "aendring_pct": -0.62, "spark": [255, 253, 252, 251.2]}]})))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept("https://www.bygningsreglementet.dk/") if d.type == "prompt" else d.accept()))
    await page.route("**/api/stt**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"text": "Jarvis, gør aftaletjek større."})))
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab=chat]", state="attached", timeout=90000); await page.wait_for_timeout(1500)

    # 1) Mere: Universer øverst, de samlede kategorier er væk – men kan stadig findes med søgning; hvert område har ◎ Univers
    await page.evaluate("document.querySelector('#sheet').classList.remove('hidden')"); await page.wait_for_timeout(500)
    info = await page.evaluate("""() => { const cats = [...document.querySelectorAll('#sheet .sheet-cat')].filter((c) => c.offsetParent).map((c) => c.textContent.trim());
      return { cats, raad: !!document.querySelector('#sheet [data-tool="univ:raad"]'), beregn: !!document.querySelector('#sheet [data-tool="univ:beregn"]'), areas: document.querySelectorAll('#sheet [data-univcat]').length }; }""")
    assert info["raad"] and info["beregn"] and info["areas"] >= 5, info
    assert "Universer" in info["cats"] and not any(c in info["cats"] for c in ["Hjælp og tjek", "Investering", "Beregnere"]), info["cats"]
    assert "Forretning" in info["cats"] and info["cats"].index("Forretning") < info["cats"].index("Universer"), info["cats"]
    assert await page.locator("#sheet .biz-cat button[data-tool^='biz:']").count() >= 10
    assert await page.locator("#sheet .biz-cat button[data-tool='univ:biz']").count() == 1
    assert await page.locator("#sheet .univ-cat:not(.biz-cat) [data-tool='univ:biz']").count() == 0
    await shot(page, f"{name}-1-mere")
    await page.fill("#sheetSearch", "beton"); await page.wait_for_timeout(200)
    assert await page.evaluate("!!document.querySelector('#sheet [data-tool=beton]')?.offsetParent"), "søgning finder ikke beregneren"
    await page.fill("#sheetSearch", "")

    # 1b) Mere → Forretning → Krigsrum åbner business developer-universet med handlingen klar
    await page.evaluate("document.querySelector(`#sheet [data-tool='biz:krigsrum']`).click()")
    await page.wait_for_selector("#univ .uw-bizw input[name=q]", timeout=10000)
    assert await page.locator("#univ .univ-title b").inner_text() == "Forretning"
    assert "Krigsrum" in await page.inner_text("#univ .uw-bizw .uw-t")
    await shot(page, f"{name}-1b-mere-forretning")
    await page.click("#univ [data-u=close]")
    await page.evaluate("document.querySelector('#sheet').classList.remove('hidden')"); await page.wait_for_timeout(300)

    # 2) Universet Jura, tjek og penge
    await page.evaluate("document.querySelector(`#sheet [data-tool='univ:raad']`).click()")
    await page.wait_for_selector("#univ .ut", timeout=10000)
    refs = await page.evaluate("[...document.querySelectorAll('#univ [data-open]')].map((b) => b.dataset.open)")
    for t in ["jura", "lovopslag", "aftaletjek", "klagebrev", "minesager", "svindel", "firmatjek", "invest", "investbud", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"]:
        assert t in refs, (t, refs)
    assert await page.locator("#univ .ut-widget").count() >= 4
    split = vp["width"] >= 1000
    assert await page.evaluate("document.body.classList.contains('univ-split')") == split
    await shot(page, f"{name}-2-univers")

    # 3) Langt tryk → indret: træk i hjørnet, flyt, fjern, tilføj værktøj, live-felt og beregner på fladen
    box = await page.locator("#univ .ut[data-ref=svindel]").bounding_box()
    await page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2); await page.mouse.down(); await page.wait_for_timeout(750); await page.mouse.up()
    await page.wait_for_selector("#univ .ut-grip")
    rs = await page.locator("#univ .ut[data-ref=svindel] .ut-rs").bounding_box(); cell = box["width"]
    await page.mouse.move(rs["x"] + 10, rs["y"] + 10); await page.mouse.down()
    for i in range(1, 11): await page.mouse.move(rs["x"] + 10 + cell * 1.1 * i / 10, rs["y"] + 10 + cell * 1.0 * i / 10); await page.wait_for_timeout(16)
    await page.mouse.up(); await page.wait_for_timeout(300)
    cls = await page.get_attribute("#univ .ut[data-ref=svindel]", "class")
    assert " w2 " in f" {cls} " and " h2 " in f" {cls} ", cls
    order0 = await page.evaluate("[...document.querySelectorAll('#univTiles > .ut')].map((x) => x.dataset.ref)")
    await page.evaluate("document.querySelectorAll('#univTiles > .ut')[3].scrollIntoView({block: 'center'})"); await page.wait_for_timeout(100)
    g = await page.locator("#univTiles > .ut").nth(3).locator(".ut-grip").bounding_box()
    tgt = await page.locator("#univTiles > .ut").nth(0).bounding_box()
    await page.mouse.move(g["x"] + 10, g["y"] + 10); await page.mouse.down()
    for i in range(1, 13): await page.mouse.move(g["x"] + 10 + (tgt["x"] + 8 - g["x"]) * i / 12, g["y"] + 10 + (tgt["y"] + 8 - g["y"]) * i / 12); await page.wait_for_timeout(16)
    await page.mouse.up(); await page.wait_for_timeout(300)
    order1 = await page.evaluate("[...document.querySelectorAll('#univTiles > .ut')].map((x) => x.dataset.ref)")
    assert order1 != order0 and order1.index(order0[3]) < 3, (order0[:8], order1[:8])
    rid = await page.evaluate("document.querySelector('#univTiles > .ut[data-ref=traderscan]').dataset.id")
    await page.click(f"#univ [data-rm='{rid}']"); assert await page.locator("#univ .ut[data-ref=traderscan]").count() == 0
    await page.fill("#univFind", "tegning"); await page.wait_for_timeout(100)
    await page.click("#univ [data-add=tegning]"); await page.wait_for_timeout(150)
    await page.fill("#univFind", ""); await page.wait_for_timeout(50)
    await page.click("#univ [data-addcalc=moms]"); await page.wait_for_timeout(150)
    await shot(page, f"{name}-3-indret")
    await page.click("#univ [data-u=edit]"); await page.wait_for_timeout(300)
    assert await page.locator("#univ [data-open=tegning]").count() == 1
    # den fastgjorte momsberegner regner på fladen
    await page.wait_for_selector("#univ .ut-calc .uc-res b", timeout=5000)
    await page.fill("#univ .ut-calc [data-k=beloeb]", "800"); await page.wait_for_timeout(300)
    mres = await page.inner_text("#univ .ut-calc .uc-res")
    assert "1.000" in mres or "1000" in mres, mres
    saved = await page.evaluate("import('./core.js').then(({state}) => (state.settings.universer.layout.raad || []).map((t) => t.ref + ':' + t.w + 'x' + t.h))")
    assert "tegning:1x1" in saved and "svindel:2x2" in saved and "moms:2x3" in saved, saved

    # 4) Kommandolinjen
    await page.fill("#univAsk", "gør firmatjek større"); await page.press("#univAsk", "Enter"); await page.wait_for_timeout(250)
    assert " h2 " in f" {await page.get_attribute('#univ .ut[data-ref=firmatjek]', 'class')} "
    await page.fill("#univAsk", "flyt kursalarmer først"); await page.press("#univAsk", "Enter"); await page.wait_for_timeout(250)
    assert await page.evaluate("document.querySelector('#univTiles > .ut').dataset.ref") == "kursalarm"

    # 4a) live kurser, link, historik
    await page.wait_for_function("document.querySelectorAll('#univ .ut-widget[data-ref=kurser] .ut-q li').length >= 2", timeout=10000)
    assert "Novo Nordisk" in await page.inner_text("#univ .ut-widget[data-ref=kurser]")
    await page.click("#univ [data-u=edit]"); await page.click("#univ [data-u=addlink]"); await page.wait_for_timeout(300); await page.click("#univ [data-u=edit]")
    assert await page.locator("#univ a.ut-link[href='https://www.bygningsreglementet.dk/']").count() == 1
    await page.fill("#univAsk", "tilføj historik"); await page.press("#univAsk", "Enter"); await page.wait_for_timeout(250)
    hist = await page.inner_text("#univ .ut-widget[data-ref=historik]")
    assert "Link: bygningsreglementet.dk" in hist and "Flyttet først" in hist, hist

    # 4b) Jarvis' overblik, skift univers med ord, swipe, tastatur og docken
    assert await page.locator("#univ .ut-widget[data-ref=overblik] .ut-insb").count() >= 2
    await page.fill("#univAsk", "skift til beregnere"); await page.press("#univAsk", "Enter"); await page.wait_for_timeout(250)
    assert await page.locator("#univ .univ-title b").inner_text() == "Beregnere"
    await page.fill("#univAsk", "gå til jura"); await page.press("#univAsk", "Enter"); await page.wait_for_timeout(250)
    assert await page.locator("#univ .univ-title b").inner_text() == "Jura, tjek og penge"
    if vp["width"] < 1000:
        await page.evaluate("""() => { const el = document.querySelector('#univTiles'); const r = el.getBoundingClientRect();
          const mk = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: r.top + 40 });
          el.dispatchEvent(new TouchEvent('touchstart', { touches: [mk(300)], changedTouches: [mk(300)], bubbles: true }));
          el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [mk(120)], bubbles: true })); }""")
        await page.wait_for_timeout(300)
        assert await page.locator("#univ .univ-title b").inner_text() == "Beregnere", "swipe skifter ikke univers"
        await page.click("#univ [data-univ=raad]"); await page.wait_for_timeout(200)
        await page.click("#univ [data-u=dock]"); await page.wait_for_timeout(200)
        assert await page.locator("#tabs [data-tab='univ:raad']").count() == 1
        await page.click("#univ [data-u=close]")
        await page.click("#tabs [data-tab='univ:raad']"); await page.wait_for_selector("#univ .ut")
        assert await page.locator("#univ .univ-title b").inner_text() == "Jura, tjek og penge"
    else:
        await page.click("#univ .univ-title"); await page.keyboard.press("/")
        assert await page.evaluate("document.activeElement.id") == "univAsk"
        await page.keyboard.press("Escape"); await page.keyboard.press("Alt+3"); await page.wait_for_timeout(200)
        assert await page.locator("#univ .univ-title b").inner_text() == "Beregnere"
        await page.keyboard.press("Alt+2"); await page.wait_for_timeout(200)
        assert await page.locator("#univ .univ-title b").inner_text() == "Jura, tjek og penge"
    # stemme: tryk 🎙, tal, tryk igen → kommandoen udføres
    await page.click("#univ [data-u=mic]"); await page.wait_for_timeout(1200); await page.click("#univ [data-u=mic]")
    await page.wait_for_function("document.querySelector('#univ .ut[data-ref=aftaletjek]')?.className.includes('w2')", timeout=10000)
    await shot(page, f"{name}-4b-overblik")

    # 4c) fri placering (computer/iPad), farve, del og importér
    await page.click("#univ [data-u=edit]")
    if vp["width"] >= 768:
        await page.click("#univ [data-u=fri]"); await page.wait_for_selector("#univTiles.free")
        await page.evaluate("document.querySelector('#univTiles > .ut[data-ref=lovopslag]').scrollIntoView({block: 'center'})"); await page.wait_for_timeout(100)
        g = await page.locator("#univ .ut[data-ref=lovopslag] .ut-grip").bounding_box()
        grid = await page.locator("#univTiles").bounding_box()
        tx = grid["x"] + grid["width"] - 40; ty = g["y"] + 10
        await page.mouse.move(g["x"] + 10, g["y"] + 10); await page.mouse.down()
        for i in range(1, 15): await page.mouse.move(g["x"] + 10 + (tx - g["x"] - 10) * i / 14, ty); await page.wait_for_timeout(16)
        await page.mouse.up(); await page.wait_for_timeout(300)
        st = await page.get_attribute("#univ .ut[data-ref=lovopslag]", "style")
        ncols = await page.evaluate("parseInt(getComputedStyle(document.querySelector('#univ')).getPropertyValue('--cols'))")
        assert f"grid-column:{ncols}/span1" in st.replace(" ", ""), (st, ncols)
        pos = await page.evaluate(f"import('./core.js').then(({{state}}) => state.settings.universer.layout.raad.find((t) => t.ref === 'lovopslag').p['{ncols}'])")
        assert pos[0] == ncols - 1, pos
    await page.click("#univ [data-farve='#4ADE80']"); await page.wait_for_timeout(150)
    assert (await page.evaluate("document.querySelector('#univ').style.getPropertyValue('--u')")).strip() == "#4ADE80"
    async with page.expect_download() as dl: await page.click("#univ [data-u=share]")
    path = await (await dl.value).path()
    await shot(page, f"{name}-4c-fri")
    await page.click("#univ [data-u=edit]")
    await page.click("#univ [data-univ=ny]"); await page.wait_for_selector("#univImport", state="attached")
    await page.set_input_files("#univImport", path); await page.wait_for_selector("#univ .ut")
    assert (await page.locator("#univ .univ-title b").inner_text()).startswith("Jura, tjek og penge"), await page.locator("#univ .univ-title b").inner_text()
    assert await page.locator("#univ .ut-tool[data-ref=firmatjek]").count() == 1
    await page.click("#univ [data-univ=raad]"); await page.wait_for_timeout(200)

    # 5) Et værktøj i chatten: computer = chatten ved siden af; telefon/iPad = chatten + "◂ Universet"
    await page.click("#univ [data-open=firmatjek]")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Hvad er firmaets navn')", timeout=15000)
    if split:
        assert await page.locator("#univ").count() == 1, "universet skal blive stående ved siden af chatten"
        await shot(page, f"{name}-4-chat-ved-siden")
    else:
        assert not await page.locator("#univ").count()
        await page.wait_for_selector("#univBack"); await shot(page, f"{name}-4-chat")
        await page.click("#univBack"); await page.wait_for_selector("#univ .ut")
    assert await page.locator("#univ .univ-title b").inner_text() == "Jura, tjek og penge"

    # 6) Beregnere: beton regner i et vindue i universet, 📌 fastgør, resultatet lander i Mine beregninger
    await page.click("#univ [data-univ=beregn]"); await page.wait_for_timeout(200)
    br = await page.evaluate("[...document.querySelectorAll('#univ [data-open]')].map((b) => b.dataset.open)")
    for t in ["uvaerdi", "beton", "moms", "laan", "dagslys", "build"]: assert t in br, (t, br)
    await page.click("#univ [data-open=beton]")
    await page.wait_for_selector("#univ .uw .uc-res b", timeout=5000)
    assert await page.locator("#univ").count() == 1
    await page.fill("#univ .uw [data-k=laengde_m]", "10"); await page.wait_for_timeout(250)
    await shot(page, f"{name}-5-vindue")
    await page.click("#univ .uw [data-pin=beton]"); await page.wait_for_timeout(300)
    assert await page.locator("#univ .uw").count() == 0 and await page.locator("#univ .ut-calc[data-ref=beton]").count() == 1
    await page.wait_for_function("(document.querySelector('#univ .ut-widget[data-ref=resultater]')?.textContent || '').includes('Beton')", timeout=5000)
    # U-værdi (den store beregner) regner også i et vindue
    await page.click("#univ [data-open=uvaerdi]"); await page.wait_for_selector("#univ .uw[data-win=uvaerdi] .uw-b *", timeout=5000)
    await page.click("#univ .uw [data-wx=uvaerdi]")
    # find mens du skriver + Enter åbner ved præcist navn
    await page.fill("#univAsk", "gulv"); await page.wait_for_timeout(150)
    assert await page.locator("#univTiles.filtering > .ut.match").count() >= 1
    assert await page.locator("#univTiles > .ut.match[data-ref=gulv]").count() == 1
    await shot(page, f"{name}-6a-find")
    await page.fill("#univAsk", "Trappe"); await page.press("#univAsk", "Enter")
    await page.wait_for_selector("#univ .uw[data-win=trappe]", timeout=5000)
    assert await page.locator("#univTiles.filtering").count() == 0
    await page.click("#univ .uw [data-wx=trappe]")
    # tæt visning
    await page.click("#univ [data-u=edit]"); cols0 = await page.evaluate("getComputedStyle(document.querySelector('#univ')).getPropertyValue('--cols')")
    await page.click("#univ [data-u=taet]"); await page.wait_for_timeout(150)
    cols1 = await page.evaluate("getComputedStyle(document.querySelector('#univ')).getPropertyValue('--cols')")
    assert int(cols1) > int(cols0), (cols0, cols1)
    await page.click("#univ [data-u=edit]")
    await shot(page, f"{name}-6-beregnere")

    # 6b) Selvtænkende: "løs: …" → Jarvis vælger og regner beregnerne selv; fastgør → fælles mål følges ad
    await page.fill("#univAsk", "løs: Jeg skal bygge et anneks på 6 x 4 m med 35 grader tag og 12 cm betonplade"); await page.press("#univAsk", "Enter")
    await page.wait_for_selector("#univ .uw-solve .sv-act", timeout=40000)
    steps = await page.evaluate("[...document.querySelectorAll('#univ .uw-solve .sv-step')].map((x) => x.className + ' | ' + x.textContent)")
    assert len(steps) == 3 and all(" ok " in x + " " or "sv-step ok" in x for x in steps), steps
    assert "0,12" in steps[0] or "2,9" in steps[0] or "m³" in steps[0], steps[0]
    await shot(page, f"{name}-6b-los")
    await page.click("#univ [data-solvepin]"); await page.wait_for_timeout(400)
    for t in ["beton", "tag", "gulv"]: assert await page.locator(f"#univ .ut-calc[data-ref={t}]").count() == 1, t
    assert await page.input_value("#univ .ut-calc[data-ref=gulv] [data-k=laengde_m]") == "6"
    await page.evaluate("document.querySelector('#univ .ut-calc[data-ref=beton]').scrollIntoView({block: 'center'})")
    await page.fill("#univ .ut-calc[data-ref=beton] [data-k=laengde_m]", "8"); await page.wait_for_timeout(400)
    assert await page.input_value("#univ .ut-calc[data-ref=gulv] [data-k=laengde_m]") == "8", "fælles mål følger ikke med"
    assert await page.input_value("#univ .ut-calc[data-ref=tag] [data-k=laengde_m]") == "8"
    # et problem i et resultat (U-værdi over kravet) → overblikket tilbyder at løse det
    await page.click("#univ [data-open=uvaerdi]"); await page.wait_for_selector("#univ .uw[data-win=uvaerdi] [data-k=iso]", timeout=5000)
    await page.fill("#univ .uw[data-win=uvaerdi] [data-k=iso]", "50"); await page.dispatch_event("#univ .uw[data-win=uvaerdi] [data-k=iso]", "input"); await page.wait_for_timeout(700)
    await page.click("#univ .uw [data-wx=uvaerdi]")
    await page.wait_for_function("!!document.querySelector('#univ .ut-widget[data-ref=overblik] [data-solve]')", timeout=5000)
    assert "U-værdi" in await page.inner_text("#univ .ut-widget[data-ref=overblik]")

    # 6c) Forretning – business developer: projekter, overblik fra kvalitetskontrollen, handlinger og Løs til forretningsmotoren
    await page.evaluate("""() => import('./core.js').then(({state}) => { state.biz = [{ id: 'p1', slags: 'projekt', navn: 'Vinduer', ide: 'vinduespudsning til erhverv', status: 'undersoeges', trin: { ide: { status: 'klar' } }, kilder: [], fund: [], risici: [], beslutninger: [{ id: 'd1', status: 'foreslaaet', tekst: 'Pris 499 kr om måneden' }], antagelser: { model: 'abonnement', pris: 499, nye_kunder_md: 10, churn_pct_md: 3, cac: 400, loen_md: 0, faste_md: 6000 }, updatedAt: Date.now() },
      { id: 'p2', slags: 'projekt', navn: 'Webshop', ide: 'webshop med tøj', status: 'ide', trin: {}, kilder: [], fund: [], risici: [], beslutninger: [], antagelser: { model: 'engangs', pris: 300, nye_kunder_md: 40, cac: 150, faste_md: 20000, startinvestering: 200000, egenkapital: 50000 }, updatedAt: Date.now() - 86400000 },
      { id: 'i1', slags: 'ideer', createdAt: Date.now(), ideer: [{ navn: 'Vinduespudsning som abonnement', startpris: 25000, score: { total: 78 } }] }]; })""")
    await page.click("#univ [data-univ=biz]"); await page.wait_for_timeout(400)
    assert await page.locator("#univ .univ-title b").inner_text() == "Forretning"
    assert await page.locator("#univTiles > .ut [data-biz]").count() >= 15
    await page.wait_for_function("(document.querySelector('#univ .ut-widget[data-ref=overblik]')?.textContent || '').includes('Vinduer: Der er ingen kilder')", timeout=8000)
    proj = await page.inner_text("#univ .ut-widget[data-ref=bizprojekter]")
    assert "Vinduer" in proj and "1/9 trin" in proj and "kontrol" in proj, proj
    assert "78" in await page.inner_text("#univ .ut-widget[data-ref=bizideer]")
    assert "Pris 499 kr" in await page.inner_text("#univ .ut-widget[data-ref=bizbeslut]")
    await shot(page, f"{name}-6c-forretning")
    # Økonomi live: skru på prisen → tallene regnes om med det samme; Gem sender "Hvad hvis …" til forretningsmotoren
    await page.wait_for_selector("#univ .ut-widget[data-ref=bizokonomi] .ok-kpi", timeout=8000)
    k0 = await page.inner_text("#univ .ut-widget[data-ref=bizokonomi] .ok-kpi")
    await page.evaluate("const e = document.querySelector(`#univ [data-okk='pris']`); e.value = 990; e.dispatchEvent(new Event('input', { bubbles: true }))")
    await page.wait_for_timeout(200)
    k1 = await page.inner_text("#univ .ut-widget[data-ref=bizokonomi] .ok-kpi")
    assert k0 != k1, (k0, k1)
    await page.evaluate("document.querySelector('#univ .ut-widget[data-ref=bizokonomi]').scrollIntoView({block: 'center'})")
    await shot(page, f"{name}-6c2-okonomi")
    # scenarie og sammenligning
    kp = await page.inner_text("#univ .ut-widget[data-ref=bizokonomi] .ok-kpi")
    await page.click("#univ [data-okscen=forsigtig]"); await page.wait_for_timeout(200)
    assert await page.inner_text("#univ .ut-widget[data-ref=bizokonomi] .ok-kpi") != kp
    await page.click("#univ [data-okscen=forventet]"); await page.wait_for_timeout(200)
    await page.evaluate("const e = document.querySelector(`#univ [data-okk='pris']`); e.value = 990; e.dispatchEvent(new Event('input', { bubbles: true }))")
    assert await page.locator("#univ .ut-widget[data-ref=bizokonomi] select[data-okproj] option").count() == 2
    cmp = await page.inner_text("#univ .ut-widget[data-ref=bizsammenlign]")
    assert "Webshop" in cmp and "Vinduer" in cmp and "står stærkest" in cmp, cmp
    await page.evaluate("document.querySelector('#univ .ut-widget[data-ref=bizsammenlign]').scrollIntoView({block: 'center'})")
    await shot(page, f"{name}-6c4-sammenlign")
    await page.click("#univ [data-okgem]")
    await page.wait_for_timeout(300)
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Hvad hvis prisen er 990 kr')", timeout=15000)
    if not split: await page.click("#univBack"); await page.wait_for_selector("#univ .ut")
    # projektets cockpit: trin, huller med "Luk hullet"
    await page.evaluate("document.querySelector('#univ [data-cockpit]').scrollIntoView({block: 'center'})")
    await page.click("#univ [data-cockpit]"); await page.wait_for_selector("#univ .uw-cockpit .ck-trin li", timeout=5000)
    assert await page.locator("#univ .uw-cockpit .ck-trin li.klar").count() == 1
    assert await page.locator("#univ .uw-cockpit .ck-trin li.naeste").count() == 1
    await shot(page, f"{name}-6c3-cockpit")
    await page.click("#univ .uw-cockpit .ck-huller li >> nth=0 >> button")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Undersøg markedet for vinduespudsning til erhverv')", timeout=15000)
    if not split: await page.click("#univBack"); await page.wait_for_selector("#univ .ut")
    else: await page.click("#univ .uw-cockpit [data-wx]")
    await page.click("#univTiles > .ut [data-biz=ideer]")
    await page.wait_for_selector("#univ .uw-bizw input[name=q]")
    await page.click("#univ .uw-bizw [data-bizeks='rengøring']")
    await shot(page, f"{name}-6d-forretning-handling")
    await page.click("#univ .uw-bizw [type=submit]")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Find forretningsidéer inden for rengøring')", timeout=15000)
    if not split: await page.click("#univBack"); await page.wait_for_selector("#univ .ut")
    await page.fill("#univAsk", "løs: Skal vi købe konkurrenten?"); await page.press("#univAsk", "Enter")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Krigsrum: Skal vi købe konkurrenten?')", timeout=15000)
    if not split: await page.click("#univBack"); await page.wait_for_selector("#univ .ut")
    await page.click("#univ [data-univ=beregn]"); await page.wait_for_timeout(200)

    # 7) Område fra Mere som univers
    await page.click("#univ [data-u=close]")
    await page.evaluate("document.querySelector('#sheet').classList.remove('hidden')"); await page.wait_for_timeout(300)
    await page.evaluate("document.querySelector(`#sheet [data-univcat='Byggeri og bolig']`).click()")
    await page.wait_for_selector("#univ .ut", timeout=10000)
    assert await page.locator("#univ .univ-title b").inner_text() == "Byggeri og bolig"
    assert await page.locator("#univ .ut-tool").count() >= 3
    await shot(page, f"{name}-7-omraade")

    # 8) Nyt univers: skabelon og "Lad Jarvis designe det"
    await page.click("#univ [data-univ=ny]"); await page.wait_for_selector("#univNew")
    await shot(page, f"{name}-8-nyt")
    await page.click("#univ [data-tpl=byg]"); await page.wait_for_selector("#univ .ut")
    assert await page.locator("#univ .univ-title b").inner_text() == "Byggeprojekt"
    assert await page.locator("#univ [data-open=tegning]").count() == 1
    await page.click("#univ [data-univ=ny]"); await page.wait_for_selector("#univNew")
    await page.fill("#univNew [name=tekst]", "Bygge et anneks og finde en håndværker")
    await page.fill("#univNew [name=navn]", "Anneks 2027")
    await page.click("#univ [data-u=design]"); await page.wait_for_selector("#univ .ut", timeout=30000)
    assert await page.locator("#univ .univ-title b").inner_text() == "Anneks 2027"
    got = await page.evaluate("[...document.querySelectorAll('#univ .ut')].map((x) => x.dataset.ref)")
    assert "firmatjek" in got, got
    await page.fill("#univ textarea[data-note]", "Byggestart i april"); await page.wait_for_timeout(600)
    await page.fill("#univAsk", "Hvad skal jeg huske på?"); await page.press("#univAsk", "Enter")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('·  Anneks 2027')", timeout=15000)
    for _ in range(50):
        sent = [x for x in seen if x["last"].startswith("Hvad skal jeg huske på?")]
        if sent: break
        await page.wait_for_timeout(200)
    assert sent and "Note: Byggestart i april" in sent[-1]["last"], seen[-2:]
    assert "Fra universet" not in await page.inner_text("#chat")
    if not split: await page.click("#univBack"); await page.wait_for_selector("#univ .ut")
    await page.fill("#univAsk", "lav en rapport"); await page.press("#univAsk", "Enter")
    for _ in range(50):
        if any("doc_create" in x["last"] and "Anneks 2027" in x["last"] for x in seen): break
        await page.wait_for_timeout(200)
    else: raise AssertionError("rapport blev ikke bestilt")
    if not split: await page.click("#univBack"); await page.wait_for_selector("#univ .ut")
    await shot(page, f"{name}-9-eget")
    await page.click("#univ [data-u=close]")
    assert await page.evaluate("document.querySelectorAll(`#sheet [data-tool^='univ:u']`).length") == 3, "nye universer mangler i Mere"

    # 8b) Forsiden har kortet Universer
    await page.evaluate("import('./app.js').then((m) => m.go('home'))"); await page.wait_for_timeout(600)
    await page.wait_for_selector(".dash-univ", timeout=10000)
    assert await page.locator(".dash-univ").count() >= 3
    await shot(page, f"{name}-8b-forside")
    await page.locator(".dash-univ[data-go='univ:raad']").scroll_into_view_if_needed()
    await page.click(".dash-univ[data-go='univ:raad']"); await page.wait_for_selector("#univ .ut")
    assert await page.locator("#univ .univ-title b").inner_text() == "Jura, tjek og penge"
    await page.click("#univ [data-u=close]")

    # 9) Chatten kender universerne: åbner dem og retter dem
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_timeout(300)
    await send(page, "Fjern moms fra beregnere og gør beton større")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('fjernet: moms')", timeout=20000)
    await send(page, "Åbn beregnere universet")
    await page.wait_for_selector("#univ .ut", timeout=20000)
    assert await page.locator("#univ .univ-title b").inner_text() == "Beregnere"
    assert await page.locator("#univ [data-open=moms]").count() == 0
    assert any(s["univ"] for s in seen if "univers" in s["last"].lower()), seen
    await page.click("#univ [data-u=close]")
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_timeout(300)
    await send(page, "Regn mit anneks ud")
    await page.wait_for_selector("#univ .uw-solve .sv-act", timeout=30000)
    assert await page.locator("#univ .uw-solve .sv-step.ok").count() >= 2
    await page.click("#univ [data-u=close]")
    assert not errs, errs
    print(name, "OK")
    await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        await run(b, "telefon", {"width": 390, "height": 844})
        await run(b, "ipad", {"width": 820, "height": 1180})
        await run(b, "computer", {"width": 1440, "height": 900})
        await b.close()

asyncio.run(main())
