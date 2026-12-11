"""Browsertest: appen genindlæses midt i et svar (telefon + computer).

1) Intet nået frem → efter genindlæsning står brugerens besked der stadig, og svaret viser "Svaret blev afbrudt …"
   med Prøv igen (som virker) – ikke en tom boble.
2) Noget af svaret var gemt → teksten står der stadig med "Svaret blev afbrudt." og Fortsæt (som forlænger samme svar).

Kør:  python lite/tests/chatreload_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport):
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"mode": "hang", "calls": 0}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        if body.get("tier") == "fast":
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Tilbud"}]))
        st["calls"] += 1
        if st["mode"] == "hang":
            return                                    # udbyderen svarer aldrig → appen står og venter
        if st["mode"] == "cont":
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "og derefter fuges der."}, {"done": {"finish": "stop"}}]))
        await route.fulfill(status=200, headers=h, body=sse([{"text": "Her er tilbuddet på 12.500 kr."}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)

    async def open_chat():
        await page.wait_for_selector("[data-tab=chat]")
        await page.wait_for_selector("#view > *")
        await page.wait_for_timeout(800)
        for attempt in range(6):
            await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
            try:
                await page.wait_for_selector("#composer #fnBtn", timeout=5000)
                return
            except Exception:
                if attempt == 5: raise

    await page.goto(BASE + "index.html")
    await open_chat()

    # ---------- 1) genindlæst, før noget kom frem ----------
    await page.fill("#input", "Lav et tilbud på badeværelset")
    await page.click("#sendBtn")
    await page.wait_for_selector(".msg.bot.live")
    await page.wait_for_function("localStorage.getItem('jarvis_chat_inflight') !== null")
    await page.wait_for_timeout(600)                      # gemningen er forsinket 250 ms
    await page.reload()
    await open_chat()
    await page.wait_for_selector(".msg.bot .errcard")
    assert "Lav et tilbud på badeværelset" in await page.inner_text("#view")          # brugerens besked er der stadig
    assert "Svaret blev afbrudt" in await page.inner_text(".msg.bot .errcard")
    assert await page.locator(".msg.bot.live").count() == 0                            # ingen evig "tænker"
    assert await page.evaluate("localStorage.getItem('jarvis_chat_inflight')") is None
    if SHOTS: await page.screenshot(path=str(SHOTS / f"reload-{name}-1.png"))
    st["mode"] = "ok"
    await page.click(".msg.bot [data-retry]")
    await page.wait_for_function("document.querySelector('#view').innerText.includes('12.500 kr.')", timeout=30000)
    await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)
    assert await page.locator(".msg.bot .errcard").count() == 0
    users = await page.locator(".msg.user").count()
    assert users == 1, users                                                           # ingen dobbelt besked efter Prøv igen

    # ---------- 2) genindlæst, mens noget af svaret var gemt ----------
    st["mode"] = "hang"
    await page.fill("#input", "Beskriv arbejdet")
    await page.click("#sendBtn")
    await page.wait_for_selector(".msg.bot.live")
    # Det, der sker ved et mellemresultat under streaming (hvert 2. sekund): teksten gemmes lokalt og mærkes som delvis
    await page.evaluate("""import('./core.js').then(({ state, save }) => {
        const c = state.conversations.find((x) => x.id === state.settings.currentConv) || state.conversations[0];
        const b = c.messages[c.messages.length - 1]; b.content = 'Først rives de gamle fliser ned,'; b.partial = true; save('conversations', { local: true }); })""")
    await page.wait_for_timeout(600)
    await page.reload()
    await open_chat()
    await page.wait_for_selector(".msg.bot .contcard")
    assert "Først rives de gamle fliser ned," in await page.inner_text("#view")
    assert "Svaret blev afbrudt." in await page.inner_text(".msg.bot .contcard")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"reload-{name}-2.png"))
    st["mode"] = "cont"
    await page.click(".msg.bot [data-continue]")
    await page.wait_for_function("document.querySelector('#view').innerText.includes('og derefter fuges der.')", timeout=30000)
    await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)
    txt = await page.inner_text("#view")
    assert txt.count("Først rives de gamle fliser ned,") == 1, txt                     # samme svar forlænget – ikke et nyt
    assert await page.locator(".msg.bot .contcard").count() == 0
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await ctx.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        await run(browser, "telefon", {"width": 390, "height": 844})
        await run(browser, "computer", {"width": 1280, "height": 860})
        await browser.close()


asyncio.run(main())
