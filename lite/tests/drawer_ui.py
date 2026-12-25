"""Browsertest: samtalemenuen (v2) på iPad og telefon.

Uddrag pr. samtale (ikke værktøjs-JSON), filter efter assistent, søgning i indhold med fremhævet uddrag,
omdøb direkte i rækken, "Vælg" → slet flere → Fortryd, gem som tekst, og at menuen er bred nok på iPad.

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
        M("user", "Hvad er kravene til U-værdi i en tilbygning?", 9e6), M("assistant", "Ydervægge skal højst have U-værdi 0,15 W/m²K.", 8.9e6),
        M("assistant", '{"tool":"adresse","q":"Viborg"}', 8.8e6)]},
    {"id": "c2", "title": "Hjemmeside til firmaet", "agent": "developer", "createdAt": NOW - 2e8, "messages": [
        M("user", "Lav en forside", 2e8), M("assistant", "Her er forsiden med kontaktformular.", 1.9e8)]},
    {"id": "c3", "title": "Ugeplan", "agent": "konstruktor", "createdAt": NOW - 4e8, "messages": [
        M("user", "Lav min ugeplan", 4e8), M("assistant", "| Dag | Opgave |\n|---|---|\n| Man | Tag |", 3.9e8)]},
    {"id": "c4", "title": "Tagrenovering", "agent": "konstruktor", "createdAt": NOW - 5e8, "messages": [M("user", "Pris på nyt tag?", 5e8), M("assistant", "Ca. 1.200 kr. pr. m².", 4.9e8)]},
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
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("#view > *", timeout=20000); await page.wait_for_timeout(800)
    await page.evaluate("import('./app.js').then((m) => m.syncNow())"); await page.wait_for_timeout(1000)
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_timeout(600)

    async def open_dw():
        await page.evaluate("document.getElementById('histBtn').click()")
        await page.wait_for_selector("#drawer:not(.hidden) .dw-item[data-id]")

    await open_dw()
    w = await page.evaluate("document.getElementById('drawer').getBoundingClientRect().width")
    assert (w >= 370) if vp["width"] >= 768 else (w <= vp["width"] * 0.92), f"bredde {w}"
    snip = await page.inner_text("#drawer .dw-item[data-id='c1'] .dw-snip")
    assert "U-værdi 0,15" in snip and "tool" not in snip, f"uddrag skal være seneste rigtige svar, ikke værktøjs-JSON: {snip}"
    assert "---" not in await page.inner_text("#drawer .dw-item[data-id='c3'] .dw-snip")
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw2-{name}-liste.png")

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
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw2-{name}-menu.png")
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
    if SHOTS: await page.screenshot(path=f"{SHOTS}/dw2-{name}-vaelg.png")
    await page.click("#drawer [data-bulk=del]")
    await page.wait_for_selector("#dwUndo:not(.hidden)")
    assert await page.evaluate("import('./core.js').then((c) => c.state.conversations.filter((x) => x.messages?.length).length)") == 2
    await page.click("#dwUndo button")
    await page.wait_for_function("document.querySelectorAll('#drawer .dw-item[data-id]').length === 4")
    assert await page.evaluate("JSON.parse(localStorage.getItem('jarvis_conv_deleted') || '{}')") == {}, "fortrudte samtaler må ikke slettes ved næste synkronisering"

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
