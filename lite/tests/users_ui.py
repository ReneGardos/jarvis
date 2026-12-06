"""Browsertest af Konto → Brugere (Playwright). Appen serveres fra disken, og Jarvis-serveren er falsk.

Kør:  python lite/tests/users_ui.py [mappe-til-skærmbilleder]
Tjekker: ejeren ser alle brugere, kan oprette en bruger (loginoplysninger vises én gang), rette navn/rolle, spærre,
lave ny adgangskode, se en brugers data og slette; login-skærmen før brug; og at en anden konto ikke kan logge ind oven på enhedens data. Ingen JavaScript-fejl.
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
ME = {"id": 1, "email": "rene@x.dk", "name": "René", "role": "super_admin", "status": "active"}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport, logged_in=True, bound=True):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block")
    init = "localStorage.setItem('jarvis_device_account', '1');" if bound else ""
    if logged_in:
        init += f"localStorage.setItem('jarvis_backend_token', 't'); localStorage.setItem('jarvis_backend_user', '{json.dumps(ME)}');"
    await ctx.add_init_script(init)
    page = await ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    prompts = iter(["lise@x.dk"])
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept(next(prompts, "")) if d.type == "prompt" else d.accept()))
    users = [dict(ME, created_at="2026-11-01T10:00:00Z", last_login="2026-12-06T18:00:00Z"),
             {"id": 2, "email": "mor@x.dk", "name": "Mor", "role": "user", "status": "active", "created_at": "2026-12-01T10:00:00Z", "last_login": None},
             {"id": 3, "email": "ny@x.dk", "name": "Ny Person", "role": "user", "status": "pending", "created_at": "2026-12-06T10:00:00Z", "last_login": None}]

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        body = json.loads(req.post_data or "{}") if req.post_data else {}
        calls.append((req.method, path, body))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        ok = lambda d, s=200: route.fulfill(status=s, headers=h, body=json.dumps(d))  # noqa: E731
        if path == "/api/auth/me":
            return await ok(ME)
        if path == "/api/auth/login":
            return await ok({"access_token": "t2", "user": {"id": 2, "email": "mor@x.dk", "role": "user"}})
        if path.endswith("/data") and req.method == "GET":
            return await ok({"account": {"email": "mor@x.dk"}, "data": {
                "sync_docs": [{"collection": "conversations", "data": [{"id": "c1", "title": "Opskrift på lasagne", "createdAt": 1765000000000,
                    "messages": [{"role": "user", "content": "Hvordan laver jeg lasagne?", "ts": 1765000000000},
                                 {"role": "assistant", "content": "Start med kødsovsen …", "ts": 1765000001000}]}]},
                              {"collection": "tasks", "data": [{"id": "t1", "title": "Køb ind", "done": False}]}],
                "tasks": [], "memories": [{"id": 1}]}})
        if path == "/api/auth/data-access":
            return await ok([])
        if path == "/api/admin/users" and req.method == "GET":
            return await ok(users)
        if path == "/api/admin/users" and req.method == "POST":
            u = {"id": 4, "email": body["email"], "name": body["display_name"], "role": body["role"], "status": "active",
                 "created_at": "2026-12-06T19:00:00Z", "last_login": None}
            users.append(u)
            return await ok(u)
        if path.startswith("/api/admin/users/"):
            uid = int(path.split("/")[4])
            u = next(x for x in users if x["id"] == uid)
            if req.method == "PATCH":
                for k, v in body.items():
                    u["name" if k == "display_name" else k] = v
                return await ok(u)
            if req.method == "DELETE":
                users.remove(u)
            return await ok({"ok": True})
        if path == "/api/models":
            return await ok({"models": []})
        if path in ("/api/secrets",):
            return await ok([])
        if path == "/api/health":
            return await ok({"database": True})
        return await ok({})

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') !== null", timeout=15000)
    async def shot(n):
        if SHOTS:
            await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"), full_page=False)

    if not logged_in:  # login-skærmen står foran alt
        await page.wait_for_selector("#loginGate #lgForm")
        assert await page.evaluate("getComputedStyle(document.querySelector('#view')).visibility") == "hidden"
        await shot("login")
        await page.fill("#lgForm input[name=email]", "mor@x.dk")
        await page.fill("#lgForm input[name=password]", "x")
        await page.click("#lgForm button[type=submit]")
        if bound:  # en anden konto prøver at logge ind på René's telefon
            await page.wait_for_selector("#lgWipe")
            await shot("enhed-optaget")
            assert await page.evaluate("localStorage.getItem('jarvis_backend_token')") is None
            assert any(c[1] == "/api/auth/logout" for c in calls)
        else:      # ny telefon: login lykkes, appen kommer frem, og René's profil følger ikke med
            await page.wait_for_selector("#loginGate", state="detached")
            assert await page.evaluate("getComputedStyle(document.querySelector('#view')).visibility") == "visible"
            assert await page.evaluate("localStorage.getItem('jarvis_device_account')") == "2"
            await page.wait_for_timeout(800)
            await shot("efter-login")
        await ctx.close()
        return errors

    await page.wait_for_load_state("networkidle")   # appen åbner selv forsiden ved start – vent på den først
    await page.evaluate("import('./app.js').then((m) => m.go('account'))")
    await page.wait_for_selector("#view h2:text('Konto')")

    await page.wait_for_selector("#accUsers .item")
    await page.locator("#accUsers").scroll_into_view_if_needed()
    await shot("liste")
    assert await page.locator("#accUsers .item").count() == 3
    # se en brugers data (kun læsning)
    await page.click("[data-edit='2']")
    await page.click("#auData")
    await page.wait_for_selector("#accUsers details summary:has-text('Samtaler')")
    await page.click("#accUsers details summary:has-text('Samtaler')")
    await page.click("#accUsers summary:has-text('Vis samtalen')")
    await page.locator("#accUsers").scroll_into_view_if_needed()
    await shot("data")
    assert "Hvordan laver jeg lasagne?" in await page.inner_text("#accUsers")
    assert any(c[1] == "/api/admin/users/2/data" for c in calls)
    await page.click("#auBack")
    await page.click("#auBack")
    # godkend den ventende
    await page.click("[data-ok='3']")
    await page.wait_for_function("!document.querySelector(\"[data-ok='3']\")")
    # opret
    await page.click("#auNew")
    await page.fill("#auForm input[name=name]", "Lise")
    await page.fill("#auForm input[name=email]", "lise@x.dk")
    await page.fill("#auForm input[name=assistant]", "Nova")
    await page.locator("#auForm").scroll_into_view_if_needed()
    await shot("ny")
    await page.click("#auForm button[type=submit]")
    await page.wait_for_selector("#auCopy")
    await page.locator("#accUsers").scroll_into_view_if_needed()
    await shot("oprettet")
    text = await page.inner_text("#accUsers pre")
    assert "lise@x.dk" in text and "Adgangskode:" in text
    created = next(c for c in calls if c[0] == "POST" and c[1] == "/api/admin/users")[2]
    assert created["assistant_name"] == "Nova" and created["role"] == "user" and len(created["password"]) >= 12
    await page.click("#auDone")
    # ret: navn, rolle, spær
    await page.click("[data-edit='4']")
    await page.fill("#auEdit input[name=name]", "Lise H")
    await page.select_option("#auEdit select[name=role]", "org_admin")
    await page.select_option("#auEdit select[name=status]", "suspended")
    await page.locator("#auEdit").scroll_into_view_if_needed()
    await shot("ret")
    await page.click("#auEdit button[type=submit]")
    await page.wait_for_selector("[data-edit='4']")
    patch = [c for c in calls if c[0] == "PATCH" and c[1] == "/api/admin/users/4"][-1][2]
    assert patch == {"display_name": "Lise H", "role": "org_admin", "status": "suspended"}, patch
    # ny adgangskode + slet
    await page.click("[data-edit='4']")
    await page.click("#auReset")
    await page.wait_for_selector("#auCopy")
    await page.click("#auDone")
    await page.click("[data-edit='4']")
    await page.click("#auDel")
    await page.wait_for_function("!document.querySelector(\"[data-edit='4']\")")
    assert ("DELETE", "/api/admin/users/4", {}) in calls
    assert not await page.locator("[data-edit='1']").count()   # man kan ikke rette sig selv
    await ctx.close()
    return errors


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        errs = []
        errs += await run(browser, "telefon", {"width": 390, "height": 844})
        errs += await run(browser, "computer", {"width": 1440, "height": 900})
        errs += await run(browser, "fremmed", {"width": 390, "height": 844}, logged_in=False)
        errs += await run(browser, "ny", {"width": 390, "height": 844}, logged_in=False, bound=False)
        errs += await run(browser, "login-computer", {"width": 1440, "height": 900}, logged_in=False, bound=False)
        await browser.close()
    assert not errs, errs
    print("OK: brugeradministration og enhedsbinding")


asyncio.run(main())
