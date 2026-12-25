"""Browsertest af udviklingsvinduet (Playwright). Appen serveres fra disken, og Jarvis-serveren er falsk.

Kør:  python lite/tests/dev_ui.py [mappe-til-skærmbilleder]
Tjekker: tom session med eksempler, vedhæft fil, Peg på et element i preview'et, Flyt et element (træk og slip),
send → gren + PR, ændringer/diff/test vises, Udgiv er låst til testene er grønne, udgivelse, og ingen JavaScript-fejl.
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
BRANCH = "jarvis/selv-guld-knap-abc123"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    if path.startswith("__preview__/"):          # service workeren er slået fra her: lad som om grenen = disken
        path = "/".join(path.split("/")[4:]) or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


def session(checks):
    return {"branch": BRANCH, "pr": 51, "url": "https://github.com/ReneGardos/jarvis/pull/51", "title": "Gør Gem-knappen guld",
            "state": "open", "mergeable": True, "sha": "abcdef1234567",
            "files": [{"path": "lite/style.css", "status": "modified", "additions": 3, "deletions": 1,
                       "patch": "@@ -1,3 +1,5 @@\n-.btn{}\n+.btn{background:#D4AF37}\n+/* guld */\n context"},
                      {"path": "lite/sw.js", "status": "modified", "additions": 1, "deletions": 1, "patch": "@@\n-v84\n+v85"}],
            "messages": [{"role": "user", "text": "Gør Gem-knappen guld"},
                         {"role": "assistant", "text": "Gem-knappen er nu guld (#D4AF37).\n\nFiler: `lite/style.css`, `lite/sw.js`"}],
            "checks": {"state": checks, "runs": [{"id": 1, "name": "js", "status": "completed" if checks != "pending" else "in_progress",
                                                  "conclusion": "success" if checks == "success" else None, "url": "https://x"}]},
            "sensitive": [], "preview": {"sha": "abcdef1234567", "repo": "ReneGardos/jarvis", "lite": True, "server": False}}


async def run(browser, name, viewport, mobile):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block",
                                    user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile" if mobile else None)
    await ctx.add_init_script("""
      localStorage.setItem('jarvis_backend_token', 't');
      localStorage.setItem('jarvis_backend_user', JSON.stringify({email: 'rene@x.dk', role: 'super_admin'}));
    """)
    page = await ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    st = {"started": False, "checks": "pending", "gh": False,
          "auto": {"on": True, "publish": False, "goal": "", "wishes": [], "current": None, "log": [{"at": "2026-12-25T21:00:00+00:00", "text": "Byggede en genvej"}],
                   "waiting": [{"branch": BRANCH, "pr": 50, "title": "Hurtigere forside", "why": "Mindre ventetid"}], "last_start": None}}

    async def api(route):
        req = route.request
        path = req.url[len(API):]
        body = json.loads(req.post_data or "{}") if req.method == "POST" else {}
        calls.append((req.method, path.split("?")[0], body))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        ok = lambda d, s=200: route.fulfill(status=s, headers=h, body=json.dumps(d))  # noqa: E731
        if path == "/api/github/status":
            return await ok({"connected": st["gh"], "installed": st["gh"], "app": "jarvis-ab12" if st["gh"] else None, "account": "ReneGardos",
                             "repos": ["ReneGardos/jarvis"] if st["gh"] else [], "manage_url": "https://github.com/settings/installations/1"})
        if path == "/api/github/start":
            return await ok({"action": "https://github.com/settings/apps/new?state=abc", "manifest": json.dumps({"name": "Jarvis ab12"})})
        if path == "/api/selfdev":
            return await ok({"repo": "ReneGardos/jarvis", "sessions": [{"branch": BRANCH, "pr": 51, "title": "Gør Gem-knappen guld", "url": "u"}] if st["started"] else []})
        if path == "/api/selfdev/start":
            await asyncio.sleep(0.4)
            st["started"] = True
            return await ok({"branch": BRANCH, "pr": 51, "summary": "Gem-knappen er nu guld", "changed": ["lite/style.css", "lite/sw.js"],
                             "commit": {"sha": "abcdef1"}, "sensitive": [], "plan": "1. CSS"})
        if path.startswith("/api/selfdev/session"):
            return await ok(session(st["checks"]))
        if path.startswith("/api/selfdev/auto"):
            if path.endswith("/run"):
                return await ok({"did": "started", "log": "Byggede en ny knap", "auto": st["auto"]})
            for k in ("on", "publish", "goal"):
                if k in body: st["auto"][k] = body[k]
            if body.get("wish"): st["auto"]["wishes"].append(body["wish"])
            return await ok(st["auto"])
        if path == "/api/selfdev/merge":
            return await ok({"merged": True, "deploy": ["Appen udgives på GitHub Pages om ca. 1-2 minutter"], "files": ["lite/style.css"]})
        return await ok({})

    gh_posts = []

    async def github_com(route):
        gh_posts.append((route.request.method, route.request.url, route.request.post_data or ""))
        await route.fulfill(status=200, body="<h1>GitHub</h1>", headers={"content-type": "text/html"})
    await ctx.route("https://github.com/**", github_com)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, "https://github.com/")) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html#dev")
    await page.wait_for_selector("#dvRoot")
    # GitHub er ikke forbundet: kortet vises, Send er spærret, og "Forbind GitHub" sender manifestet til GitHub
    await page.wait_for_selector(".dev-gh [data-gh=connect]")
    await page.fill("#dvIn", "test")
    await page.click("#dvSend")
    assert not any(c[1] == "/api/selfdev/start" for c in calls)
    async with ctx.expect_page() as popup:
        await page.click(".dev-gh [data-gh=connect]")
    gp = await popup.value
    await gp.wait_for_load_state()
    assert gh_posts and gh_posts[0][0] == "POST" and gh_posts[0][1].endswith("state=abc") and "manifest=" in gh_posts[0][2], gh_posts
    await gp.close()
    await page.wait_for_selector(".dev-gh [data-gh=check]")
    st["gh"] = True
    await page.click(".dev-gh [data-gh=check]")
    await page.wait_for_selector(".dev-gh", state="detached")
    await page.wait_for_selector("#toast.hidden", state="attached", timeout=8000)   # beskeden må ikke dække preview'et
    await page.fill("#dvIn", "")
    await page.wait_for_selector(".dev-empty [data-ex]")
    assert await page.locator(".dev-empty [data-ex]").count() == 4

    # Selvkørende udvikling: til/fra, ønsker og "byg nu"
    await page.click(".da-card > summary")
    assert await page.is_checked("[data-auto=on]") and not await page.is_checked("[data-auto=publish]")
    await page.fill(".da-add input", "Lav en huskeliste til byggepladsen")
    await page.click(".da-add button")
    await page.wait_for_selector(".da-wish >> text=huskeliste")
    await page.click("[data-run]")
    await page.wait_for_selector("#toast >> text=Byggede en ny knap")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"dev-{name}-0-auto.png"))
    await page.wait_for_selector("#toast.hidden", state="attached", timeout=9000)
    await page.click(".da-card > summary")

    # Preview-iframen indlæser appen (uden service worker → advarsel om at grenens filer ikke kunne hentes)
    if mobile:
        await page.click(".dev-tabs [data-p=preview]")
    frame_el = await page.wait_for_selector("#dvFrame", state="attached")
    frame = await frame_el.content_frame()
    await frame.wait_for_selector("#tabs", timeout=20000)
    await page.wait_for_timeout(600)
    src = await frame_el.get_attribute("src")
    assert "__preview__/ReneGardos/jarvis/main/" in src, src

    # Peg: tryk på et element i preview'et → bliver vedhæftet beskeden
    await page.click("#dvPick")
    assert "Peg:" in await page.inner_text("#dvPNote")
    btn = frame.locator("#tabs [data-tab=chat]")
    await btn.click()
    await page.wait_for_selector(".dev-chip", timeout=5000)
    chip = await page.locator(".dev-chip").first.inner_text()
    assert chip.startswith("Element:") and "button" in chip, chip   # knappen – ikke ikonet inde i den
    if mobile:                                       # på telefonen skifter den til chatten efter et tryk
        assert await page.evaluate("document.querySelector('#dvRoot').dataset.pane") == "chat"
        await page.click(".dev-tabs [data-p=preview]")
    await page.click("#dvMove")                      # skift direkte fra Peg til Flyt
    a = await frame.locator("#tabs [data-tab=home]").bounding_box()
    b = await frame.locator("#tabs [data-tab=agents]").bounding_box()
    pt = lambda bx, fx=0.5: (bx["x"] + bx["width"] * fx, bx["y"] + bx["height"] / 2)  # noqa: E731  (boksene er i sidens koordinater)
    await page.mouse.move(*pt(a)); await page.mouse.down()
    for i in range(1, 9):
        x0, y0 = pt(a); x1, y1 = pt(b, 0.85)
        await page.mouse.move(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8)
    await page.mouse.up()
    await page.wait_for_function("[...document.querySelectorAll('.dev-chip')].some(c => c.textContent.includes('Flyt'))", timeout=5000)
    order = await frame.evaluate("[...document.querySelectorAll('#tabs [data-tab]')].map(b => b.dataset.tab).join(',')")
    assert order.index("agents") < order.index("home"), order    # elementet blev flyttet i preview'et
    await page.click("#dvMove")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"dev-{name}-1-preview.png"))

    # Vedhæft en fil og send
    if mobile:
        await page.click(".dev-tabs [data-p=chat]")
    await page.set_input_files("#dvFile", files=[{"name": "noter.md", "mimeType": "text/markdown", "buffer": b"# Guld\nBrug #D4AF37"}])
    await page.wait_for_function("[...document.querySelectorAll('.dev-chip')].length === 3")
    await page.fill("#dvIn", "Gør Gem-knappen guld")
    await page.click("#dvSend")
    await page.wait_for_selector(".dev-work")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"dev-{name}-2-arbejder.png"))
    await page.wait_for_selector(".dev-msg.bot >> text=Gem-knappen er nu guld", timeout=10000)
    start = next(c for c in calls if c[1] == "/api/selfdev/start")[2]
    kinds = sorted(x["kind"] for x in start["attachments"])
    assert kinds == ["element", "file", "move"], kinds
    assert start["instruction"] == "Gør Gem-knappen guld"
    assert await page.locator(".dev-chip").count() == 0

    # Ændringer: diff, tests kører → Udgiv låst
    if mobile:
        await page.click(".dev-tabs [data-p=changes]")
    await page.wait_for_selector("#dvMerge")
    assert await page.locator("#dvMerge").is_disabled()
    assert "Testene kører" in await page.locator("#dvChanges .badge").inner_text()
    await page.click(".dev-files summary >> nth=0")
    assert await page.locator(".dev-diff .add").count() >= 2
    src = await page.get_attribute("#dvFrame", "src")
    assert "__preview__/ReneGardos/jarvis/abcdef1234567/" in src, src           # preview skiftede til grenens commit

    # Testene bliver grønne → Udgiv
    st["checks"] = "success"
    await page.click("#dvRef")
    await page.wait_for_function("document.querySelector('#dvMerge') && !document.querySelector('#dvMerge').disabled")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"dev-{name}-3-klar.png"))
    await page.click("#dvMerge")
    await page.wait_for_function("!document.querySelector('#dvMerge')")
    assert any(c[1] == "/api/selfdev/merge" and c[2]["branch"] == BRANCH for c in calls)
    if mobile:
        await page.click(".dev-tabs [data-p=chat]")
    await page.wait_for_selector(".dev-msg.bot >> text=Udgivet")
    assert not errors, errors
    await ctx.close()
    print(f"{name}: OK ({len(calls)} serverkald)")


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await run(browser, "computer", {"width": 1440, "height": 900}, False)
        await browser.close()


asyncio.run(main())
