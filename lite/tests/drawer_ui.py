"""Browsertest: samtalemenuen og projekterne på iPad, telefon og computer.

Uddrag, filter, søgning, omdøb, gem som tekst, vælg flere → slet → fortryd, arkiv, om samtalen med resumé,
opret projekt (type, viden, forslag til samtaler), projektsiden, ret og slet projekt med fortryd, lås menuen fast.

Kør:  python lite/tests/drawer_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, os, sys, time
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from sync_chat_ui import serve, BASE, API, IPAD_UA  # noqa: E402

SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""
NOW = int(time.time() * 1000)
M = lambda role, content, ago: {"role": role, "content": content, "ts": NOW - ago}
CONVS = [
    {"id": "c1", "title": "Tilbygning i Viborg", "agent": "konstruktor", "createdAt": NOW - 9e6, "messages": [
        M("user", "Hvad er kravene til U-værdi i en tilbygning på Skovvej 2?", 9e6), M("assistant", "Ydervægge skal højst have U-værdi 0,15 W/m²K.", 8.9e6),
        M("assistant", '{"tool":"adresse","q":"Viborg"}', 8.8e6)]},
    {"id": "c2", "title": "Hjemmeside til firmaet", "agent": "developer", "createdAt": NOW - 2e8, "messages": [
        M("user", "Lav en forside", 2e8), M("assistant", "Her er forsiden med kontaktformular.", 1.9e8)]},
    {"id": "c3", "title": "Ugeplan", "agent": "konstruktor", "createdAt": NOW - 4e8, "messages": [
        M("user", "Lav min ugeplan", 4e8), M("assistant", "| Dag | Opgave |\n|---|---|\n| Man | Tag |", 3.9e8)]},
    {"id": "c4", "title": "Tagrenovering", "agent": "konstruktor", "createdAt": NOW - 5e8, "messages": [M("user", "Pris på nyt tag på Skovvej 2?", 5e8), M("assistant", "Ca. 1.200 kr. pr. m².", 4.9e8)]},
]


async def run(b, name, vp, touch):
    ctx = await b.new_context(viewport=vp, has_touch=touch, user_agent=IPAD_UA, service_workers="block", accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}
    server = {"conversations": {"rev": 1, "data": json.loads(json.dumps(CONVS))}}

    async def api(route):
        req = route.request
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        u = urlsplit(req.url).path
        if u.startswith("/api/sync/"):
            n = u.rsplit("/", 1)[1]; doc = server.setdefault(n, {"rev": 0, "data": []})
            if req.method == "PUT":
                bd = json.loads(req.post_data or "{}")
                if bd.get("base_rev") != doc["rev"]:
                    return await route.fulfill(status=409, headers=h, body=json.dumps(doc))
                doc["rev"] += 1; doc["data"] = bd.get("data") or []
                return await route.fulfill(status=200, headers=h, body=json.dumps({"rev": doc["rev"]}))
            return await route.fulfill(status=200, headers=h, body=json.dumps(doc))
        if u in ("/api/auth/me", "/api/me"):
            return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "r@x", "role": "super_admin"}))
        return await route.fulfill(status=200, headers=h, body=json.dumps({"items": []}))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    bodies = []

    async def ai(route):
        bodies.append(json.loads(route.request.post_data or "{}"))
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"},
                            body=f'data: {json.dumps({"text": "Adresse: Skovvej 99" + chr(10) + "Bygherre: Hansen" + chr(10) + "Frist: ikke oplyst"})}\n\ndata: [DONE]\n\n' if "udfylder oplysningerne" in (route.request.post_data or "") else 'data: {"text":"Her er det, kort sagt: tre rater."}\n\ndata: {"done":{"finish":"stop"}}\n\ndata: [DONE]\n\n')
    await page.route("**/api/chat", ai)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("#view > *", timeout=20000); await page.wait_for_timeout(800)
    await page.evaluate("import('./app.js').then((m) => m.syncNow())"); await page.wait_for_timeout(1000)
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_timeout(600)

    async def open_menu():
        await page.evaluate("document.getElementById('histBtn').click()")
        await page.wait_for_selector("#drawer:not(.hidden)")

    async def open_dw():
        await page.evaluate("document.getElementById('histBtn').click()")
        await page.wait_for_selector("#drawer:not(.hidden) .dw-item[data-id]")

    await open_dw()
    w = await page.evaluate("document.getElementById('drawer').getBoundingClientRect().width")
    assert (w >= 370) if vp["width"] >= 768 else (w <= vp["width"] * 0.92), f"bredde {w}"
    snip = await page.inner_text("#drawer .dw-item[data-id='c1'] .dw-snip")
    assert "U-værdi 0,15" in snip and "tool" not in snip, f"uddrag skal være seneste rigtige svar, ikke værktøjs-JSON: {snip}"
    assert "---" not in await page.inner_text("#drawer .dw-item[data-id='c3'] .dw-snip")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-liste.png")

    # filter efter assistent
    await page.click("#drawer [data-filter='developer']")
    ids = await page.eval_on_selector_all("#drawer .dw-item[data-id]", "els => els.map((e) => e.dataset.id)")
    assert ids == ["c2"], ids
    await page.click("#drawer [data-filter='']")

    # søgning i indholdet med uddrag
    await page.fill("#dwSearch", "1.200")
    await page.wait_for_selector("#drawer .dw-snip mark")
    ids = await page.eval_on_selector_all("#drawer .dw-item[data-id]", "els => els.map((e) => e.dataset.id)")
    assert ids == ["c4"], ids
    assert "1 samtale" in await page.inner_text("#drawer .dw-group")
    await page.click("#dwClear")
    await page.wait_for_function("document.querySelectorAll('#drawer .dw-item[data-id]').length === 4")

    # omdøb direkte i rækken
    await page.click("#drawer .dw-item[data-id='c4'] [data-more]")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-menu.png")
    await page.click("#dwMenu [data-act=rename]")
    await page.fill("#drawer .dw-rename", "Nyt tag på huset")
    await page.press("#drawer .dw-rename", "Enter")
    await page.wait_for_function("document.querySelector(\"#drawer .dw-item[data-id='c4'] .dw-title\")?.textContent === 'Nyt tag på huset'")

    # gem som tekst
    await page.click("#drawer .dw-item[data-id='c2'] [data-more]")
    async with page.expect_download() as dl:
        await page.click("#dwMenu [data-act=export]")
    d = await dl.value
    assert d.suggested_filename.endswith(".md"), d.suggested_filename
    txt = open(await d.path(), encoding="utf-8").read()
    assert "# Hjemmeside til firmaet" in txt and "kontaktformular" in txt

    # Vælg → slet to → Fortryd
    await page.click("#dwSel")
    await page.click("#drawer .dw-item[data-id='c2']"); await page.click("#drawer .dw-item[data-id='c3']")
    assert "2 valgt" in await page.inner_text("#drawer .dw-selbar")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-vaelg.png")
    await page.click("#drawer [data-bulk=del]")
    await page.wait_for_selector("#dwUndo:not(.hidden)")
    count = "import('./core.js').then((c) => c.state.conversations.filter((x) => x.messages?.length).length)"
    assert await page.evaluate(count) == 2
    await page.click("#dwUndo button")
    await page.wait_for_function("document.querySelectorAll('#drawer .dw-item[data-id]').length === 4")
    assert await page.evaluate("JSON.parse(localStorage.getItem('jarvis_conv_deleted') || '{}')") == {}, "fortrudte samtaler må ikke slettes ved næste synkronisering"

    # arkivér → Arkiv-fanen → hent frem
    await page.click("#drawer .dw-item[data-id='c3'] [data-more]"); await page.click("#dwMenu [data-act=arch]")
    await page.wait_for_function("document.querySelectorAll('#drawer .dw-item[data-id]').length === 3")
    await page.click("#drawer [data-tab2=arkiv]")
    await page.click("#drawer .dw-item[data-id='c3'] [data-more]"); await page.click("#dwMenu [data-act=arch]")
    await page.wait_for_function("document.querySelectorAll('#drawer .dw-item[data-id]').length === 4")

    # om samtalen med resumé
    await page.click("#drawer .dw-item[data-id='c1'] [data-more]"); await page.click("#dwMenu [data-act=info]")
    assert "1 fra dig" in await page.inner_text("#drawer .dw-info")
    await page.click("#inSum"); await page.wait_for_function("document.querySelector('.in-sum')?.innerText.includes('kort sagt')")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-info.png")
    await page.click("#dwBack")

    # Jarvis ser selv, at to samtaler handler om samme adresse; et tryk giver en udfyldt formular. "Nej tak" huskes
    assert "2 samtaler om Skovvej 2" in await page.inner_text("#drawer .dw-tip")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-forslag.png")
    await page.click("#dwTipYes")
    assert await page.input_value("#pfName") == "Skovvej 2" and "Adresse: Skovvej 2" in await page.input_value("#pfBrief")
    assert await page.locator("#pfChats input:checked").count() == 2
    await page.click("#pfFill button"); await page.wait_for_function("document.querySelector('#pfBrief').value.includes('Bygherre: Hansen')")
    v = await page.input_value("#pfBrief"); assert "Skovvej 99" not in v and "ikke oplyst" not in v, v
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-udfyldt.png")
    await page.click("#dwBack"); await page.click("#dwBack") if await page.query_selector("#dwBack") else None
    await page.click("#dwTipNo"); assert not await page.query_selector("#drawer .dw-tip")

    # tom projektfane → vælg type → formular
    await page.click("#drawer [data-tab2=projekter]")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-projekter-tom.png")
    await page.click("#drawer [data-start=byggesag]")
    assert "Bygherre:" in await page.input_value("#pfBrief")
    await page.click("#dwForm [type=submit]"); await page.wait_for_selector("#pfErr:not(.hidden)")      # navn mangler
    await page.fill("#pfName", "Viborg tilbygning")
    await page.wait_for_selector("#pfChats input[value=c1]")                                             # foreslår den samtale, der passer
    await page.check("#pfChats input[value=c1]")
    await page.fill("#pfBrief", "Adresse: Skovvej 2, Viborg\nBygherre: \nBudget: 400.000 kr.")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-nyt-projekt.png")
    await page.click("#dwForm [type=submit]")
    await page.wait_for_selector(".pj h1")
    f = await page.evaluate("import('./core.js').then((c) => ({ f: c.state.folders[0], n: c.state.conversations.filter((x) => x.folder === c.state.folders[0].id).map((x) => x.id) }))")
    assert f["n"] == ["c1"] and f["f"]["type"] == "byggesag" and f["f"]["agent"] == "konstruktor", f
    assert f["f"]["instructions"] == "Adresse: Skovvej 2, Viborg\nBudget: 400.000 kr.", f
    await page.set_input_files("#pvFile", {"name": "aftale.txt", "mimeType": "text/plain", "buffer": "Betaling sker i tre rater.".encode()})
    await page.wait_for_function("document.querySelector('#pvFiles')?.innerText.includes('aftale.txt')")
    await page.fill("#pjT", "Bestil vinduer"); await page.press("#pjT", "Enter")
    await page.fill("#pjT", "Ring til Hansen"); await page.press("#pjT", "Enter")
    await page.click("#pjTodo li:first-child input"); await page.wait_for_selector("#pjTodo li.done")
    assert await page.inner_text("#pjN") == "1"
    if SHOTS: await page.wait_for_timeout(3200); await page.screenshot(path=f"{SHOTS}/dw3-{name}-projektside.png")

    # projektets viden og filer når frem til AI'en i en ny samtale
    await page.fill("#pjQ", "Hvordan er aftalen om betaling?"); await page.click("#pvNewChat")
    await page.wait_for_function("document.querySelector('.pj-sva')?.innerText.includes('kort sagt')", timeout=20000)      # svaret står på projektsiden …
    await page.click("#pjSvarChat"); await page.wait_for_function("document.querySelector('#chat')?.innerText.includes('kort sagt')", timeout=20000)      # … og følger med over i chatten
    big = next(b for b in reversed(bodies) if "Hvordan er aftalen" in json.dumps(b, ensure_ascii=False) and "Skovvej 2" in json.dumps(b, ensure_ascii=False))
    big = json.dumps(big, ensure_ascii=False); assert "tre rater" in big and "Bestil vinduer" in big and "Ring til Hansen" not in big

    # projektet i menuen: fold ud, ret, slet med fortryd
    await open_menu(); await page.click("#drawer [data-tab2=projekter]")
    if not await page.query_selector(".dw-proj.open"): await page.click("#drawer [data-exp]")
    assert await page.locator(".dw-inproj .dw-item").count() == 2
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-projekter.png")
    await page.click("#drawer [data-pmore]"); await page.click("#dwMenu [data-act=edit]")
    await page.click("#dwForm .pf-more summary"); await page.click("#dwForm [data-color=mos]"); await page.click("#pfDel")
    await page.wait_for_selector("#dwUndo:not(.hidden)")
    assert await page.evaluate("import('./core.js').then((c) => c.state.folders.length)") == 0
    assert await page.evaluate(count) == 5, "samtalerne skal overleve, at projektet slettes"
    await page.click("#dwUndo button")
    assert await page.evaluate("import('./core.js').then((c) => [c.state.folders.length, c.state.conversations.filter((x) => x.folder).length, c.state.knowledge.filter((k) => k.folder).length])") == [1, 2, 1]
    await page.click("#drawer [data-tab2=chats]")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-liste.png")

    # lås fast (iPad på tværs og computer): skrivefelt og chat ligger ved siden af menuen, og den bliver, når man skifter samtale
    if vp["width"] >= 1024:
        await page.click("#dwDock"); await page.wait_for_selector("body.dw-dock")
        await page.click("#drawer .dw-item[data-id='c4']"); await page.wait_for_timeout(500)
        g = await page.evaluate("""(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { d: r('#drawer').right, c: r('#composer .composer-box').left, m: r('#chat').left, right: r('#composer .composer-box').right, w: innerWidth, open: !document.querySelector('#drawer').classList.contains('hidden'), scroll: document.documentElement.scrollWidth }; })()""")
        assert g["open"] and g["c"] >= g["d"] and g["m"] >= g["d"] and g["right"] <= g["w"] and g["scroll"] <= g["w"], g
        if SHOTS: await page.screenshot(path=f"{SHOTS}/dw3-{name}-laast.png")
        if vp["width"] < 1366:                                   # menuen dækker hovedmenuen her, så den har selv vej til alle funktioner og Hjem
            await page.click("#dwMere"); await page.wait_for_selector("#sheet:not(.hidden)")
            await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.evaluate("document.getElementById('sheet').classList.add('hidden')")
            await page.click("#dwHome")
        else:
            await page.evaluate("import('./app.js').then((m) => m.go('home'))")
        await page.wait_for_selector("#drawer.hidden", state="attached")
        await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#drawer:not(.hidden)")
        await page.click("#dwDock"); await page.wait_for_selector("#drawer.hidden", state="attached")
        assert not await page.evaluate("document.body.classList.contains('dw-dock')")
        await open_menu()

    # Escape lukker menuen
    await page.keyboard.press("Escape")
    await page.wait_for_selector("#drawer.hidden", state="attached")
    assert not errors, errors
    print(f"{name}: OK")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(b, "ipad", {"width": 1024, "height": 1366}, True)
        await run(b, "telefon", {"width": 390, "height": 844}, True)
        await run(b, "computer", {"width": 1440, "height": 900}, False)
        await b.close()
    print("drawer_ui: OK")


asyncio.run(main())
