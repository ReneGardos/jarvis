"""Browsertest af Studio (træk og slip + chat der bygger siden) og Firma (flere firmaer + menu fra venstre).
Appen serveres fra disken via page.route, og AI-serveren er falsk – ingen netværk, ingen nøgler.

Kør:  python lite/tests/studio_firma_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
STUDIO = json.dumps({"reply": "Jeg har bygget et salgsoverblik med nøgletal, en graf og en tjekliste.", "title": "Salgsoverblik", "blocks": [
    {"type": "heading", "text": "Salgsoverblik", "sub": "December"},
    {"type": "stats", "items": ["Tilbud ude|4", "Vundet|2", "Pipeline|86.000 kr"]},
    {"type": "chart", "kind": "bar", "unit": "kr", "items": ["Sep|12000", "Okt|18000", "Nov|15000", "Dec|21000"], "w": "half", "title": "Omsætning"},
    {"type": "checklist", "items": ["[ ] Ring til Byg ApS", "[x] Send tilbud"], "w": "half", "title": "Næste skridt"},
]}, ensure_ascii=False)


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport, mobile):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block", has_touch=mobile,
                                    user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile" if mobile else None)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")  # login-skærmen springes over
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    calls = {"studio": 0}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        sysmsg = (body.get("messages") or [{}])[0].get("content", "")
        if "arbejder sammen med brugeren på en side" in sysmsg:
            calls["studio"] += 1
            parts = [STUDIO[i:i + 60] for i in range(0, len(STUDIO), 60)]   # streames i stykker
            return await route.fulfill(status=200, headers=h, body=sse([{"text": p} for p in parts] + [{"done": {"finish": "stop"}}]))
        return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]")
    go = lambda t: page.evaluate(f"import('./app.js').then((m) => m.go('{t}'))")
    shot = lambda n: page.screenshot(path=str(SHOTS / f"{name}-{n}.png")) if SHOTS else asyncio.sleep(0)

    # ---------------- Firma ----------------
    await go("firma")
    await page.wait_for_selector(".firm")
    await page.wait_for_timeout(500)
    if mobile:
        assert await page.evaluate("document.querySelector('.firm-drawer').getBoundingClientRect().right <= 1"), "menuen skal være skjult på telefon"
        await page.click("#fmMenu")
        await page.wait_for_timeout(350)
    assert await page.evaluate("document.querySelector('.firm-drawer').getBoundingClientRect().left >= -1"), "menuen viser firmaerne"
    await shot("1-firma-menu")
    await page.click("[data-sub=new]")
    await page.wait_for_selector("#nfSave")
    await page.fill('[data-f="navn"]', "Rasmus Byg")
    await page.fill('[data-f="branche"]', "Tømrer")
    await page.dispatch_event('[data-f="branche"]', "change")
    await page.click('[data-color="#38D4FF"]')
    await page.click("#nfSave")
    await page.wait_for_function("document.querySelector('.firm-nm b')?.textContent === 'Rasmus Byg'")
    # nyt firma: ingen ugeplan (tømrer), men tilbud og udgifter
    if mobile: await page.click("#fmMenu"); await page.wait_for_timeout(300)
    assert await page.locator("#fmDrawer [data-sub=quotes]").count() == 1
    assert await page.locator("#fmDrawer [data-sub=week]").count() == 0
    await page.click("#fmDrawer [data-sub=customers]")
    await page.fill('.card [data-f="navn"]', "Hansen Tag")
    await page.fill('.card [data-f="email"]', "hansen@tag.dk")
    await page.click("#bizAdd")
    await page.wait_for_selector("text=Hansen Tag")
    # tilbud → faktura
    if mobile: await page.click("#fmMenu"); await page.wait_for_timeout(300)
    await page.click("#fmDrawer [data-sub=quotes]")
    await page.select_option("#qKunde", label="Hansen Tag")
    await page.fill("#qTitel", "Nyt tag på carport")
    await page.fill('#qLines [data-k="tekst"]', "Tagarbejde")
    await page.fill('#qLines [data-k="pris"]', "18000")
    await page.click("#qSave")
    await page.wait_for_selector("[data-qinv]")
    await page.click("[data-qinv]")
    await page.wait_for_selector("text=faktura #1001")
    # udgift
    if mobile: await page.click("#fmMenu"); await page.wait_for_timeout(300)
    await page.click("#fmDrawer [data-sub=expenses]")
    await page.fill('[data-f="tekst"]', "Tagpap")
    await page.fill('[data-f="beloeb"]', "2500")
    await page.click("#exAdd")
    await page.wait_for_selector("text=Tagpap")
    # overblik
    if mobile: await page.click("#fmMenu"); await page.wait_for_timeout(300)
    await page.click("#fmDrawer [data-sub=dash]")
    await page.wait_for_selector(".firm-kpis .fk")
    await page.wait_for_timeout(700)
    await shot("2-firma-overblik")
    # skift tilbage: hovedfirmaet ser ikke den nye kunde
    if mobile: await page.click("#fmMenu"); await page.wait_for_timeout(300)
    await page.click("#fmDrawer .fd-firm:not(.on)")
    await page.wait_for_function("document.querySelector('.firm-nm b')?.textContent !== 'Rasmus Byg'")
    if mobile: await page.click("#fmMenu"); await page.wait_for_timeout(300)
    await page.click("#fmDrawer [data-sub=customers]")
    assert await page.locator("text=Hansen Tag").count() == 0, "kunden hører til det andet firma"
    data = await page.evaluate("import('./core.js').then(({state}) => ({ n: state.business.companies.length, tagged: state.business.customers.filter((c) => c.firma).length, quotes: state.business.quotes.length }))")
    assert data == {"n": 2, "tagged": 1, "quotes": 1}, data
    # stryg fra venstre kant åbner menuen (telefon)
    if mobile:
        await page.mouse.move(5, 400); await page.mouse.down(); await page.mouse.move(120, 405, steps=6); await page.mouse.up()
        await page.wait_for_timeout(350)
        assert await page.evaluate("!!document.querySelector('.firm.drawer-open')"), "stryg åbner menuen"
        await page.click("#fmScrim", position={"x": viewport["width"] - 20, "y": 300})
        await page.wait_for_timeout(300)

    # side over firmaet med live-blokke
    if mobile: await page.click("#fmMenu"); await page.wait_for_timeout(300)
    await page.click("[data-quick=page]")
    await page.wait_for_selector("#studio.in .live-tag")
    assert await page.locator("#stGrid .t-live").count() >= 5
    await page.wait_for_timeout(800)
    await shot("3-firma-side-live")
    await page.click("#stClose")
    await page.wait_for_timeout(300)

    # ---------------- Studio: ny side, træk og slip, chat ----------------
    await go("pages")
    await page.click("#pgBlank")
    await page.wait_for_selector("#studio.in.pal-on .pal-tile")
    await page.wait_for_selector(".studio-empty")
    await shot("4-ny-side")
    # Træk "Nøgletal" fra paletten ind på siden
    tile = page.locator('.pal-tile[data-add="stats"]')
    await tile.scroll_into_view_if_needed()
    tb = await tile.bounding_box(); gb = await page.locator("#stBody").bounding_box()
    await page.mouse.move(tb["x"] + 20, tb["y"] + tb["height"] / 2)
    await page.mouse.down()
    await page.mouse.move(gb["x"] + gb["width"] / 2, gb["y"] + 60, steps=12)
    await page.wait_for_selector(".pal-ghost")
    await page.mouse.up()
    await page.wait_for_selector('#stGrid .blk.t-stats')
    await page.keyboard.press("Escape") if False else None
    # Tryk på "Overskrift" lægger den nederst (og åbner redigering); træk den så op over nøgletallene
    await page.locator('.pal-tile[data-add="heading"]').click()
    await page.wait_for_selector("#stGrid .blk.t-heading .blk-edit")
    await page.fill("#stGrid .blk.t-heading textarea", "Min side | lavet med træk og slip")
    await page.click("#stGrid .blk.t-heading .blk-edit button[type=submit]")
    await page.wait_for_selector("#stGrid .blk.t-heading .hd-t")
    order = await page.evaluate("[...document.querySelectorAll('#stGrid > .blk')].map((b) => b.classList[1])")
    assert order == ["t-stats", "t-heading"], order
    g = await page.locator("#stGrid .blk.t-heading .blk-grip").bounding_box(); s = await page.locator("#stGrid .blk.t-stats").bounding_box()
    await page.mouse.move(g["x"] + 5, g["y"] + 5); await page.mouse.down()
    await page.mouse.move(s["x"] + 30, s["y"] + 8, steps=12); await page.mouse.up()
    await page.wait_for_timeout(450)
    order = await page.evaluate("[...document.querySelectorAll('#stGrid > .blk')].map((b) => b.classList[1])")
    assert order == ["t-heading", "t-stats"], order
    # Fortryd flytningen og gør det igen
    await page.click("#stUndo")
    order = await page.evaluate("[...document.querySelectorAll('#stGrid > .blk')].map((b) => b.classList[1])")
    assert order == ["t-stats", "t-heading"], f"fortryd: {order}"
    await shot("5-traek-og-slip")

    # Chat: Jarvis bygger siden live
    await page.fill("#stAskIn", "Lav et salgsoverblik med nøgletal, en graf og en tjekliste")
    await page.press("#stAskIn", "Enter")
    await page.wait_for_selector("#stThread .st-msg.ai .st-chg", timeout=15000)
    assert calls["studio"] == 1
    txt = await page.inner_text("#stThread")
    assert "salgsoverblik" in txt.lower(), txt
    types = await page.evaluate("[...document.querySelectorAll('#stGrid > .blk')].map((b) => b.classList[1])")
    assert types == ["t-heading", "t-stats", "t-chart", "t-checklist"], types
    title = await page.inner_text("#stTitle")
    assert title == "Salgsoverblik", title
    await page.wait_for_timeout(900)
    await shot("6-chat-bygget")
    # Fortryd Jarvis' ændring
    await page.click("#stUndo")
    types = await page.evaluate("[...document.querySelectorAll('#stGrid > .blk')].map((b) => b.classList[1])")
    assert types == ["t-stats", "t-heading"], f"fortryd chat: {types}"
    saved = await page.evaluate("import('./core.js').then(({state}) => state.settings.customPages.at(-1).chat.length)")
    assert saved == 2, saved

    assert not errors, errors
    print(f"{name}: OK")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(browser, "computer", {"width": 1366, "height": 900}, False)
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await browser.close()


asyncio.run(main())
