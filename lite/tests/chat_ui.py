"""Browsertest af chatten (Playwright). Appen serveres direkte fra disken via page.route – ingen server –
og AI-serveren er falsk, så testen hverken bruger netværk eller rigtige nøgler.

Kør:  python lite/tests/chat_ui.py [mappe-til-skærmbilleder]
Tjekker: svar streames og vises med tabel/kode/tankegang/forslag, fejl giver "Prøv igen" (og virker),
afkortede svar giver "Fortsæt" (og forlænger samme svar), og der er ingen JavaScript-fejl.
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
ANSWER = ("Her er en **oversigt** over U-værdier ved tilbygning:\n\n| Bygningsdel | Krav (W/m²K) |\n|---|--:|\n| Ydervæg | 0,18 |\n| Tag | 0,12 |\n\n"
          "> Kravene står i BR18.\n\n```js\nconst u = 1 / (rsi + d / lambda + rse); // samlet\n```\n\n1. Tjek isoleringstykkelse\n2. Beregn med værktøjet\n\n"
          "Forslag: Hvad med vinduer? | Beregn U-værdi for min væg | Lav en materialeliste")


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = mimetypes.guess_type(str(f))[0] or "application/octet-stream"
    if f.suffix in (".js", ".mjs"):
        ctype = "text/javascript"
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport, mobile):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block",
                                    user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile" if mobile else None)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")  # login-skærmen springes over
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    state = {"mode": "ok", "calls": 0}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"):                       # hukommelse/læring i baggrunden
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        if body.get("tier") == "fast" and body.get("max_tokens", 0) <= 60:   # automatisk titel
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Hilsen" if "Hej igen" in json.dumps(body, ensure_ascii=False) else "U-værdier ved tilbygning"}]))
        if body.get("tier") == "fast":                                          # resumé af lang samtale
            state["summaries"] = state.get("summaries", 0) + 1
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "- Brugeren spørger om isolering"}]))
        state["calls"] += 1
        if state["mode"] == "busy":
            return await route.fulfill(status=429, headers={"content-type": "application/json", "access-control-allow-origin": "*"},
                                       body=json.dumps({"error": "travl", "code": "busy", "retryAfter": 0}))
        if state["mode"] == "length":
            return await route.fulfill(status=200, headers=h, body=sse([{"think": "Brugeren vil vide noget om tag."}, {"text": "Et sadeltag består af spær, lægter og"},
                                                                        {"done": {"finish": "length", "model": "openai/gpt-oss-120b"}}]))
        if state["mode"] == "long":
            t = "\n\n".join(f"Afsnit {i}: " + "En lang forklaring om tagkonstruktion og isolering. " * 4 for i in range(1, 31)) + "\n\nSIDSTE LINJE.\n\nForslag: A? | B? | C?"
            return await route.fulfill(status=200, headers=h, body=sse([{"text": t}, {"done": {"finish": "stop"}}]))
        if state["mode"] == "wide":
            t = ("Sammenligning af isoleringsmaterialer:\n\n| Materiale | Lambdaværdi | Brandklasse | Pris pr. m² | Bemærkninger |\n|---|---|---|---|---|\n"
                 "| Mineraluld | 0,034 | A1 (ubrændbar) | 45 kr. | Standardløsning til vægge og tag |\n"
                 "| Træfiberisolering | 0,038 | E | 85 kr. | Diffusionsåben, god varmekapacitet |\n"
                 "| Polyurethanskum | 0,022 | E | 140 kr. | Tyndere konstruktion, højere pris |\n\nForslag: Mere? | Pris? | Andet?")
            return await route.fulfill(status=200, headers=h, body=sse([{"text": t}, {"done": {"finish": "stop"}}]))
        if state["mode"] == "cont":
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "tagsten.\n\nForslag: Mere? | Pris? | Tegn det"}, {"done": {"finish": "stop"}}]))
        await route.fulfill(status=200, headers=h, body=sse([{"think": "Brugeren spørger om U-værdier. Jeg giver en tabel."}, {"text": ANSWER},
                                                             {"done": {"finish": "stop", "model": "openai/gpt-oss-120b"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]")
    await page.wait_for_selector("#view > *")          # opstarten er færdig og har vist forsiden
    await page.wait_for_timeout(800)
    # Appen gør noget arbejde ved opstart (sync, forside, velkomst); vent til chatten faktisk står der
    for attempt in range(6):
        await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
        try:
            await page.wait_for_selector("#composer #fnBtn", timeout=5000)
            break
        except Exception:
            if attempt == 5:
                if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-fejl-start.png"))
                raise
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-1-tom.png"))

    # 0) +-menuen viser alle Jarvis' funktioner (ikke kun byggeri), kan søges i og skriver starten på beskeden
    try:
        await page.click("#fnBtn", timeout=8000)
    except Exception:
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-fejl-fn.png"))
        print("VIEW:", await page.evaluate("document.querySelector('#view')?.firstElementChild?.className + ' | ' + document.querySelector('#tabs .on')?.dataset.tab"))
        raise
    await page.wait_for_selector("#fnSheet .fn-list")
    secs = await page.eval_on_selector_all("#fnSheet section .sheet-cat", "els => els.map(e => e.textContent)")
    for need in ["Mail og beskeder", "Firma og økonomi", "Byggeri", "Web, apps og kode"]:
        assert need in secs, f"mangler kategori {need}: {secs}"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-0-funktioner.png"))
    await page.fill("#fnSheet .fn-search", "faktura")
    visible = await page.eval_on_selector_all("#fnSheet [data-fn]:not(.hidden) b", "els => els.map(e => e.textContent)")
    assert "Ny faktura" in visible and "U-værdi" not in visible, visible
    await page.click("#fnSheet [data-fn=invoice_new]")
    assert await page.input_value("#input") == "Lav en faktura til "
    await page.fill("#input", "")

    async def send(text):
        await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)   # forrige svar er helt færdigt
        await page.fill("#input", text)
        await page.evaluate("document.querySelector('#composer').requestSubmit()")

    # 1) Normalt svar
    await send("Hvad er kravene til U-værdi ved tilbygning?")
    await page.wait_for_selector("#chat .followups .starter")
    html = await page.inner_html("#chat")
    for need in ["<table>", "codeblock", "hl-k", "blockquote", "Tankegang", "Beregn U-værdi for min væg"]:
        assert need in html, f"mangler {need}"
    # Tabelværktøjer, hent kode og "Tilpas" på det seneste svar
    for need in ["data-tblcopy", "data-tblcsv", 'data-dlcode="kode.js"', "data-tune"]:
        assert need in html, f"mangler {need}"
    await page.click("#chat .msg.bot:last-of-type [data-tune]")
    assert await page.locator("#chat .tune .tune-chip").count() == 6, "Tilpas viser seks valg"
    await page.wait_for_timeout(400)
    box = await page.locator("#chat .tune .tune-chip").last.bounding_box(); comp = await page.locator("#composer").bounding_box()
    assert box["y"] + box["height"] <= comp["y"] + 2, f"Tilpas-valgene ligger ikke bag skrivefeltet ({box['y'] + box['height']:.0f} > {comp['y']:.0f})"
    assert (await page.locator("#chat .msg.bot:last-of-type [data-tune]").bounding_box())["width"] >= 24, "Tilpas-knappen kan ses og rammes"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"tilpas-{name}.png"))
    await page.click("#chat .msg.bot:last-of-type [data-tune]")
    assert await page.locator("#chat .tune").count() == 0, "Tilpas kan foldes sammen igen"
    # Gem et svar med nålen → oversigten dukker op, og et tryk hopper til svaret
    assert not await page.locator("#olBtn").is_visible(), "ingen oversigt i en kort samtale uden gemte svar"
    await page.locator("#chat .msg.bot [data-mere]").last.click()
    await page.click("#chat .msg.bot:last-of-type [data-keep]")
    await page.wait_for_selector("#olBtn:not(.hidden)")
    await page.click("#olBtn")
    assert await page.locator("#olPanel .ol-item.pin").count() == 1 and await page.locator("#olPanel .ol-item.q").count() == 1
    pb = await page.locator("#olPanel").bounding_box(); vp = page.viewport_size
    assert pb["x"] >= 0 and pb["x"] + pb["width"] <= vp["width"] + 1 and pb["y"] >= 0, f"oversigten er inde på skærmen {pb}"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"oversigt-{name}.png"))
    await page.click("#olPanel .ol-item.pin")
    assert not await page.locator("#olPanel").is_visible()
    assert await page.locator("#chat .msg.bot.found").count() == 1, "det gemte svar markeres"
    await page.click("#chat .msg.bot:last-of-type [data-keep]")
    await page.wait_for_selector("#olBtn.hidden", state="attached")
    # En lang besked fra brugeren foldes sammen (tegnes direkte, uden et AI-kald)
    folded = await page.evaluate("""() => { const u = document.querySelector('#chat .msg.user .utext'); return !!u && !u.classList.contains('clamp') && !document.querySelector('#chat .umore'); }""")
    assert folded, "en kort besked foldes ikke"
    assert "class=\"srcs\"" not in html or "srcbox" in html, "vidensbase-kilder må ikke vises som chips under svaret"
    assert "BR18 § 257" not in await page.inner_text("#chat"), "BR18-noter vises stadig under svaret"
    assert not await page.query_selector("#chat .srcbox"), "vidensbase-kilder vises stadig (kun web-kilder skal vises)"
    assert "Forslag:" not in await page.inner_text("#chat .msg.bot .content")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"{name}-2-svar.png"))
        await page.screenshot(path=str(SHOTS / f"{name}-2-svar-hele.png"), full_page=True)

    # 1a) Samtalen får en rigtig titel, og en halvskrevet besked (kladde) overlever et sideskift
    # ingen bjælke med "ny samtale" i toppen af chatten længere – det ligger i samtalelisten
    assert not await page.query_selector(".chat-bar"), "topbjælken i chatten skal væk"
    await page.wait_for_timeout(300)
    await page.evaluate("document.querySelector('#histBtn').click()")
    await page.wait_for_function("[...document.querySelectorAll('#drawer .dw-item .dw-title')].some(e => e.textContent === 'U-værdier ved tilbygning')")
    await page.evaluate("document.querySelector('#dwClose').click()")
    await page.fill("#input", "Halvskrevet besked")
    await page.evaluate("document.querySelector('#input').dispatchEvent(new Event('input'))")

    # 1b) Åbnes chatten igen fra en anden side, står den ved det seneste svar (ikke i toppen)
    # brug det, man faktisk trykker på: sidemenuen på computer/iPad, ellers docken
    await page.evaluate("""(() => { const vis = (e) => e && e.offsetParent !== null;
      const h = [...document.querySelectorAll('nav.rail [data-tab=home], nav.rail [data-go=home], [data-tab=home]')].find(vis) || document.querySelector('[data-tab=home]'); h.click(); })()""")
    await page.wait_for_timeout(300)
    await page.evaluate("""(() => { const vis = (e) => e && e.offsetParent !== null;
      const c = [...document.querySelectorAll('nav.rail [data-tab=chat], nav.rail [data-go=chat], [data-tab=chat]')].find(vis) || document.querySelector('[data-tab=chat]'); c.click(); })()""")
    await page.wait_for_selector("#input")
    await page.wait_for_timeout(1200)
    assert await page.input_value("#input") == "Halvskrevet besked", "kladden forsvandt"
    await page.fill("#input", "")
    await page.evaluate("document.querySelector('#input').dispatchEvent(new Event('input'))")
    gap = await page.evaluate("document.documentElement.scrollHeight - (window.scrollY + window.innerHeight)")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-2b-genaabnet.png"))
    assert gap < 40, f"chatten åbnede ikke ved bunden (mangler {gap}px)"
    # og det seneste svar står over skrivefeltet – ikke gemt bag det
    hidden = await page.evaluate("""(() => { const last = [...document.querySelectorAll('#chat > *')].pop().getBoundingClientRect();
      const comp = document.querySelector('#composer .composer-box').getBoundingClientRect(); return last.bottom - comp.top; })()""")
    assert hidden <= 0, f"sidste svar er {hidden}px gemt bag skrivefeltet"
    scrollable = await page.evaluate("document.documentElement.scrollHeight > innerHeight + 4")
    assert hidden > -60 or not scrollable, f"for stort tomrum ({-hidden}px) mellem sidste svar og skrivefeltet"

    # 1c) Åbn en TIDLIGERE samtale fra listen: den skal vise det sidste svar – ikke en blank side
    await page.evaluate("document.querySelector('#histBtn').click()")
    await page.wait_for_selector("#dwNew")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-2d-samtaler.png"))
    await page.click("#dwNew")
    await page.wait_for_selector("#composer #fnBtn")
    await send("Hej igen")
    await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)
    await page.wait_for_selector("#chat .followups .starter")
    await page.evaluate("document.querySelector('#histBtn').click()")
    await page.wait_for_selector("#drawer .dw-item[data-id]")
    # søg i samtalerne (også i indholdet) og fastgør via ⋯-menuen
    await page.fill("#dwSearch", "kravene til u-værdi")
    await page.wait_for_selector("#drawer .dw-snip mark")          # resultatet viser uddrag med søgeordet fremhævet
    vis_titles = await page.eval_on_selector_all("#drawer .dw-item[data-id]:not(.hidden) .dw-title", "els => els.map(e => e.textContent)")
    assert vis_titles == ["U-værdier ved tilbygning"], vis_titles
    await page.fill("#dwSearch", "")
    await page.evaluate("document.querySelector('#dwSearch').dispatchEvent(new Event('input'))")
    await page.wait_for_function("!document.querySelector('#drawer .dw-snip mark')")
    await page.evaluate("[...document.querySelectorAll('#drawer .dw-item[data-id]')].find(e => e.textContent.includes('U-værdier')).querySelector('[data-more]').click()")
    await page.click("#dwMenu [data-act=pin]")
    await page.wait_for_function("document.querySelector('#drawer .dw-group')?.textContent === 'Fastgjort'")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-2e-samtaler-fastgjort.png"))
    await page.evaluate("[...document.querySelectorAll('#drawer .dw-item[data-id]')].find(e => e.textContent.includes('U-værdier'))?.click()")
    await page.wait_for_selector("#composer #fnBtn")
    trace = []
    for _ in range(14):
        trace.append(await page.evaluate("""(() => { const msgs = [...document.querySelectorAll('#chat > .msg')]; const last = msgs.pop(); const r = last?.getBoundingClientRect(); const b = document.querySelector('#composer .composer-box')?.getBoundingClientRect();
          return [Math.round(r?.bottom||-1), Math.round(b?.top||-1), Math.round(scrollY), document.documentElement.scrollHeight, document.querySelector('#chat').style.paddingBottom]; })()"""))
        await page.wait_for_timeout(100)
    vis = await page.evaluate("""(() => { const msgs = [...document.querySelectorAll('#chat > .msg')]; const last = msgs.pop(); if (!last) return 'ingen beskeder';
        const r = last.getBoundingClientRect(), box = document.querySelector('#composer .composer-box').getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), boxTop: Math.round(box.top), h: innerHeight, scrollY: Math.round(scrollY), docH: document.documentElement.scrollHeight }; })()""")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-2c-tidligere.png"))
    assert isinstance(vis, dict) and vis["bottom"] > 120 and vis["bottom"] <= vis["boxTop"] + 2, f"tidligere samtale åbnede ikke ved sidste svar: {vis}"

    # 2) Travl server → fejlkort med "Prøv igen", som virker
    state["mode"] = "busy"
    await send("Prøv en gang til")
    await page.wait_for_selector("#chat .errcard [data-retry]", timeout=15000)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-3-fejl.png"))
    state["mode"] = "ok"
    await page.click("#chat .errcard [data-retry]")
    await page.wait_for_function("document.querySelectorAll('#chat .errcard').length === 0 && document.querySelectorAll('#chat .followups').length === 1")

    # 3) Afkortet svar → "Fortsæt" forlænger samme svar
    state["mode"] = "length"
    await send("Hvad består et sadeltag af?")
    await page.wait_for_selector("#chat .contcard [data-continue]")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-4-afkortet.png"))
    state["mode"] = "cont"
    await page.click("#chat .contcard [data-continue]")
    # vent til fortsættelsen er skrevet færdig (kortet forsvinder allerede når den starter)
    await page.wait_for_function("!document.querySelector('#chat .contcard') && (document.querySelector('#chat .msg.bot:last-of-type .content')?.innerText || '').includes('tagsten.')")
    last = await page.inner_text("#chat .msg.bot:last-of-type .content")
    assert "lægter og tagsten." in last, last

    # 4) Bred tabel: ord deles ikke bogstav for bogstav, og spørgsmålet lægges øverst, mens svaret skrives
    state["mode"] = "wide"
    await send("Sammenlign isoleringsmaterialer i en tabel")
    try:
        await page.wait_for_selector("#chat .msg.bot.live", state="attached", timeout=15000)
    except Exception:
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-fejl-live.png"))
        print("DBG", await page.evaluate("[document.querySelectorAll('#chat .msg').length, document.querySelector('#toast')?.textContent, document.querySelector('#sendBtn')?.className, [...document.querySelectorAll('#chat .msg.user')].pop()?.textContent]"))
        raise
    seq = []
    for _ in range(25):
        seq.append(await page.evaluate("[document.querySelectorAll('#chat .msg.bot.live').length, document.querySelectorAll('#chat .fresh').length, (document.querySelector('#chat .msg.bot.live .content')?.textContent||'').length]"))
        await page.wait_for_timeout(120)
    assert any(x[1] > 0 for x in seq), f"nye ord toner ikke frem: {seq}"
    lens = [x[2] for x in seq]
    assert max(b - a for a, b in zip(lens, lens[1:])) < 200, f"teksten springer frem i store bidder: {lens}"
    early = await page.evaluate("(document.querySelector('#chat .msg.bot.live .content')?.textContent || '').length")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-4b-skriver.png"))
    await page.wait_for_selector("#chat .followups .starter", timeout=20000)
    full = await page.evaluate("document.querySelector('#chat .msg.bot:last-of-type .content').textContent.length")
    assert early < full, f"svaret kom ikke i jævnt tempo ({early} af {full} tegn med det samme)"
    wb = await page.evaluate("getComputedStyle(document.querySelector('#chat .content td')).wordBreak + '/' + getComputedStyle(document.querySelector('#chat .content td')).overflowWrap")
    assert wb == "normal/normal", wb
    broken = await page.evaluate("""[...document.querySelectorAll('#chat .content td, #chat .content th')].filter(td => {
        const r = document.createRange(); r.selectNodeContents(td); const rects = [...r.getClientRects()];
        return td.textContent.trim().split(/\\s+/).length === 1 && new Set(rects.map(x => Math.round(x.top))).size > 1; }).map(td => td.textContent)""")
    assert not broken, f"ord delt over flere linjer: {broken}"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-5-tabel.png"))

    # 5) Nye beregnere: formular på "Alle beregnere" regner med det samme
    await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)
    await page.evaluate("document.querySelector('[data-tab=menu]')?.click()")
    await page.evaluate("document.querySelector('#sheet [data-tool=build]')?.click() || document.querySelector('[data-tool=build]')?.click()")
    await page.wait_for_selector("#seg [data-k=beton]", timeout=10000)
    await page.click("#seg [data-k=beton]")
    await page.wait_for_function("document.querySelector('#fRes')?.textContent.includes('m³')")
    await page.fill("#tool [data-k=tykkelse_m]", "0,2")
    await page.wait_for_function("document.querySelector('#fRes').textContent.includes('4,8 m³')")
    await page.click("#seg [data-k=laan]")
    await page.wait_for_function("document.querySelector('#fRes')?.textContent.includes('4.774')")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-6-beregner.png"))

    # 6) Lang samtale + appen åbnes forfra direkte i chatten (som når man kommer ind på iPad/computer): start ved sidste svar
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("#view > *"); await page.wait_for_timeout(800)
    await page.evaluate("document.querySelector('[data-tab=chat]').click()")
    await page.wait_for_selector("#composer #fnBtn")
    state["mode"] = "long"
    await send("Forklar det hele grundigt")
    try:
        await page.wait_for_function("document.querySelector('#chat .msg.bot:last-of-type .content')?.textContent.includes('SIDSTE LINJE') && !document.querySelector('#sendBtn.stop')", timeout=60000)
    except Exception:
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-fejl-lang.png"))
        print("DBG", state, await page.evaluate("[document.querySelectorAll('#chat .msg').length, document.querySelector('#sendBtn')?.className, (document.querySelector('#chat .msg.bot:last-of-type .content')?.textContent||'').slice(-80), document.querySelector('#toast')?.textContent]"))
        raise
    await page.reload()
    await page.wait_for_selector("#view > *"); await page.wait_for_timeout(800)
    await page.evaluate("document.querySelector('[data-tab=chat]').click()")
    await page.wait_for_selector("#composer #fnBtn")
    await page.wait_for_timeout(3000)
    pos = await page.evaluate("""(() => { const all = [...document.querySelectorAll('#chat .msg .content')]; const last = all.pop(); const r = last.getBoundingClientRect();
        const box = document.querySelector('#composer .composer-box').getBoundingClientRect(); return { bottom: Math.round(r.bottom), boxTop: Math.round(box.top), y: Math.round(scrollY), max: document.documentElement.scrollHeight - innerHeight }; })()""")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-7-lang.png"))
    assert pos["y"] >= pos["max"] - 40, f"lang samtale åbnede ikke i bunden: {pos}"
    # noget, der indlæses SENT (billede, tegning, sagskort) skubber ikke sidste svar op over kanten.
    # Safari (iPad/Mac) har ingen "scroll anchoring" som Chrome – slå det fra, så testen opfører sig som Safari.
    await page.add_style_tag(content="* { overflow-anchor: none !important; }")
    await page.wait_for_timeout(1500)
    await page.evaluate("(() => { const d = document.createElement('div'); d.style.height = '600px'; d.className = 'sent-indhold'; document.querySelector('#chat .msg').appendChild(d); })()")
    await page.wait_for_timeout(500)
    late = await page.evaluate("[Math.round(scrollY), document.documentElement.scrollHeight - innerHeight]")
    assert late[0] >= late[1] - 40, f"sent indlæst indhold skubbede chatten væk fra bunden: {late}"

    # iPad (Safari, set i rapporterne 26/12): lige når chatten åbner, melder Safari skrivefeltet en hel skærmhøjde for højt oppe.
    # Før gav det 1.400 px tomt under sidste svar, altså en blank side. Nu skal sidste svar stå lige over skrivefeltet alligevel.
    await page.evaluate("""() => { const org = Element.prototype.getBoundingClientRect; window.__skaev = true;
        Element.prototype.getBoundingClientRect = function () { const r = org.call(this); return window.__skaev && this.closest?.('#composer') ? new DOMRect(r.x, r.y - innerHeight, r.width, r.height) : r; }; }""")
    await page.evaluate("import('./app.js').then((m) => m.go('home'))"); await page.wait_for_timeout(500)
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_timeout(1800)
    await page.evaluate("window.__skaev = false"); await page.wait_for_timeout(300)
    blank = await page.evaluate("""(() => { const m = [...document.querySelectorAll('#chat .msg')].at(-1).getBoundingClientRect(); return Math.round(document.querySelector('#composer .composer-box').getBoundingClientRect().top - m.bottom); })()""")
    print(name, "luft mellem sidste svar og skrivefelt:", blank)
    assert 0 <= blank <= 60, f"sidste svar skal stå lige over skrivefeltet, ikke {blank} px væk"

    # intet ligger oven på skrivefeltet eller svarene: docken (med tale-knappen) og "Tal"-knappen på computer
    geo = await page.evaluate("""(() => { const box = document.querySelector('#composer .composer-box').getBoundingClientRect();
        const vis = (e) => e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
        const dock = document.querySelector('.dock'); const parts = vis(dock) ? [...dock.querySelectorAll('*')].map((e) => e.getBoundingClientRect()).filter((b) => b.width) : [];
        const fab = document.getElementById('talkFab');
        return { boxBottom: Math.round(box.bottom), dockTop: parts.length ? Math.round(Math.min(...parts.map((b) => b.top))) : null, fab: vis(fab) }; })()""")
    print(name, geo)
    assert geo["dockTop"] is None or geo["dockTop"] >= geo["boxBottom"] - 1, f"docken dækker skrivefeltet: {geo}"
    assert not geo["fab"], "Tal-knappen må ikke ligge oven på chatten (skrivefeltet har sin egen mikrofon)"

    assert not errors, errors
    print(f"{name}: OK ({state['calls']} chatkald)")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        import os
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await run(browser, "computer", {"width": 1280, "height": 860}, False)
        await run(browser, "ipad", {"width": 820, "height": 1180}, False)
        await run(browser, "storskaerm", {"width": 1600, "height": 1000}, False)
        await browser.close()


asyncio.run(main())
