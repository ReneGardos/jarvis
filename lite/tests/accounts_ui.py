"""Browsertest: Konti under Forbindelser – Tilføj Google-konto med ét tryk, flere konti, Log ind med GitHub, fjern, ejerens opsætning.

Kør:  python lite/tests/accounts_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
G = ["gmail", "gcal", "gdrive", "gpeople"]
NAMES = {"gmail": "Gmail", "gcal": "Google Kalender", "gdrive": "Google Drive", "gpeople": "Google Kontakter"}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport, role="super_admin", cp=False):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'%s',email:'r@x'}));" % role)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"google": False, "gh": True, "conns": [], "secrets": {}, "next": ["rene@gmail.com", "firma@success.dk"], "deleted": [], "cp": cp is True, "cpbad": cp == "bad"}

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        out = {}
        if path == "/api/connect/catalog":
            g = {"google_oauth_client_id", "google_oauth_client_secret"} <= set(st["secrets"])
            ms = {"microsoft_oauth_client_id", "microsoft_oauth_client_secret"} <= set(st["secrets"])
            out = {"redirect_uri": API + "/api/connect/callback", "composio": st["cp"], "composio_bad": st.get("cpbad", False), "own": {"google": g, "microsoft": ms, "github": st["gh"]}, "items": [
                {"kind": "microsoft", "name": "Outlook / Microsoft", "ready": ms, "auth": "microsoft"},
                {"kind": "google", "name": "Google-konto", "ready": g or st["cp"], "bundle": G, "via": "composio" if st["cp"] and not g else ""},
                {"kind": "github", "name": "GitHub", "ready": st["gh"]}, {"kind": "bank", "name": "Bank", "ready": False}]}
        elif path == "/api/connect" and req.method == "GET":
            out = st["conns"]
        elif path == "/api/connect/start":
            kind = json.loads(req.post_data)["kind"]
            if kind == "google":
                who = st["next"].pop(0)
                st["conns"] += [{"id": f"{k}-{who}", "kind": k, "name": f"{NAMES[k]} – {who}", "account": who, "status": "ok", "tools": 5} for k in G]
                out = {"auth_url": BASE + f"index.html?forbundet=google&konto={who.replace('@', '%40')}#forbindelser"}
            else:
                st["conns"].append({"id": "github-1", "kind": "github", "name": "GitHub – ReneGardos", "account": "ReneGardos", "status": "ok", "tools": 40})
                out = {"auth_url": BASE + "index.html?forbundet=github&konto=ReneGardos#forbindelser"}
        elif path.startswith("/api/connect/") and req.method == "DELETE":
            cid = path.rsplit("/", 1)[1].replace("%40", "@")
            st["deleted"].append(cid); st["conns"] = [c for c in st["conns"] if c["id"] != cid]
        elif path == "/api/secrets" and req.method == "PUT":
            b = json.loads(req.post_data); st["secrets"][b["name"]] = b["value"]
            pass
        elif path == "/api/mail/account":
            out = {"connected": False}
        elif path == "/api/devices":
            out = []
        elif path == "/api/github/status":
            out = {"connected": True, "installed": True, "app": "jarvis-x", "account": "ReneGardos", "repos": ["ReneGardos/jarvis"]}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html#forbindelser")
    await page.wait_for_selector("[data-svc=google]", timeout=90000)

    if cp == "bad":
        # Composio afviser nøglen: ejeren får besked, og Google kan sættes op med egen app
        await page.wait_for_selector("#acctCpBad")
        assert "afviser nøglen" in await page.inner_text("#acctCpBad")
        assert await page.locator("[data-acct-add=google][data-acct-setup]").count() == 1
        await browser.close(); assert not errors, errors
        return print(f"OK {name}")
    if cp:
        # Composio er slået til: ejeren kan stadig lægge sin egen Google-app ind (ingen mellemmand)
        await page.wait_for_selector("#acctGoogleSetup")
        assert "egen Google-app i stedet for Composio" in await page.inner_text("#acctGoogleSetup summary")
        await page.click("#acctGoogleSetup summary")
        await page.fill("#acctGid", "123-abc.apps.googleusercontent.com"); await page.fill("#acctGsec", "GOCSPX-hemmelig-123")
        await page.click("[data-acct-gsave]")
        await page.wait_for_function("!document.querySelector('#acctGoogleSetup')")
        assert st["secrets"]["google_oauth_client_id"] == "123-abc.apps.googleusercontent.com"
        await browser.close(); assert not errors, errors
        return print(f"OK {name}")

    if role != "super_admin":
        # almindelig bruger: ingen opsætning, kun besked om at ejeren skal slå det til
        assert await page.locator("#acctGoogleSetup").count() == 0 and await page.locator("#acctOneClick").count() == 0
        assert "Ejeren" in await page.inner_text("[data-svc=google]") and await page.locator("[data-svc=google] [data-acct-add]").count() == 0
        await browser.close(); assert not errors, errors
        return print(f"OK {name}")

    # 1) Ejeren slår login til uden mellemmand: Google (JSON-fil), Microsoft (id + hemmelighed)
    assert not await page.locator("#acctImap").is_visible()                  # "anden mail"-formularen er lukket, til man trykker
    assert "Skal slås til" in await page.inner_text("[data-svc=google]") and "Ét tryk" not in await page.inner_text("[data-svc=google]")
    await page.click("[data-acct-add=google]")
    await page.wait_for_selector("#acctGoogleSetup[open]")
    assert (await page.input_value("#acctRedirect")).endswith("/api/connect/callback")
    href = await page.get_attribute("#acctGoogleSetup ol a", "href")             # Googles personlige opsætning (én side, AI-agent-klient)
    assert "auth/overview/personal" in href and "isAgent=true" in href and "clientType=web" in href, href
    await page.set_input_files("[data-acct-gjson]", files=[{"name": "client_secret.json", "mimeType": "application/json",
        "buffer": json.dumps({"web": {"client_id": "123-abc.apps.googleusercontent.com", "client_secret": "GOCSPX-hemmelig-123"}}).encode()}])
    await page.wait_for_selector("[data-acct-add=google]:not([data-acct-setup])")
    assert st["secrets"]["google_oauth_client_id"] == "123-abc.apps.googleusercontent.com"
    await page.click("[data-acct-add=microsoft]")
    await page.wait_for_selector("#acctMsSetup[open]")
    await page.fill("#acctMsId", "kort"); await page.click("[data-acct-mssave]")
    assert "microsoft_oauth_client_id" not in st["secrets"]
    await page.fill("#acctMsId", "1b2c3d4e-0000-4a4a-8b8b-123456789abc"); await page.fill("#acctMsSec", "abc~DEFghiJKLmnoPQRstuVWX")
    await page.click("[data-acct-mssave]")
    await page.wait_for_selector("[data-acct-add=microsoft]:not([data-acct-setup])")
    assert await page.locator("#acctGoogleSetup, #acctMsSetup").count() == 0
    assert "Klar – log ind hos Google" in await page.inner_text("[data-svc=google]")
    # GitHub vises ét sted: login + Jarvis' egen kode i samme kort
    await page.wait_for_selector("[data-gh-dev]:not([hidden])")
    assert "Jarvis' egen kode" in await page.inner_text("[data-svc=github]")
    assert await page.locator(".conn-row[data-row=github]").count() == 0
    if SHOTS: await page.screenshot(path=str(SHOTS / f"acct-{name}-1.png"))

    # 2) Ét tryk → Google-login (simuleret) → tilbage: én konto med fire tjenester
    await page.click("[data-acct-add=google]")
    await page.wait_for_selector(".acct-row")
    assert "rene@gmail.com" in await page.inner_text(".acct-row") and "Gmail · Kalender · Drive · Kontakter" in await page.inner_text(".acct-row")
    assert "forbundet" not in page.url and page.url.endswith("#forbindelser"), page.url
    # 3) Konto nr. 2 og GitHub
    await page.click("[data-acct-add=google]")
    await page.wait_for_function("document.querySelectorAll('.acct-row').length === 2")
    await page.click("[data-acct-add=github]")
    await page.wait_for_function("document.querySelectorAll('.acct-row').length === 3")
    titles = await page.eval_on_selector_all(".svc .acct-row b", "els => els.map(e => e.textContent)")
    assert titles == ["firma@success.dk", "rene@gmail.com", "ReneGardos"], titles
    assert "Forbundet · firma@success.dk, rene@gmail.com" in await page.inner_text("[data-svc=google]")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"acct-{name}-2.png"))
    # 4) Fjern én konto: alle fire tjenester for den konto slettes, den anden bliver
    page.once("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await page.click(".acct-row:has-text('firma@success.dk') [data-acct-del]")
    await page.wait_for_function("document.querySelectorAll('.acct-row').length === 2")
    assert sorted(st["deleted"]) == sorted(f"{k}-firma@success.dk" for k in G), st["deleted"]
    # 5) ingen vandret scroll
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await browser.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 860})
        await run(p, "bruger", {"width": 390, "height": 844}, role="member")
        await run(p, "composio", {"width": 390, "height": 844}, cp=True)
        await run(p, "composio-afvist", {"width": 390, "height": 844}, cp="bad")

asyncio.run(main())
