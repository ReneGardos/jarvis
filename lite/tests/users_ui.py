"""Browsertest af brugere og login (Playwright). Appen serveres fra disken, og Jarvis-serveren er falsk.

Kør:  python lite/tests/users_ui.py [mappe-til-skærmbilleder]
Tjekker:
* ejeren: Brugere-siden (søg, filtre), se data, godkend, opret med invitationslink, ret navn/rolle, adgang pr. bruger,
  brugsoverblik, spær, nyt login-link, log ud overalt og slet
* login-skærmen før brug, en anden konto på en optaget telefon, en ny telefon
* invitationslinket: vælg adgangskode → logget ind → velkomst (assistentens navn, om dig, rundvisning)
* begrænset adgang: dock, menu og sider følger ejerens valg
Ingen JavaScript-fejl undervejs.
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
OWNER = {"id": 1, "email": "rene@x.dk", "name": "René", "role": "super_admin", "status": "active", "features": None, "preferences": {"onboarded": True}}
INVITE = "inv_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport, *, me=OWNER, logged_in=True, bound=True, url="index.html"):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block")
    init = f"localStorage.setItem('jarvis_device_account', '{me['id'] if logged_in else 1}');" if bound else ""
    if logged_in:
        init += f"localStorage.setItem('jarvis_backend_token', 't'); localStorage.setItem('jarvis_backend_user', '{json.dumps(me)}');"
    await ctx.add_init_script(init)
    page = await ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    st = {"me": dict(me), "assistant": "Jarvis"}
    users = [dict(OWNER, created_at="2026-11-01T10:00:00Z", last_login="2026-12-06T18:00:00Z"),
             {"id": 2, "email": "mor@x.dk", "name": "Mor", "role": "user", "status": "active", "features": None, "created_at": "2026-12-01T10:00:00Z", "last_login": None},
             {"id": 3, "email": "ny@x.dk", "name": "Ny Person", "role": "user", "status": "pending", "features": None, "created_at": "2026-12-06T10:00:00Z", "last_login": None}]

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        body = json.loads(req.post_data or "{}") if req.post_data else {}
        calls.append((req.method, path, body))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        ok = lambda d, s=200: route.fulfill(status=s, headers=h, body=json.dumps(d))  # noqa: E731
        if path == "/api/auth/me" and req.method == "GET":
            return await ok(st["me"])
        if path == "/api/auth/me" and req.method == "PATCH":
            st["me"] = {**st["me"], **body}
            return await ok(st["me"])
        if path == "/api/auth/assistant":
            if req.method == "PUT":
                st["assistant"] = body.get("name", st["assistant"])
            return await ok({"id": 1, "name": st["assistant"]})
        if path == "/api/auth/login":
            return await ok({"access_token": "t2", "user": {"id": 2, "email": "mor@x.dk", "role": "user", "name": "Mor"}})
        if path == "/api/auth/invite/check":
            return await ok({"email": "kim@x.dk", "name": "Kim Larsen"}) if body.get("token") == INVITE else await ok({"detail": "Linket er ugyldigt"}, 400)
        if path == "/api/auth/invite/accept":
            st["me"] = {"id": 7, "email": "kim@x.dk", "name": "Kim Larsen", "role": "user", "status": "active", "features": None, "preferences": {}}
            return await ok({"access_token": "t7", "user": st["me"]})
        if path.endswith("/data") and req.method == "GET":
            return await ok({"account": {"email": "mor@x.dk"}, "data": {
                "sync_docs": [{"collection": "conversations", "data": [{"id": "c1", "title": "Opskrift på lasagne", "createdAt": 1765000000000,
                    "messages": [{"role": "user", "content": "Hvordan laver jeg lasagne?", "ts": 1765000000000},
                                 {"role": "assistant", "content": "Start med kødsovsen …", "ts": 1765000001000}]}]},
                              {"collection": "tasks", "data": [{"id": "t1", "title": "Køb ind", "done": False}]}],
                "tasks": [], "memories": [{"id": 1}]}})
        if path.endswith("/usage"):
            return await ok({"last_login": "2026-12-06T17:00:00Z", "last_sync": "2026-12-06T17:05:00Z", "logins_30d": 4,
                             "devices": [{"device": "iPhone", "since": "2026-12-06T17:00:00Z"}], "counts": {"conversations": 12, "memories": 30, "tasks": 5},
                             "messages": 87, "data_kb": 240, "ai_30d": {"calls": 3, "tokens": 9000, "cost_dkk": 0.42}})
        if path.endswith("/invite"):
            return await ok({"invite_token": INVITE, "expires_in_days": 7})
        if path.endswith("/logout") and path.startswith("/api/admin"):
            return await ok({"ok": True})
        if path == "/api/admin/features":
            return await ok([])
        if path == "/api/auth/data-access":
            return await ok([])
        if path == "/api/admin/users" and req.method == "GET":
            return await ok(users)
        if path == "/api/admin/users" and req.method == "POST":
            u = {"id": 4, "email": body["email"], "name": body["display_name"], "role": body["role"], "status": "active",
                 "features": body.get("features"), "created_at": "2026-12-06T19:00:00Z", "last_login": None}
            users.append(u)
            return await ok({**u, **({} if body.get("password") else {"invite_token": INVITE})})
        if path.startswith("/api/admin/users/"):
            uid = int(path.split("/")[4])
            u = next(x for x in users if x["id"] == uid)
            if req.method == "PATCH":
                for k, v in body.items():
                    if k == "all_features":
                        u["features"] = None
                    else:
                        u["name" if k == "display_name" else k] = v
                return await ok(u)
            if req.method == "DELETE":
                users.remove(u)
            return await ok({"ok": True})
        if path == "/api/models":
            return await ok({"models": []})
        if path == "/api/secrets":
            return await ok([])
        if path == "/api/health":
            return await ok({"database": True})
        return await ok({})

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + url)

    async def shot(n):
        if SHOTS:
            await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"), full_page=False)

    async def finish():
        await ctx.close()
        return errors

    # ---------------------------------------------------------------- invitationslink → velkomst
    if url.startswith("index.html#invite="):
        await page.wait_for_selector("#lgInv")
        await page.wait_for_timeout(400)
        assert "Hej Kim" in await page.inner_text("#loginGate")
        await page.fill("#lgInv input[name=password]", "kort")
        assert await page.inner_text("#lgStr") == "For kort – mindst 12 tegn"
        await page.click("#lgInv button[type=submit]")
        assert "mindst 12 tegn" in await page.inner_text("#lgErr")
        await page.fill("#lgInv input[name=password]", "Min-egen-kode-2026")
        assert await page.inner_text("#lgStr") == "Stærk"
        await shot("invitation")
        await page.click("#lgInv button[type=submit]")
        await page.wait_for_selector("#loginGate", state="detached")
        assert "invite" not in page.url                                  # linket fjernes fra adressen
        assert next(c for c in calls if c[1] == "/api/auth/invite/accept")[2] == {"token": INVITE, "new_password": "Min-egen-kode-2026"}
        await page.wait_for_selector("#welcome .wl-card")
        await page.wait_for_timeout(350)
        await shot("velkomst-1")
        await page.click("#welcome [data-name='Nova']")
        await page.click("#wlNext")
        await page.fill("#wlFirma", "Sygeplejerske")
        await page.click("#welcome [data-use='Arbejde']")
        await page.click("#welcome [data-use='Træning']")
        await shot("velkomst-2")
        await page.click("#wlNext")
        await page.wait_for_selector("#welcome .wl-tour")
        await shot("velkomst-3")
        await page.click("#wlNext")
        await page.wait_for_selector("#welcome", state="detached")
        await page.wait_for_function("document.body.dataset.tab === 'chat'")
        assert st["assistant"] == "Nova"
        assert st["me"]["preferences"].get("onboarded") is True
        ident = await page.evaluate("import('./core.js').then((c) => [c.identity(), c.state.settings.profile.firma, c.state.settings.profile.om])")
        assert ident[0] == "Du er Nova, Kim Larsens personlige AI.", ident
        assert ident[1] == "Sygeplejerske" and "arbejde, træning" in ident[2], ident
        assert (await page.inner_text(".top .brand")).startswith("Nova")
        await page.wait_for_timeout(300)
        await shot("efter-velkomst")
        return await finish()

    # ---------------------------------------------------------------- login-skærmen
    if not logged_in:
        await page.wait_for_selector("#loginGate #lgForm")
        assert await page.evaluate("getComputedStyle(document.querySelector('#view')).visibility") == "hidden"
        await page.wait_for_timeout(450)
        await shot("login")
        await page.fill("#lgForm input[name=email]", "mor@x.dk")
        await page.fill("#lgForm input[name=password]", "x")
        await page.click("#lgForm button[type=submit]")
        if bound:  # en anden konto prøver at logge ind på René's telefon
            await page.wait_for_selector("#lgWipe")
            await shot("enhed-optaget")
            assert await page.evaluate("localStorage.getItem('jarvis_backend_token')") is None
            assert any(c[1] == "/api/auth/logout" for c in calls)
        else:      # ny telefon: login lykkes, og appen kommer frem
            await page.wait_for_selector("#loginGate", state="detached")
            assert await page.evaluate("getComputedStyle(document.querySelector('#view')).visibility") == "visible"
            assert await page.evaluate("localStorage.getItem('jarvis_device_account')") == "2"
        return await finish()

    await page.wait_for_load_state("networkidle")   # appen åbner selv forsiden ved start – vent på den først

    # ---------------------------------------------------------------- begrænset bruger
    if me["role"] == "user":
        await page.wait_for_function("document.querySelector('#tabs [data-tab=\"tasks\"]')")
        assert await page.inner_text("#tabs [data-tab='tasks']") == "Opgaver"
        assert await page.locator("#tabs [data-tab='agents']").count() == 0
        hidden = await page.evaluate("['company','mail','users','dev','firma','uvaerdi'].map((t) => document.querySelector(`#sheet [data-tool='${t}']`)?.classList.contains('hidden'))")
        assert hidden == [True, True, True, True, False, False], hidden
        await page.evaluate("import('./app.js').then((m) => m.go('agents'))")
        await page.wait_for_function("document.body.dataset.tab === 'home'")
        await page.click("#tabs [data-tab='menu']")
        await page.wait_for_timeout(400)
        await shot("menu")
        return await finish()

    # ---------------------------------------------------------------- ejeren styrer brugere
    await page.evaluate("import('./app.js').then((m) => m.go('account'))")
    await page.wait_for_selector("#tmGo")
    await page.click("#tmGo")
    await page.wait_for_selector(".tm-card")
    await shot("liste")
    assert await page.locator(".tm-card").count() == 3
    await page.fill("#tmQ", "mor")
    assert await page.locator(".tm-card").count() == 1
    await page.fill("#tmQ", "")
    # detaljer: brug + adgang + data
    await page.click("[data-open='2']")
    await page.wait_for_selector("#tmSheet .tm-stats")
    assert "87" in await page.inner_text("#tmUsage") and "iPhone" in await page.inner_text("#tmUsage")
    await shot("detalje")
    await page.locator("#tmAccess").scroll_into_view_if_needed()
    await page.click("#tmAccess .tm-sw-all")                   # slå "Alt" fra …
    await page.click("#tmAccess label:has([data-feat='agents'])")  # … og fjern Agenter
    await page.click("#tmAccess label:has([data-feat='mail'])")
    await shot("adgang")
    await page.click("#tmAccess button[type=submit]")
    await page.wait_for_function("document.querySelector('.tm-list')?.textContent.includes('5 af 7 dele')")
    feat = [c for c in calls if c[0] == "PATCH" and c[1] == "/api/admin/users/2"][-1][2]
    assert feat == {"features": ["firma", "byggeri", "bolig", "web", "computer"]}, feat
    await page.click("[data-act='data']")
    await page.wait_for_selector("#tmSheet [data-conv='0']")
    await page.click("[data-conv='0']")
    await page.wait_for_selector("#tmSheet .tm-bub.me")
    await shot("samtale")
    assert "Hvordan laver jeg lasagne?" in await page.inner_text("#tmSheet")
    await page.click("#tmSheet [data-back]")
    await page.click("#tmSheet [data-close]")
    # godkend den ventende direkte fra listen
    await page.click("[data-ok='3']")
    await page.wait_for_function("!document.querySelector(\"[data-ok='3']\")")
    # opret med invitationslink (standard)
    await page.click("#tmNew")
    await page.fill("#tmForm input[name=name]", "Lise")
    await page.fill("#tmForm input[name=email]", "ikke-en-mail")
    await page.click("#tmForm button[type=submit]")
    assert "gyldig e-mail" in await page.inner_text("#tmErr")
    assert not any(c[0] == "POST" and c[1] == "/api/admin/users" for c in calls)
    await page.fill("#tmForm input[name=email]", "lise@x.dk")
    await shot("ny")
    await page.click("#tmForm button[type=submit]")
    await page.wait_for_selector("#tmSheet .tm-link-code")
    await shot("invitation-klar")
    assert f"#invite={INVITE}" in await page.inner_text("#tmSheet .tm-link-code")
    created = next(c for c in calls if c[0] == "POST" and c[1] == "/api/admin/users")[2]
    assert "password" not in created and "features" not in created and created["role"] == "user", created
    await page.click("#tmSheet [data-close]")
    # ret navn og rolle
    await page.click("[data-open='4']")
    await page.wait_for_selector("#tmSheet .tm-hero")
    await page.fill("#tmEdit input[name=name]", "Lise H")
    await page.click("#tmEdit [data-role='org_admin']")
    await page.click("#tmEdit button[type=submit]")
    await page.wait_for_function("document.querySelector('#tmSheet .tm-hero h3')?.textContent === 'Lise H'")
    assert [c for c in calls if c[0] == "PATCH" and c[1] == "/api/admin/users/4"][-1][2] == {"display_name": "Lise H", "role": "org_admin"}
    assert "altid adgang til alt" in await page.inner_text("#tmSheet")
    # spær, nyt login-link, log ud overalt
    await page.click("[data-act='block']")
    await page.click("#tmConfirm [data-yes]")
    await page.wait_for_selector("[data-act='open']")
    await page.click("[data-act='invite']")
    await page.click("#tmConfirm [data-yes]")
    await page.wait_for_selector("#tmSheet .tm-link-code")
    await page.click("#tmSheet [data-back]")
    await page.click("[data-act='logout']")
    await page.click("#tmConfirm [data-yes]")
    await page.wait_for_function("document.body.textContent.includes('logget ud overalt')")
    assert any(c[0] == "POST" and c[1] == "/api/admin/users/4/logout" for c in calls)
    # slet: låst, til e-mailen er skrevet
    await page.wait_for_selector("[data-act='delete']")
    await page.click("[data-act='delete']")
    assert await page.is_disabled("#tmConfirm [data-yes]")
    await page.fill("#tmConfirm input", "lise@x.dk")
    await page.click("#tmConfirm [data-yes]")
    await page.wait_for_selector("#tmSheet", state="detached")
    assert ("DELETE", "/api/admin/users/4", {}) in calls
    # sig selv: ingen handlinger, kun vej til Konto
    await page.click("[data-open='1']")
    await page.wait_for_selector("#tmToAcc")
    assert await page.locator("#tmSheet [data-act]").count() == 0
    return await finish()


async def main():
    phone, pc = {"width": 390, "height": 844}, {"width": 1440, "height": 900}
    limited = {"id": 2, "email": "mor@x.dk", "name": "Mor", "role": "user", "status": "active", "features": ["firma", "byggeri"], "preferences": {"onboarded": True}}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        errs = []
        errs += await run(browser, "telefon", phone)
        errs += await run(browser, "computer", pc)
        errs += await run(browser, "fremmed", phone, logged_in=False)
        errs += await run(browser, "ny", phone, logged_in=False, bound=False)
        errs += await run(browser, "login-computer", pc, logged_in=False, bound=False)
        errs += await run(browser, "invitation", phone, logged_in=False, bound=False, url=f"index.html#invite={INVITE}")
        errs += await run(browser, "invitation-computer", pc, logged_in=False, bound=False, url=f"index.html#invite={INVITE}")
        errs += await run(browser, "begraenset", phone, me=limited)
        await browser.close()
    assert not errs, errs
    print("OK: brugere, login, invitation, velkomst og adgang")


asyncio.run(main())
