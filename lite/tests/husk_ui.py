"""Browsertest: Jarvis leder i tidligere samtaler – i chatten og i den store søgning.

Et spørgsmål til fortiden sender det gamle svar med til AI'en, viser "Fra tidligere", og et tryk åbner den gamle samtale
ved selve beskeden. Et almindeligt spørgsmål sender intet gammelt med. Søgningen finder beskeder, kan styres med tastaturet
og kan spørge Jarvis. Kan slås fra.

Kør:  python lite/tests/husk_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, os, sys, time
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from sync_chat_ui import serve, BASE, API, IPAD_UA  # noqa: E402

SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""
NOW = int(time.time() * 1000)
DAY = 864 * 10**5
FYLD = "\n\n".join(f"Afsnit {i}: om undertag, lægter, inddækning og ventilation af tagrummet." for i in range(12))
OLD = [{"role": "user", "content": "Hvad koster et nyt tag?", "ts": NOW - 5 * DAY}, {"role": "assistant", "content": "Et tagpaptag koster ca. 1.234 kr. pr. m².", "ts": NOW - 5 * DAY + 1}]
for k in range(5):
    OLD += [{"role": "user", "content": f"Spørgsmål {k} om noget andet", "ts": NOW - 4 * DAY + k * 10}, {"role": "assistant", "content": FYLD, "ts": NOW - 4 * DAY + k * 10 + 1}]
CONVS = [{"id": "tag", "title": "Tagrenovering", "agent": "konstruktor", "createdAt": NOW - 5 * DAY, "messages": OLD},
         {"id": "web", "title": "Hjemmeside", "agent": "developer", "createdAt": NOW - 9 * DAY, "messages": [{"role": "user", "content": "Lav en forside", "ts": NOW - 9 * DAY}, {"role": "assistant", "content": "Forsiden er lavet.", "ts": NOW - 9 * DAY + 1}]}]


async def run(b, name, vp, touch):
    ctx = await b.new_context(viewport=vp, has_touch=touch, user_agent=IPAD_UA, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page(); errors, bodies = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}
    server = {"conversations": {"rev": 1, "data": json.loads(json.dumps(CONVS))}}

    async def api(route):
        req = route.request
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        u = urlsplit(req.url).path
        if u.startswith("/api/sync/"):
            doc = server.setdefault(u.rsplit("/", 1)[1], {"rev": 0, "data": []})
            if req.method == "PUT":
                doc["rev"] += 1; doc["data"] = json.loads(req.post_data or "{}").get("data") or []
                return await route.fulfill(status=200, headers=h, body=json.dumps({"rev": doc["rev"]}))
            return await route.fulfill(status=200, headers=h, body=json.dumps(doc))
        body = {"id": 1, "email": "r@x", "role": "super_admin"} if u in ("/api/auth/me", "/api/me") else {"items": []}
        await route.fulfill(status=200, headers=h, body=json.dumps(body))

    async def ai(route):
        bodies.append(route.request.post_data or "")
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body='data: {"text":"Jeg sagde 1.234 kr. pr. kvadratmeter."}\n\ndata: {"done":{"finish":"stop"}}\n\ndata: [DONE]\n\n')
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve); await page.route(API + "/**", api); await page.route("**/api/chat", ai)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("#view > *", timeout=20000); await page.wait_for_timeout(800)
    await page.evaluate("import('./app.js').then((m) => m.syncNow())"); await page.wait_for_timeout(900)
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#input")

    async def ask(text):
        bodies.clear(); await page.wait_for_selector("#input"); await page.fill("#input", text); await page.click("#sendBtn")
        await page.wait_for_function("(t) => [...document.querySelectorAll('#chat .msg')].at(-2)?.innerText.includes(t)", arg=text, timeout=20000)
        await page.wait_for_function("[...document.querySelectorAll('#chat .msg')].at(-1)?.innerText.includes('1.234')", timeout=20000)
        await page.wait_for_selector("#sendBtn:not(.stop)", timeout=20000)
        return next(json.loads(x)["messages"] for x in bodies if text in x and "Forslag:" in x)

    async def new_chat():
        await page.evaluate("document.getElementById('histBtn').click()"); await page.click("#dwNew"); await page.wait_for_timeout(500)

    async def seen(text):
        await page.wait_for_function("(t) => [...document.querySelectorAll('#chat .msg')].some((m) => { const r = m.getBoundingClientRect(); return m.innerText.includes(t) && r.top > 40 && r.top < innerHeight * 0.6; })", arg=text, timeout=6000)

    # spørgsmål til fortiden: det gamle svar følger med, og kilden vises
    await new_chat()
    msgs = json.dumps(await ask("Hvad sagde du om prisen på tagpap sidst?"), ensure_ascii=False)
    assert "tidligere samtaler" in msgs and "1.234 kr. pr. m²" in msgs
    await page.wait_for_selector(".pastbox [data-past=tag]")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/husk-{name}-svar.png")
    # tryk → den gamle samtale åbner ved selve beskeden (øverst), ikke i bunden – og bliver der
    await page.click(".pastbox [data-past=tag]"); await seen("1.234 kr. pr. m²"); await page.wait_for_timeout(2700); await seen("1.234 kr. pr. m²")
    # almindeligt spørgsmål: intet gammelt med
    await new_chat(); msgs = json.dumps(await ask("Hvad koster en ny dør til skuret?"), ensure_ascii=False)
    assert "tidligere samtaler (data" not in msgs and not await page.query_selector(".pastbox")
    # slået fra
    await page.evaluate("import('./core.js').then((c) => { c.state.settings.recall = false; })")
    await new_chat(); assert "1.234 kr. pr. m²" not in json.dumps(await ask("Hvad sagde du om tagpap i sidste uge?"), ensure_ascii=False)
    await page.evaluate("import('./core.js').then((c) => { c.state.settings.recall = true; })")

    # den store søgning
    await page.click("#cmdBtn"); await page.wait_for_selector("#cmdkResults .cmdk-item")
    await page.fill("#cmdkInput", "tagpaptag"); await page.wait_for_selector("#cmdkResults [data-conv=tag][data-at] mark")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/husk-{name}-soeg.png")
    await page.click("#cmdkResults [data-conv=tag][data-at]"); await seen("1.234 kr. pr. m²")
    # tastatur: Enter på første række spørger Jarvis i en ny samtale
    await page.click("#cmdBtn"); await page.fill("#cmdkInput", "Hvad sagde du om tagpap tidligere?"); await page.wait_for_selector("#cmdkResults [data-ask].sel")
    await page.press("#cmdkInput", "ArrowDown"); assert not await page.query_selector("#cmdkResults [data-ask].sel"); await page.press("#cmdkInput", "ArrowUp")
    await page.press("#cmdkInput", "Enter"); await page.wait_for_selector(".pastbox [data-past=tag]", timeout=20000)
    # menuens søgning hopper også til beskeden ([data-at]: vent på søgeresultatet – ellers rammer en hurtig maskine den gamle liste, før søgningen er tegnet)
    await page.evaluate("document.getElementById('histBtn').click()"); await page.fill("#dwSearch", "1.234 kr. pr. m²")
    await page.click("#drawer .dw-item[data-id=tag][data-at]"); await seen("1.234 kr. pr. m²")
    # ... og bliver stående, når synkroniseringen tegner chatten om et øjeblik efter
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_timeout(700); await seen("1.234 kr. pr. m²")
    assert not errors, errors
    print(f"{name}: OK"); await ctx.close()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(b, "telefon", {"width": 390, "height": 844}, True)
        await run(b, "ipad", {"width": 1024, "height": 1366}, True)
        await run(b, "computer", {"width": 1440, "height": 900}, False)
        await b.close()
    print("husk_ui: OK")


asyncio.run(main())
