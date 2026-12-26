"""Browsertest: Forbindelser i Indstillinger (mail, GitHub, Mac) – status, Forbind GitHub med ét tryk, "Jeg er færdig".

Kør:  python lite/tests/settings_conn.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def open_konti(page):
    """Indstillinger → emnet Konti og forbindelser (på telefon skal det åbnes; på computer er det åbent)."""
    for i in range(3):                                   # appen kan stadig være ved at starte – prøv igen
        await page.evaluate("history.replaceState(null, '', '#more-konti'); import('./app.js').then((m) => m.go('more'))")   # åbner emnet direkte
        try:
            await page.wait_for_selector(".set-sec[data-sec=konti]:not([hidden])", timeout=20000)
            await page.wait_for_timeout(1000)                   # forsiden kan blive tegnet færdig lige efter – så prøv igen
            if await page.locator(".set-sec[data-sec=konti]:not([hidden])").count(): break
        except Exception:
            if i == 2: raise


async def run(p, name, viewport, role="super_admin"):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'%s',email:'r@x'}));" % role)
    page = await ctx.new_page()
    errors, posts = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"gh": False}

    async def api(route):
        path = route.request.url[len(API):].split("?")[0]
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        out = {}
        if path == "/api/mail/account":
            out = {"connected": True, "email": "rene@firma.dk"}
        elif path == "/api/devices":
            out = [{"id": 1, "name": "Renés MacBook", "status": "active", "online": False}]
        elif path == "/api/github/status":
            if role != "super_admin":
                return await route.fulfill(status=403, headers=h, body=json.dumps({"detail": "nej"}))
            out = {"connected": st["gh"], "installed": st["gh"], "app": "jarvis-x" if st["gh"] else None, "account": "ReneGardos",
                   "repos": ["ReneGardos/jarvis"] if st["gh"] else [], "manage_url": "https://github.com/settings/installations/1"}
        elif path == "/api/github/start":
            out = {"action": "https://github.com/settings/apps/new?state=s1", "manifest": json.dumps({"name": "Jarvis"})}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    async def gh(route):
        posts.append((route.request.method, route.request.url, route.request.post_data or ""))
        await route.fulfill(status=200, body="<h1>GitHub</h1>", headers={"content-type": "text/html"})

    await ctx.route("https://github.com/**", gh)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, "https://github.com/")) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await open_konti(page)
    await page.wait_for_selector("#connCard .conn-row", timeout=60000)
    rows = await page.eval_on_selector_all("#connCard .conn-row", "els => els.map(e => e.dataset.row)")
    if role == "super_admin":
        assert rows == ["mail", "github", "mac"], rows
        assert "rene@firma.dk" in await page.inner_text("[data-row=mail]")
        assert "offline" in await page.inner_text("[data-row=mac]")
        assert "Ikke forbundet" in await page.inner_text("[data-row=github]")
        # Konti og forbindelser er det første emne i Indstillinger
        first = await page.evaluate("document.querySelector('.set-row').dataset.set")
        assert first == "konti", first
        if SHOTS: await page.screenshot(path=str(SHOTS / f"conn-{name}-1.png"))
        async with ctx.expect_page() as pop:
            await page.click("[data-conn=github]")
        gp = await pop.value
        await gp.wait_for_load_state()
        await gp.close()
        assert posts and posts[0][0] == "POST" and posts[0][1].endswith("state=s1") and "manifest=" in posts[0][2], posts
        await page.wait_for_selector("[data-conn=gh-check]")
        st["gh"] = True
        await page.click("[data-conn=gh-check]")
        await page.wait_for_function("document.querySelector('[data-row=github]').textContent.includes('Jarvis kan ændre sig selv')")
        await page.click("[data-row=github] [data-conn=github]")          # "Åbn Udvikling"
        await page.wait_for_selector("#dvRoot", timeout=15000)
        if SHOTS: await page.screenshot(path=str(SHOTS / f"conn-{name}-2.png"))
    else:
        assert rows == ["mail", "mac"], rows                         # andre brugere ser ikke GitHub
    # eget menupunkt under Indstillinger og konto + egen side + kortet på Konto-siden
    cat = await page.evaluate("""(() => { let c=''; for (const el of document.querySelectorAll('#sheet .sheet-cat, #sheet .mm-grid')) { if (el.classList.contains('sheet-cat')) c=el.textContent.trim(); else if (el.querySelector('[data-tool=forbindelser]')) return c; } return null; })()""")
    assert cat == "Jarvis", cat
    await page.evaluate("import('./app.js').then((m) => m.go('forbindelser'))")
    await page.wait_for_selector("#view h2 >> text=Forbindelser")
    await page.wait_for_selector("#connCard .conn-row")
    await page.wait_for_function("document.querySelector('[data-appver]') && document.querySelector('[data-appver]').textContent !== '…'")
    await page.evaluate("import('./app.js').then((m) => m.go('account'))")
    await page.click("#view [data-go-page=forbindelser]")                    # Konto peger videre i stedet for at vise det samme kort igen
    await page.wait_for_selector("#view #connCard .conn-row", timeout=60000)
    assert await page.locator("#connCard").count() == 1
    await page.evaluate("import('./app.js').then((m) => m.go('account'))")
    await page.wait_for_selector("#view [data-go-page=forbindelser]")
    await open_konti(page)
    await page.wait_for_selector("#connCard [data-row=mail] [data-conn=mail]")
    assert await page.locator("[data-appver]").count() == 1                 # versionen står under Avanceret
    await page.click("#connCard [data-row=mail] [data-conn=mail]")
    await page.wait_for_function("location.hash.includes('mail') || !!document.querySelector('#mx')", timeout=15000)
    assert not errors, errors
    await browser.close()
    print(f"{name}: OK")


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "mobil", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1440, "height": 900})
        await run(p, "bruger", {"width": 1280, "height": 900}, role="user")


asyncio.run(main())
