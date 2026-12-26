"""Browsertest: Firmatjek tænker selv. Svaret "1-2-3 rent" på Jarvis' spørgsmål skal sendes MED værktøjerne,
Jarvis kører company_check, finder selv firmaet (anden stavemåde) og viser tillidsscore + næste skridt.
Svindeltjek: faresignaler fundet uden AI. Falsk AI og falsk CVR-opslag – ingen netværk.
Kør:  python lite/tests/tjek_smart_ui.py [mappe-til-skærmbilleder]"""
import asyncio, json, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"

def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"

async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix == ".js" else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})

async def send(page, text):
    # vent til Jarvis er færdig med forrige svar, og send så som brugeren
    for _ in range(100):
        if await page.evaluate("!document.querySelector('#composer')?.classList.contains('sending') && !document.querySelector('.msg.streaming, .typing')"): break
        await page.wait_for_timeout(150)
    await page.evaluate("(t) => { const i = document.querySelector('#input'); i.value = t; i.dispatchEvent(new Event('input')); document.querySelector('#composer').requestSubmit(); }", text)

async def run(b, name, vp):
    ctx = await b.new_context(viewport=vp, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")  # login-skærmen springes over
    page = await ctx.new_page()
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    seen = {"chat": [], "cvr": []}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        msgs = body.get("messages") or []
        sysm = "\n".join(m.get("content", "") for m in msgs if m.get("role") == "system")
        last = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "user"), "")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if "Sammenfat" in sysm or "memories" in sysm or body.get("json") and "svindel" not in sysm.lower() and "Hjælp mig med" not in last and "1-2-3" not in last:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        seen["chat"].append({"last": last, "tools": "company_check" in sysm, "scam": "scam_check" in sysm})
        if "vurdere, om en besked" in sysm:   # svindeltjekkets egen AI (svarer for mildt – koden skal hæve risikoen)
            return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps({"risiko": "lav", "kort": "Ser ok ud.", "tegn": [], "ok": [], "goer": [], "anmeld": []})}]))
        if last.startswith("Hjælp mig med: Firmatjek"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Hvad er firmaets navn eller CVR-nummer?"}]))
        if "1-2-3 rent" in last:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Jeg tjekker firmaet.\n```json\n{"tool":"company_check","navn":"1-2-3 rent"}\n```'}]))
        if "postnord" in last.lower():
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Jeg tjekker beskeden.\n```json\n{"tool":"scam_check","tekst":' + json.dumps(last) + '}\n```'}]))
        return await route.fulfill(status=200, headers=h, body=sse([{"text": "OK"}]))

    async def cvrapi(route):
        u = route.request.url; seen["cvr"].append(u)
        if "search=123rent" in u or "search=1-2-3%20rent%20ApS" in u:
            return await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps(
                {"vat": 35123456, "name": "1-2-3 Rent ApS", "address": "Industrivej 4", "zipcode": "8800", "city": "Viborg", "startdate": "01/02 - 2013", "companycode": 80,
                 "companydesc": "Anpartsselskab", "industrydesc": "Udlejning af maskiner", "employees": "10-19", "phone": "12345678", "email": "info@123rent.dk", "owners": [{"name": "Ole Olsen"}]}))
        return await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"error": "NOT_FOUND"}))

    await page.route("**/*", lambda r: r.abort() if not (r.request.url.startswith(BASE) or "/api/chat" in r.request.url or "cvrapi.dk" in r.request.url) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("https://cvrapi.dk/**", cvrapi)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab=chat]", state="attached", timeout=90000); await page.wait_for_timeout(1500)
    await page.evaluate("import('./core.js').then(({state, save}) => { state.settings.agent = 'konstruktor'; save('settings'); })")
    # Mere → Firmatjek (guidet)
    await page.evaluate("import('./app.js').then((m) => m.go('more'))"); await page.wait_for_timeout(400)
    await page.evaluate("document.querySelector('[data-tool=firmatjek]').click()")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Hvad er firmaets navn')", timeout=15000)
    assert await page.evaluate("import('./core.js').then(({state}) => state.settings.agent)") == "personal", "jura/tjek svarer som personlig assistent"
    assert "🏢 Firmatjek" in await page.evaluate("document.querySelector('#chat').textContent"), "kort visning med firmaikon"
    await send(page, "1-2-3 rent")
    try: await page.wait_for_selector(".tjek-score", timeout=60000)
    except Exception:
        print("FEJL-VIS", await page.evaluate("""(() => { let e = document.querySelector('.tjek-score'), out = []; while (e && out.length < 12) { const cs = getComputedStyle(e); out.push(e.tagName + '.' + e.className + ' ' + cs.display + '/' + cs.visibility + '/' + e.getBoundingClientRect().height); e = e.parentElement; } return out.join(' < '); })()"""))
        print("FEJL-DOM", await page.evaluate("[document.querySelectorAll('.jura-card').length, document.querySelector('.jura-card').outerHTML.slice(0,1500)]"))
        print("FEJL – samtalen:", await page.evaluate("import('./core.js').then(({state}) => JSON.stringify(state.conversations[0].messages.map((m) => [m.role, String(m.content).slice(0, 160), m.error || ''])))"), seen, errs)
        raise
    ans = [c for c in seen["chat"] if "1-2-3 rent" in c["last"]]
    assert ans and ans[0]["tools"], f"svaret skal sendes med værktøjerne: {seen['chat']}"
    txt = await page.inner_text(".tjek-score")
    assert "Tillid" in txt and "/100" in txt, txt
    card = await page.inner_text(".jura-card")
    assert "1-2-3 Rent ApS" in card and "35123456" in card and "Ole Olsen" in card, card
    assert any("search=123rent" in u or "1-2-3%20rent%20ApS" in u for u in seen["cvr"]), seen["cvr"]
    assert await page.locator(".tjek-next .chip").count() >= 2
    if SHOTS: await page.locator(".jura-card").last.screenshot(path=str(SHOTS / f"firmatjek-{name}.png"))
    # Svindeltjek: AI siger "lav", men Jarvis ser selv faresignalerne
    await send(page, "Er det her svindel? Din pakke er tilbageholdt hos postnord. Betal toldgebyr inden for 24 timer: https://postnord-dk.top/betal")
    await page.wait_for_selector(".tjek-sig", timeout=60000)
    sc = await page.locator(".jura-card").last.inner_text()
    assert "Høj risiko" in sc or "Vær forsigtig" in sc, sc
    assert "ligner postnord.dk" in sc, sc
    if SHOTS: await page.locator(".jura-card").last.screenshot(path=str(SHOTS / f"svindeltjek-{name}.png"))
    assert not errs, errs
    print(f"{name}: OK")
    await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(b, "mobil", {"width": 390, "height": 844})
        await run(b, "computer", {"width": 1366, "height": 900})
        await b.close()

asyncio.run(main())
