"""Browsertest: chatten læser det, den finder, og svarer. Slår mere op, når noget mangler, siger ikke nej til det, den kan,
og en besked skrevet imens venter og sendes bagefter.

Kør:  python lite/tests/tanke_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, os, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from sync_chat_ui import serve, BASE, API, IPAD_UA  # noqa: E402

SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""
SVAR = ("**Pizzeria Roma** er mit valg: den har de bedste anmeldelser og ligger midt i byen.\n\n| Sted | Adresse | Stjerner |\n|---|---|--:|\n| Pizzeria Roma | Strøget 4 | 4,6 |\n| Napoli | Vestergade 2 | 4,2 |\n\n"
        "Åbningstiderne stod ikke i det, jeg fandt.\n\nForslag: Skal jeg finde telefonnummeret for dig? | Find et sted med glutenfri pizza")


async def run(b, name, vp, touch):
    ctx = await b.new_context(viewport=vp, has_touch=touch, user_agent=IPAD_UA, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page(); errors, asked, searched = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}; st = {"busy": False}

    async def api(route):
        req = route.request; u = urlsplit(req.url)
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        out = {"rev": 1, "data": []} if u.path.startswith("/api/sync/") else {"items": []}
        if u.path in ("/api/auth/me", "/api/me"):
            out = {"id": 1, "email": "r@x", "role": "super_admin"}
        if u.path == "/api/search":
            searched.append(u.query); await asyncio.sleep(0.3)
            out = {"answer": "Pizzeria Roma, Strøget 4, 4,6 stjerner. Napoli, Vestergade 2, 4,2 stjerner." if len(searched) > 1 else "Ikast har flere pizzasteder i centrum.", "sources": [{"title": "Pizza i Ikast", "url": "https://eksempel.dk/pizza"}]}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    async def ai(route):
        body = json.loads(route.request.post_data or "{}"); txt = json.dumps(body.get("messages"), ensure_ascii=False); last = body["messages"][-1]["content"]
        def ev(t): return "data: " + json.dumps({"text": t}) + "\n\n" + 'data: {"done":{"finish":"stop"}}\n\ndata: [DONE]\n\n'
        sse = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json") or body.get("tier") == "fast":
            return await route.fulfill(status=200, headers=sse, body=ev('{"memories":[]}' if body.get("json") else "Pizza"))
        asked.append(txt)
        if "<resultat>" in last:
            if st["busy"]:
                return await route.fulfill(status=400, headers=h, body=json.dumps({"error": "fejl", "code": "bad"}))
            await asyncio.sleep(0.4)
            return await route.fulfill(status=200, headers=sse, body=ev(SVAR if "Strøget" in last else '```json\n{"tool":"web_search","q":"pizzasteder Ikast adresser anmeldelser"}\n```'))
        if "Chromecast" in last: t = "Jeg kan ikke oprette en direkte forbindelse til en Chromecast, da jeg ikke har adgang til dit netværk."
        elif "langsomt" in last: t = "Her er et roligt svar. " * 40
        elif "Tak for det" in last: t = "Selv tak."
        else: t = '```json\n{"tool":"web_search","q":"pizza Ikast"}\n```'
        await route.fulfill(status=200, headers=sse, body=ev(t))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve); await page.route(API + "/**", api); await page.route("**/api/chat", ai)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("#view > *", timeout=20000); await page.wait_for_timeout(700)
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#input")

    async def ask(t): await page.fill("#input", t); await page.click("#sendBtn")
    async def shot(n):
        if SHOTS: await page.wait_for_timeout(500); await page.screenshot(path=f"{SHOTS}/tanke-{name}-{n}.png")
    ready = "#sendBtn:not(.stop)"

    # to opslag efter hinanden, og så et rigtigt svar; det fundne er foldet sammen
    await ask("Hvilket pizzasted i Ikast er bedst?")
    await page.wait_for_function("document.querySelector('#chat .after')?.innerText.includes('mit valg') && !document.querySelector('#chat .streaming')", timeout=25000)
    assert len(searched) == 2 and sum("<resultat>" in a for a in asked) == 2, (searched, len(asked))
    assert await page.locator("#chat .found").count() == 2 and await page.locator("#chat .found[open]").count() == 0
    assert await page.locator("#chat .after table").count() == 1
    assert await page.eval_on_selector_all("#chat .followups .starter", "e => e.map(x => x.innerText.trim())") == ["Find telefonnummeret for mig", "Find et sted med glutenfri pizza"]
    await shot("svar"); await page.click("#chat .found summary"); assert await page.is_visible("#chat .found[open] .ctl-res")
    # "…" viser resten med tekst, og det hele kan ses over skrivefeltet
    await page.click("#chat .found summary"); await page.click("#chat .msg.bot:last-child [data-mere]"); await page.wait_for_timeout(700); assert await page.is_visible("#chat .meta-mere [data-pdf]"); await shot("mere")
    assert await page.evaluate("document.querySelector('.meta-mere:not(.hidden)').getBoundingClientRect().bottom <= document.querySelector('.composer-box').getBoundingClientRect().top + 1"); await page.click("#chat .msg.bot:last-child [data-mere]")
    # svaret er husket: næste spørgsmål får det med
    await page.wait_for_selector(ready); await ask("Tak for det, hvad hedder nummer to?"); await page.wait_for_function("[...document.querySelectorAll('#chat .msg.bot')].at(-1).innerText.includes('Selv tak')", timeout=20000)
    assert "Pizzeria Roma** er mit valg" in asked[-1]
    # siger ikke nej til det, den kan
    await page.wait_for_selector(ready); await ask("Opret forbindelse via Chromecast"); await page.wait_for_selector("#chat .kan [data-kan=skaerm]", timeout=20000)
    t = await page.inner_text("#chat .msg.bot:last-child"); assert "Det kan jeg godt" in t and "ikke har adgang" not in t; await shot("kan")
    # skriv videre imens: beskeden venter og sendes af sig selv
    await page.wait_for_selector(ready); await ask("Skriv langsomt om tage"); await page.wait_for_selector("#sendBtn.stop"); await page.fill("#input", "Tak for det"); await page.wait_for_selector("#sendBtn:not(.stop)")
    await page.click("#sendBtn"); await page.wait_for_selector("#queued:not(.hidden)"); assert await page.input_value("#input") == ""; await shot("venter")
    await page.wait_for_function("[...document.querySelectorAll('#chat .msg.user')].at(-1).innerText.includes('Tak for det') && [...document.querySelectorAll('#chat .msg.bot')].at(-1).innerText.includes('Selv tak')", timeout=30000)
    assert not await page.is_visible("#queued")
    # fejler svaret, står det fundne der stadig, og man kan prøve igen
    await page.wait_for_selector(ready); st["busy"] = True; await ask("Hvilket pizzasted i Ikast er bedst i dag?"); await page.wait_for_selector("[data-answer]", timeout=25000); n = len(asked); await page.wait_for_timeout(1500); assert len(asked) == n, "prøver i ring"
    assert await page.is_visible("#chat .msg.bot:last-child .ctl-res"); st["busy"] = False; await page.click("[data-answer]"); await page.wait_for_function("[...document.querySelectorAll('#chat .after')].at(-1)?.innerText.includes('mit valg')", timeout=25000)
    assert not errors, errors
    await ctx.close(); print("ok", name)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(b, "telefon", {"width": 390, "height": 844}, True)
        await run(b, "ipad", {"width": 820, "height": 1180}, True)
        await run(b, "computer", {"width": 1366, "height": 860}, False)
        await b.close()

asyncio.run(main())
