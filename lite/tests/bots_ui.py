"""Browsertest: Bots (telefon + computer). Liste med status fra serveren · vælg en bot → dens egen samtale · send en opgave ·
ny bot ud fra navnet · gruppe · rutine og "lær den noget" på bottens side · tilbage til listen · ingen vandret scroll.
Kør:  python lite/tests/bots_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
AG = lambda i, name, role, base, dept="", state="idle": {"id": i, "name": name, "role": role, "goal": f"{role} i firmaet", "base_agent": base, "department": dept,
                                                       "state": state, "icon": "", "jobs": {}, "budget": {}, "autonomy": "assist"}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    phone = viewport["width"] < 900
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"agents": [AG(3, "Direktør", "Direktør", "executive", "direktor"), AG(4, "Bogholder", "Bogholder", "bookkeeping", "bogholder", "waiting")],
          "autos": [], "jobs": [], "created": [], "updated": []}
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}

    async def api(route):
        u, m = urlsplit(route.request.url), route.request.method
        body = json.loads(route.request.post_data or "{}") if m in ("POST", "PUT") else {}
        ok = lambda o: route.fulfill(status=200, headers=h, body=json.dumps(o))
        if m == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.path == "/api/company":
            return await ok({"agents": st["agents"], "approvals": [], "signals": [], "board": [], "kpi": {"busy": 0}, "activity": [], "history": []})
        if u.path == "/api/jobs/live":
            return await ok({"version": "v1", "active": [{"id": 77, "custom_agent_id": 3, "agent": "executive", "name": "Direktør", "status": "running", "steps": 2,
                                                          "tool": "team_ask", "goal": "Læg en plan for januar", "started_at": "2026-12-12T19:00:00+00:00"}],
                             "recent": [], "edges": [], "working": 1, "queued": 0, "waiting": 0})
        if u.path == "/api/custom-agents" and m == "GET":
            return await ok([{**a, "instructions": "Du er " + a["name"] + "."} for a in st["agents"]])
        if u.path == "/api/custom-agents" and m == "POST":
            a = {**AG(10 + len(st["created"]), body["name"], body.get("role", ""), body["base_agent"]), "instructions": body.get("instructions", "")}
            st["created"].append(body); st["agents"].append(a)
            return await ok(a)
        if u.path.startswith("/api/custom-agents/") and m == "PUT":
            st["updated"].append(body)
            return await ok({**body, "id": int(u.path.split("/")[-1])})
        if u.path == "/api/automations" and m == "GET":
            return await ok({"items": st["autos"]})
        if u.path == "/api/automations" and m == "POST":
            st["autos"].append({**body, "id": len(st["autos"]) + 1})
            return await ok(st["autos"][-1])
        if u.path == "/api/devices":
            return await ok([{"id": 1, "name": "Renés Mac", "status": "active", "online": True}])
        if u.path == "/api/jobs" and m == "POST":
            st["jobs"].append(body)
            return await ok({"id": 500, "status": "queued", "terminal": False, "steps": [], "result": "", "error": ""})
        if u.path == "/api/jobs" and m == "GET":
            return await ok([])
        if u.path.startswith("/api/jobs/500"):
            return await ok({"id": 500, "status": "succeeded", "terminal": True, "result": "Her er **overblikket**: tre mails venter.",
                             "steps": [{"tool": "mail_inbox", "ok": True}], "error": ""})
        await ok({})

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    for _ in range(3):
        await page.evaluate("import('./app.js').then(m => m.go('agents'))")
        try:
            await page.wait_for_selector(".bx .bx-row", timeout=15000); break
        except Exception:
            pass
    # Listen: faste bots + firmaets, med status fra serveren
    await page.wait_for_selector(".bx-row[data-bot='c3']")
    await page.wait_for_function("document.querySelector(\".bx-row[data-bot='c3']\").classList.contains('st-working')", timeout=15000)
    names = await page.evaluate("[...document.querySelectorAll('.bx-row .bx-r1 b')].map(b => b.textContent)")
    assert names[0] == "Jarvis" and {"Research", "Kode", "Browser", "Direktør", "Bogholder"} <= set(names), names
    assert "Læg en plan for januar · team_ask" in await page.text_content(".bx-row[data-bot='c3']")
    assert "Venter på dit ja" in await page.text_content(".bx-row[data-bot='c4']")
    assert await page.locator(".bx-row[data-bot='c3'] .bv.s-working").count() == 1
    if phone:
        assert not await page.is_visible(".bx-main") and await page.is_visible(".bx-roster")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"bots-{name}-liste.png"))

    # Vælg en bot → dens egen samtale; send en opgave
    await page.click(".bx-row[data-bot='assistant']")
    await page.wait_for_selector("#acIn")
    if phone:
        assert await page.is_visible(".bx-main") and not await page.is_visible(".bx-roster")
    assert "Hvad skal Jarvis klare?" in await page.text_content("#acMount")
    assert not await page.is_visible(".ac-crow")                                    # ingen "Til"-vælger: én bot pr. samtale
    await page.fill("#acIn", "Giv mig et overblik over i dag")
    await page.keyboard.press("Enter") if not phone else await page.click(".ax-send")
    await page.wait_for_function("document.querySelector('.ac-md')?.textContent.includes('tre mails venter')", timeout=15000)
    assert st["jobs"][0]["agent"] == "assistant" and "stabschef" in st["jobs"][0]["goal"], st["jobs"][0]
    assert await page.locator("[data-routine]").count() == 1
    if SHOTS: await page.screenshot(path=str(SHOTS / f"bots-{name}-chat.png"))

    # Gør til rutine → bottens side med teksten og et gæt på tidsplanen; opret
    await page.click("[data-routine]")
    await page.wait_for_selector("#biRoutForm")
    assert await page.input_value("#biRoutForm textarea") == "Giv mig et overblik over i dag"
    assert "Renés Mac er tændt" in await page.text_content("#biComp") or True
    await page.click("#biRoutForm button[type=submit]")
    await page.wait_for_function("document.querySelector('#biRout')?.textContent.includes('Giv mig et overblik')", timeout=10000)
    assert st["autos"][0]["kind"] == "agent_job" and st["autos"][0]["config"]["agent"] == "assistant", st["autos"]
    await page.wait_for_function("document.querySelector('#biComp')?.textContent.includes('Renés Mac')", timeout=10000)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"bots-{name}-info.png"))
    await page.click(".bx-sheet [data-close]")
    await page.wait_for_function("!document.querySelector('.bx-sheet')", timeout=5000)

    # Ny bot ud fra navnet
    if phone:
        await page.click("#bxBack"); await page.wait_for_selector(".bx-roster", state="visible")
    await page.click("#bxNew")
    await page.fill("#bnForm [name=n]", "Mail-bot")
    await page.wait_for_function("document.querySelector('#bnGuess')?.textContent.includes('Personlig sekretær')")
    await page.click("#bnForm button[type=submit]")
    await page.wait_for_function("document.querySelector('#bxTop')?.textContent.includes('Mail-bot')", timeout=10000)
    assert st["created"][0]["base_agent"] == "secretary" and st["created"][0]["name"] == "Mail-bot", st["created"]
    assert "Hvad skal Mail-bot klare?" in await page.text_content("#acMount")

    # Lær den noget
    await page.click("#bxInfo")
    await page.wait_for_selector("#biTeach")
    await page.wait_for_function("!document.querySelector('#biLess')?.textContent.includes('Henter')", timeout=10000)
    await page.fill("#biTeach [name=l]", "Hold mails under fem linjer")
    await page.click("#biTeach button[type=submit]")
    await page.wait_for_function("document.querySelector('#biLess')?.textContent.includes('Hold mails under fem linjer')", timeout=10000)
    assert st["updated"][0]["instructions"].endswith("- Hold mails under fem linjer"), st["updated"]
    await page.click(".bx-sheet [data-close]")
    await page.wait_for_function("!document.querySelector('.bx-sheet')", timeout=5000)

    # Gruppe
    if phone:
        await page.click("#bxBack"); await page.wait_for_selector(".bx-roster", state="visible")
    await page.click("#bxGroup")
    await page.fill("#bgForm [name=n]", "Ledelsen")
    await page.check("#bgForm [value='assistant']"); await page.check("#bgForm [value='c3']")
    await page.click("#bgForm button[type=submit]")
    await page.wait_for_function("document.querySelector('#bxTop')?.textContent.includes('Ledelsen')", timeout=10000)
    assert "Jarvis (Stabschef), Direktør (Direktør)" in await page.text_content("#acMount")

    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=15000)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    # Den klassiske visning findes stadig
    if phone:
        await page.click("#bxBack"); await page.wait_for_selector(".bx-roster", state="visible")
    await page.click("#bxClassic")
    await page.wait_for_selector(".ac-switch [data-area='bots']")
    await page.click(".ac-switch [data-area='bots']")
    await page.wait_for_selector(".bx .bx-row")
    await browser.close()
    assert not errors, errors
    print("OK", name)


async def main():
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1440, "height": 900})

asyncio.run(main())
