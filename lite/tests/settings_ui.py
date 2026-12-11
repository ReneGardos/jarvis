"""Browsertest: Indstillinger – oversigt, emner, søgning, tilbage, ingen vandret scroll (telefon og computer).

(Fake server genbrugt fra accounts_ui.py.) Konti under Forbindelser – Tilføj Google-konto med ét tryk, flere konti, Log ind med GitHub, fjern, ejerens opsætning.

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


async def run(p, name, viewport, role="super_admin"):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'%s',email:'r@x'}));" % role)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"google": False, "gh": True, "conns": [], "secrets": {}, "next": ["rene@gmail.com", "firma@success.dk"], "deleted": []}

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
            out = {"redirect_uri": API + "/api/connect/callback", "composio": False, "own": {"google": g, "microsoft": ms, "github": st["gh"]}, "items": [
                {"kind": "microsoft", "name": "Outlook / Microsoft", "ready": ms, "auth": "microsoft"},
                {"kind": "google", "name": "Google-konto", "ready": g, "bundle": G},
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
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    for i in range(3):                                   # forsiden kan blive tegnet færdig lige efter start – så åbn igen
        await page.evaluate("import('./app.js').then(m => m.go('more'))")
        await page.wait_for_selector(".set-row[data-set=konti]", timeout=30000)
        await page.wait_for_timeout(1000)
        if await page.locator(".set-row[data-set=konti]").count(): break
    wide = viewport["width"] >= 900
    # oversigt: 7 emner med kort status
    assert await page.locator(".set-row[data-set]").count() == 8 and await page.locator(".set-pages [data-go-page=account]").count() == 1
    await page.wait_for_function("document.querySelector('[data-sum=data]').textContent.length > 0")
    assert "Ingen backup endnu" in await page.inner_text("[data-sum=data]")
    assert "Server" in await page.inner_text("[data-sum=ai]")
    if wide:
        assert await page.locator(".set-sec[data-sec=konti]").is_visible()      # computer: første emne åbent ved siden af listen
    else:
        assert await page.locator(".set-main").is_hidden()
    if SHOTS: await page.screenshot(path=str(SHOTS / f"set-{name}-1.png"))
    # Konti: Google-kort + opsummering
    await page.click(".set-row[data-set=konti]")
    await page.wait_for_selector(".set-sec[data-sec=konti] [data-svc=google]")
    assert await page.locator(".set-sec[data-sec=konti]").is_visible()
    await page.wait_for_function("document.querySelector('[data-sum=konti]').textContent !== 'Henter…'")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"set-{name}-2.png"))
    # tilbage + søgning
    if not wide:
        await page.click(".set-sec[data-sec=konti] [data-set-home]")
        await page.wait_for_selector("#setHome", state="visible")
    await page.fill("#setQ", "backup")
    assert await page.locator(".set-row[data-set]:not([hidden])").count() == 1 and await page.locator(".set-pages").is_hidden()
    await page.press("#setQ", "Enter")
    await page.wait_for_selector(".set-sec[data-sec=data]:not([hidden])")
    await page.click("#exp")
    await page.wait_for_function("!document.querySelector('[data-sum=data]').textContent.includes('Ingen backup')")
    if not wide: await page.click(".set-sec[data-sec=data] [data-set-home]")
    await page.fill("#setQ", "zzzz")
    assert await page.locator("#setNone").is_visible()
    await page.fill("#setQ", "")
    assert await page.locator(".set-pages").is_visible()                  # "Andre sider" kommer tilbage efter søgning
    # AI: lokale modeller hentes ikke i server-tilstand, før man åbner dem
    await page.click(".set-row[data-set=ai]")
    await page.wait_for_selector(".set-sec[data-sec=ai]:not([hidden])")
    assert not await page.locator("#localModels").get_attribute("open") and "Henter modelkatalog" in await page.text_content("#models")
    # Udseende virker stadig
    await page.click(".set-row[data-set=udseende]") if wide else (await page.click(".set-sec[data-sec=ai] [data-set-home]"), await page.click(".set-row[data-set=udseende]"))
    await page.click("[data-theme-pick=guld]")
    assert await page.evaluate("document.documentElement.dataset.theme") == "guld"
    await page.click(".set-row[data-set=avanceret]") if wide else (await page.click(".set-sec[data-sec=udseende] [data-set-home]"), await page.click(".set-row[data-set=avanceret]"))
    await page.wait_for_selector("#verSlot [data-update]")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"set-{name}-3.png"), full_page=True)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await page.evaluate("import('./app.js').then(m => m.go('more'))")
    await page.wait_for_selector(".set-row[data-set=assistent]")
    # Din assistent: navn og personlighed gemmes og kommer med i hver samtale
    await page.evaluate("document.querySelector('.set-row[data-set=assistent]').click()")
    await page.wait_for_selector(".set-sec[data-sec=assistent]:not([hidden]) #aName")
    await page.fill("#aName", "FRIDAY")
    await page.select_option("#aPers", "direkte")
    await page.fill("#aInstr", "Kald mig René.")
    await page.click("#aSave")
    await page.wait_for_function("import('./core.js').then(c => c.state.settings.assistantName === 'FRIDAY')")
    ident = await page.evaluate("import('./core.js').then(c => c.identity())")
    assert ident.startswith("Du er FRIDAY,") and "direkte og ærlig" in ident and "Kald mig René." in ident, ident
    # Hukommelse: en antagelse vises som antagelse, kan bekræftes, og systemteksten mærker den indtil da
    await page.evaluate("""import('./core.js').then(({ state, save }) => { state.memories = [
        { id: 'g1', content: 'Foretrækker korte svar', auto: true, certainty: 'antaget', kind: 'praeference', createdAt: Date.now() },
        { id: 'g2', content: 'Er på ferie i næste uge', auto: true, certainty: 'sagt', kind: 'midlertidig', createdAt: Date.now() - 9 * 86400000 }]; save('memories'); })""")
    ctx_txt = await page.evaluate("import('./core.js').then(c => c.searchMemories('korte svar ferie', 6).map(m => m.content).join('|'))")
    assert "Foretrækker korte svar" in ctx_txt and "ferie" not in ctx_txt, ctx_txt                   # udløbet midlertidigt minde bruges ikke
    await page.evaluate("import('./app.js').then(m => m.go('more'))")                              # tegn siden igen med de nye minder
    await page.wait_for_selector(".set-row[data-set=mig]")
    await page.evaluate("document.querySelector('.set-row[data-set=mig]').click()")
    await page.wait_for_selector("#mems .mem-item[data-id=g1] [data-ok]", state="attached")
    assert "Antagelse" in await page.inner_text("#mems .mem-item[data-id=g1]")
    await page.evaluate("document.querySelector('#mems .mem-item[data-id=g1] [data-ok]').click()")
    await page.wait_for_function("!document.querySelector('#mems .mem-item[data-id=g1] [data-ok]')")
    assert "Bekræftet" in await page.inner_text("#mems .mem-item[data-id=g1]")
    await browser.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 860})

asyncio.run(main())
