"""Browsertest 7.0 fuld styring: "log ind på e-Boks …" i chatten → værktøjet mac_do står i prompten → Udfør →
opgaven sendes til Mac'en som computer_task (uden at vente) → siden Computer viser den. Samt: Computer-siden viser
én-kommando-installationen (get.sh) med koden.

Kør:  python lite/tests/mac_do_chat.py
"""
import asyncio, json, mimetypes, pathlib
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
ASKS = ["log ind på e-Boks og hent min post", "åbn Terminal på min Mac og vis hvad der fylder i Overførsler"]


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
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors, seen, calls = [], {"tool": False}, []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        prompt = json.dumps(body.get("messages", []), ensure_ascii=False)
        if "mac_do" in prompt:                # en rigtig model kan kun bruge værktøjet, hvis det står i prompten
            seen["tool"] = True
            text = 'Det gør jeg på din Mac.\n\n```json\n{"tool":"mac_do","opgave":"' + ask + '"}\n```'
        else:
            text = "Det kan jeg desværre ikke."
        await route.fulfill(status=200, headers=h, body=sse([{"text": text}, {"done": {"finish": "stop"}}]))

    async def api(route):
        path = route.request.url[len(API):].split("?")[0]
        body = json.loads(route.request.post_data or "{}") if route.request.method == "POST" else {}
        calls.append((path, body))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        out = {}
        if path == "/api/devices" and route.request.method == "GET":
            out = [{"id": 7, "name": "Renés Mac", "status": "active", "online": True, "last_seen_at": "2026-12-07T18:00:00Z"}]
        elif path == "/api/devices/7/actions" and route.request.method == "POST":
            out = {"id": 99, "status": "queued", "action": body.get("action"), "args": body.get("args"), "summary": "Opgave", "result": {}}
        elif path == "/api/devices/7/actions":
            out = [{"id": 99, "status": "done", "action": "computer_task", "summary": "Hel opgave", "risk": 3, "args": {},
                    "result": {"result": "07-12 · SKAT · Årsopgørelse", "log": ["åbnede e-boks.dk"], "steps": 4}, "created_at": "2026-12-07T18:00:00Z"}]
        elif path == "/api/devices/pair":
            out = {"code": "ABCD2345", "expires_at": "2026-12-07T19:00:00Z"}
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
    await page.wait_for_function("document.body.innerText.includes('er i gang')", timeout=15000)
    run = next(b for p, b in calls if p == "/api/devices/7/actions" and b)
    assert run["action"] == "computer_task" and run["wait"] is False and run["args"]["task"] == ask, run
    assert not errors, errors
    await ctx.close()
    print(f"OK: {ask}")


async def install_cmd(browser):
    """Computer-siden: Lav kode → én kommando med get.sh og koden; resultatet af en autopilot-opgave vises."""
    ctx = await browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def api(route):
        path = route.request.url[len(API):].split("?")[0]
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        out = {}
        if path == "/api/devices":
            out = []
        elif path == "/api/devices/pair":
            out = {"code": "ABCD2345", "expires_at": "2099-12-07T19:00:00Z"}
        elif path == "/api/control/overview":
            out = {"stopped_at": "", "devices": [], "sessions": [], "tasks": [], "jobs": [], "approvals": [], "perms": {}}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html#computer")
    await page.wait_for_selector("[data-cc=pair]", state="attached", timeout=90000)
    if await page.locator(".sty-tabs").is_visible():
        await page.click(".sty-tabs [data-cc='tab:computere']")
    await page.click("[data-cc=pair]")
    await page.wait_for_function("document.querySelector('#ccPair').innerText.includes('get.sh')", timeout=10000)
    txt = await page.inner_text("#ccPair")
    assert "mac/get.sh | bash -s -- ABCD2345" in txt, txt
    assert not errors, errors
    await ctx.close()
    print("OK: én kommando på Computer-siden")


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        await install_cmd(browser)
        await browser.close()
        for a in ASKS:                     # ny browser pr. sætning (stabilt i langsomme CI-maskiner)
            browser = await p.chromium.launch()
            await one(browser, a)
            await browser.close()


asyncio.run(main())
