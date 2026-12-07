"""Browsertest: "rediger dig selv" i chatten → Jarvis får værktøjet self_improve → kort med Udfør → udviklingsvinduet
går i gang. (Fejl 7/12: sparefunktionen sendte ikke værktøjerne med, så Jarvis svarede, at den ikke kunne.)

Kør:  python lite/tests/selfedit_chat.py
"""
import asyncio, json, mimetypes, pathlib
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
ASKS = ["rediger dig selv så knapperne bliver guld", "ændr dig selv: gør knapperne guld", "Kan du redigere dig selv?"]


def sse(events):
    return "".join(f"data: {json.dumps(e)}\n\n" for e in events)


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    if path.startswith("__preview__/"):
        path = "/".join(path.split("/")[4:]) or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def one(browser, ask):
    ctx = await browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors, seen, calls = [], {"tool": False}, []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        prompt = json.dumps(body.get("messages", []), ensure_ascii=False)
        if "self_improve" in prompt:          # en rigtig model kan kun bruge værktøjet, hvis det står i prompten
            seen["tool"] = True
            text = 'Det gør jeg på en separat gren.\n\n```json\n{"tool":"self_improve","opgave":"Gør knapperne guld"}\n```'
        else:
            text = "Det kan jeg desværre ikke – jeg kan ikke ændre min egen kode."
        await route.fulfill(status=200, headers=h, body=sse([{"text": text}, {"done": {"finish": "stop"}}]))

    async def api(route):
        path = route.request.url[len(API):].split("?")[0]
        body = json.loads(route.request.post_data or "{}") if route.request.method == "POST" else {}
        calls.append((path, body))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        out = {}
        if path == "/api/github/status":
            out = {"connected": True, "installed": True, "app": "jarvis-x", "account": "ReneGardos", "repos": ["ReneGardos/jarvis"]}
        elif path == "/api/selfdev":
            out = {"repo": "ReneGardos/jarvis", "sessions": []}
        elif path == "/api/selfdev/start":
            await asyncio.sleep(0.3)
            out = {"branch": None, "question": "Skal det være alle knapper eller kun de primære?"}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]", timeout=90000)
    await page.evaluate("document.querySelector('[data-tab=chat]').click()")
    await page.wait_for_selector("#composer", timeout=90000)
    await page.wait_for_selector("#input", state="visible", timeout=60000)
    await page.fill("#input", ask)
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_selector("[data-apply]", state="attached", timeout=15000)
    assert seen["tool"], f"værktøjet blev ikke sendt med for: {ask}"
    btn = page.locator("[data-apply]").last
    await btn.scroll_into_view_if_needed()
    await btn.click()
    await page.wait_for_selector("#dvRoot", timeout=10000)
    await page.wait_for_function("[...document.querySelectorAll('.dev-msg')].some(m => m.textContent.includes('alle knapper'))", timeout=10000)
    start = next(b for p, b in calls if p == "/api/selfdev/start")
    assert start["instruction"] == "Gør knapperne guld", start
    assert not errors, errors
    await ctx.close()
    print(f"OK: {ask}")


async def main():
    async with async_playwright() as p:
        for a in ASKS:                     # ny browser pr. sætning (stabilt i langsomme CI-maskiner)
            browser = await p.chromium.launch()
            await one(browser, a)
            await browser.close()


asyncio.run(main())
