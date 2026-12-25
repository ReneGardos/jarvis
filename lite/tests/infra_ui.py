"""Browsertest: siden "Infrastruktur" (telefon + computer).

Den enkle side (uden Mac): fire værktøjer · Forbind Google → login → tilbage på siden med tal, råd og et sikkert link,
når Google mangler et API · Opslag skrives og deles via telefonens Del-menu (tekst kopieres også) · Video og billeder
åbner appens egne værktøjer · Telefonen viser notifikationer og ærlig besked om styring af andre apps.
Avanceret (Mac):
Global oversigt fra /api/infra/status · seks motorpaneler · åbn Telefoner → Tilføj iPhone viser nøglen én gang og
vejledningen · tilladelser gemmes · Fjern adgang · Medier → Ny video opretter projekt og starter rendering ·
Sociale medier → Godkend kalder approve · ingen vandret scroll, ingen JS-fejl.

Kør:  python lite/tests/infra_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"

CAP = lambda kind, d, r="LOW", ap=False: {"kind": kind, "worker": kind.split(".")[0], "risk": 0, "risk_name": r, "description": d, "local_only": True, "services": [], "needs_approval": ap}
STATUS = {"zero_cost_mode": True, "serverless": False, "phones": 1, "google_properties": 1, "browser_sessions": 0, "time": "2026-12-12T20:00:00+00:00",
          "resources": {"os": "darwin", "arch": "arm64", "metal": True, "cpu_count": 8, "cpu_percent": 14.0, "mem_used_percent": 58.0, "mem_available_gb": 6.7,
                        "mem_total_gb": 16.0, "disk_free_gb": 210.0, "tools": {"ffmpeg": "/opt/homebrew/bin/ffmpeg", "adb": "/opt/homebrew/bin/adb", "ollama": "/usr/local/bin/ollama", "docker": "/usr/local/bin/docker"}},
          "workers": [{"id": "renes-mac:4242", "online": True, "workers": ["computer", "phone", "google", "social", "media", "cloud"], "serverless": False, "at": "2026-12-12T19:59:00+00:00"}],
          "queue": {"queue": 1, "active": 1, "waiting_approval": 1, "failed": 0, "completed": 7, "per_worker": {}},
          "engines": {
              "computer": {"name": "Computer", "counts": {"completed": 3}, "current": [], "pending_approvals": 0, "recent": [], "errors": [], "capabilities": [CAP("computer.read", "Læs en hjemmeside")], "online_workers": 1},
              "phone": {"name": "Telefoner", "counts": {}, "current": [], "pending_approvals": 0, "recent": [], "errors": [], "capabilities": [], "online_workers": 1},
              "google": {"name": "Google", "counts": {"completed": 2}, "current": [], "pending_approvals": 0, "recent": [], "errors": [], "capabilities": [], "online_workers": 1},
              "social": {"name": "Sociale medier", "counts": {"waiting_approval": 1}, "current": [], "pending_approvals": 1, "recent": [], "errors": [], "capabilities": [CAP("social.publish", "Udgiv opslag", "HIGH", True)], "online_workers": 1},
              "media": {"name": "Medier", "counts": {"running": 1, "queued": 1}, "current": [{"id": 9, "kind": "media.render_video", "title": "Render \"Jul\"", "status": "running", "error": "", "result": None}],
                        "pending_approvals": 0, "recent": [], "errors": [], "capabilities": [], "online_workers": 1},
              "cloud": {"name": "Mac-server og cloud", "counts": {"completed": 2}, "current": [], "pending_approvals": 0, "recent": [], "errors": [], "capabilities": [], "online_workers": 1}}}
PHONES = {"phones": [{"id": 3, "name": "Renés iPhone", "platform": "ios", "status": "active", "online": True, "last_seen_at": "2026-12-12T19:40:00+00:00",
                      "permissions": ["ask", "notify", "share"], "available_permissions": {"ask": {"label": "Spørg Jarvis fra genvejen", "risk": "LOW"},
                      "share": {"label": "Del tekst, links og filer til Jarvis", "risk": "LOW"}, "notify": {"label": "Modtag notifikationer", "risk": "LOW"},
                      "workflows": {"label": "Start godkendte rutiner", "risk": "MEDIUM"}, "approvals": {"label": "Se og godkende ventende handlinger", "risk": "HIGH"}},
                      "capabilities": {}, "serial": "", "bridge_id": None, "pending_approvals": 0, "workflows": []}],
          "bridges": [{"id": 1, "name": "MacBook", "online": True, "android": True, "version": "1.4.0", "outdated": True, "can_update": True}], "latest": "1.6.0",
          "capabilities": {"ios": {"supported": ["Spørg Jarvis"], "unsupported": ["Fjernstyring af andre apps eller skærmen (iOS' sandkasse tillader det ikke)"]},
                           "android": {"supported": ["Skærmbillede"], "unsupported": []}}}
POSTS = {"posts": [], "calendar": {"draft": [{"id": 5, "title": "Jul", "body": "Glædelig jul", "platforms": ["facebook"], "status": "draft", "publications": []}],
                                   "awaiting_approval": [], "scheduled": [], "published": [], "failed": []}}
PLATFORMS = [{"key": "facebook", "name": "Facebook-side", "limits": "Kun Facebook-sider", "connected": True, "trusted": False},
             {"key": "instagram", "name": "Instagram", "limits": "Professionel konto", "connected": False, "trusted": False}]


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("window.__shared=[];window.__copied=[];navigator.share=async(d)=>{window.__shared.push({text:d.text,files:(d.files||[]).length})};"
                              "navigator.canShare=()=>true;Object.defineProperty(navigator,'clipboard',{value:{writeText:async(t)=>{window.__copied.push(t)}}});")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    calls, polls = [], []
    g = {"connected": False}
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}

    async def api(route):
        u, m = urlsplit(route.request.url), route.request.method
        if m == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        calls.append((m, u.path, route.request.post_data))
        body = {"/api/health": {"version": "3.0.0-dev", "database": True}, "/api/infra/status": STATUS, "/api/infra/phones": PHONES,
                "/api/infra/social/platforms": PLATFORMS, "/api/infra/social/posts": POSTS, "/api/infra/media/projects": [],
                "/api/infra/zero-cost": {"zero_cost_mode": True, "services": [{"service": "e2b", "class": "paid", "engine": "computer", "note": "E2B", "active_allowed": False}]},
                "/api/jobs/live": {"unchanged": True}}.get(u.path)
        if u.path == "/api/infra/google/overview":
            if not g["connected"]:
                body = {"connected": False, "can_connect": True, "sites": [], "errors": []}
            else:
                err = [] if "refresh=1" in (u.query or "") else ["Et Google-API, Jarvis skal bruge, er ikke slået til i dit Google Cloud-projekt endnu: "
                                                                  "https://console.developers.google.com/apis/api/analyticsdata.googleapis.com/overview?project=42. Vent et minut efter, og tryk Prøv igen."]
                body = {"connected": True, "accounts": ["rene@gmail.com"], "errors": err, "sites": [
                    {"id": 1, "name": "successcleaning.dk", "site_url": "sc-domain:successcleaning.dk", "has_search": True, "has_analytics": "refresh=1" in (u.query or ""),
                     "period": "2026-11-19 – 2026-12-16", "fetched_at": "2026-12-20T21:00:00+00:00",
                     "search": {"now": {"clicks": 1234, "impressions": 45210, "ctr": 0.027, "position": 9.4}, "change_pct": {"clicks": 12.4, "impressions": -3.2}},
                     "visits": {"users": 812, "sessions": 1103, "change_pct": {"activeUsers": 8.0, "sessions": None}, "trend": "stigende"} if "refresh=1" in (u.query or "") else None,
                     "top_queries": [{"query": "vinduespudser odense", "clicks": 210, "impressions": 3100, "position": 3.1}],
                     "almost": [{"query": "hovedrengøring odense", "impressions": 900, "position": 8.2}],
                     "sources": [], "advice": [{"id": "r1", "text": "Skriv en bedre titel til forsiden – den vises 3.000 gange, men få klikker."}]}]}
        elif m == "POST" and u.path == "/api/connect/start":
            g["connected"] = True
            body = {"auth_url": BASE + "index.html?forbundet=google_web#infrastruktur"}
        elif m == "POST" and u.path == "/api/infra/social/write":
            req = json.loads(route.request.post_data)
            body = {"posts": [{"id": 1, "title": "Vinduer", "body": "x", "image_idea": "Et skinnende vindue i solen",
                               "variants": {k: {"text": f"{k}: Ledige tider til vinduespudsning i januar #odense", "hashtags": ["#odense"]} for k in req["platforms"]}}]}
        elif m == "POST" and u.path == "/api/infra/phones/android/discover":
            body = {"found": [{"id": "2B101FDH200A9F", "transport": "wifi", "address": "192.168.1.31:41234", "approved": False, "bridge_id": 1, "bridge": "MacBook"},
                              {"id": "R58USB01", "transport": "usb", "state": "device", "model": "Galaxy S23", "approved": False, "bridge_id": 1, "bridge": "MacBook"}],
                    "added": [], "errors": [], "bridges": ["MacBook"]}
        elif m == "POST" and u.path == "/api/infra/phones/android/qr":
            body = {"qr": "WIFI:T:ADB;S:jarvis-ab12cd;P:Xy7kQ2mN9p;;", "pairing_id": 77, "bridge": "MacBook", "seconds": 150}
        elif u.path == "/api/infra/phones/android/qr/77":
            polls.append(1)
            body = {"status": "waiting"} if len(polls) < 2 else {"status": "done", "phone_id": 8, "name": "Pixel 8"}
        elif m == "POST" and u.path == "/api/infra/phones/android/adopt":
            body = {"phone_id": 9, "name": "Galaxy S23"}
        elif m == "POST" and u.path == "/api/infra/phones/ios":
            body = {"phone_id": 4, "token": "jph_TESTNOEGLE_1234567890abcdef", "shortcut_job": 55, "endpoints": {"ask": API + "/api/phone-bridge/ask", "share": API + "/api/phone-bridge/share"}}
        elif u.path == "/api/infra/phones/ios/shortcuts/55":
            body = {"status": "done", "links": {"spoerg": API + "/api/phone-bridge/shortcut/55/spoerg?e=1&s=abc", "send": API + "/api/phone-bridge/shortcut/55/send?e=1&s=abc"}}
        elif m == "POST" and u.path == "/api/infra/computers/1/update":
            body = {"ok": True, "action_id": 3, "via": "shell"}
        elif m in ("PATCH", "DELETE") and u.path.startswith("/api/infra/phones/"):
            body = {"ok": True, "permissions": []}
        elif m == "POST" and u.path == "/api/infra/media/projects":
            body = {"id": 11, "title": "Jul", "status": "draft"}
        elif m == "POST" and u.path.startswith(("/api/infra/media/projects/", "/api/infra/social/posts/")):
            body = {"id": 12, "status": "queued", "created": True, "tasks": []}
        if body is None:
            return await route.fulfill(status=200, headers=h, body="{}")
        return await route.fulfill(status=200, headers=h, body=json.dumps(body))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    for _ in range(3):
        await page.evaluate("import('./app.js').then(m => m.go('infrastruktur'))")
        try:
            await page.wait_for_selector(".ih-tiles", timeout=15000); break
        except Exception:
            pass
    await simple_page(page, name, calls)
    await page.click(".ih-adv > summary")
    await page.wait_for_selector(".infra-grid", timeout=15000)
    await page.wait_for_function("document.querySelectorAll('.infra-panel').length === 6", timeout=20000)
    txt = await page.inner_text("#infraRoot")
    for want in ("Mac · arm64 · Metal-GPU · 8 kerner", "1 online", "1 i kø · 1 kører · 1 venter på dig", "1 venter på dig"):
        assert want in txt, (want, txt[:800])
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}.png"), full_page=True)
    # Telefoner: tilføj iPhone → nøglen vises én gang + vejledning; tilladelse gemmes; fjern adgang
    await page.click("[data-open='phone']")
    await page.wait_for_selector("[data-revoke='3']")            # telefonerne er hentet (ikke kun den tomme ramme)
    # Android: Jarvis leder selv, når panelet åbnes – ingen adresser eller koder at taste
    await page.wait_for_selector("[data-adopt='R58USB01']", timeout=15000)
    assert any(c[0] == "POST" and c[1] == "/api/infra/phones/android/discover" for c in calls)
    pt = await page.inner_text("[data-engine='phone']")
    assert "Galaxy S23" in pt and "fundet" in pt.lower() and "Parring:" not in pt and "6-cifret" not in pt, pt
    await page.click("[data-adopt='R58USB01']")
    await page.wait_for_function("document.querySelector('#ihAdv .lv-note')?.textContent.includes('Telefonen er tilføjet')", timeout=10000)
    assert json.loads([c for c in calls if c[1] == "/api/infra/phones/android/adopt"][-1][2]) == {"bridge_id": 1, "id": "R58USB01"}
    await page.click("[data-engine='phone'] .row [data-qr]")
    await page.wait_for_selector(".infra-qr svg", timeout=10000)
    assert "Par enhed med QR-kode" in await page.inner_text(".infra-qr")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}-android-qr.png"), full_page=False)
    await page.wait_for_function("document.querySelector('#ihAdv .lv-note')?.textContent.includes('Pixel 8 er forbundet')", timeout=15000)
    assert not await page.query_selector(".infra-qr")
    assert "sandkasse" in await page.text_content("[data-engine='phone']")
    await page.click("[data-update='1']")
    await page.wait_for_function("document.querySelector('#ihAdv .lv-note')?.textContent.includes('henter den nye version')", timeout=10000)
    await page.click("[data-add-ios]")
    await page.wait_for_selector(".infra-qrs svg", timeout=15000)                # Mac'en byggede genvejene → to QR-koder
    links = await page.eval_on_selector_all(".infra-qrs a", "els => els.map(e => e.getAttribute('href'))")
    assert links[0].endswith("/api/phone-bridge/shortcut/55/spoerg?e=1&s=abc") and len(links) == 2, links
    assert "jph_TESTNOEGLE_1234567890abcdef" in await page.text_content(".infra-code")   # manuel opsætning ligger stadig klar
    assert "Hey Siri" in await page.inner_text("[data-engine='phone']")
    await page.click("[data-perm='3'][value='workflows']")
    await page.wait_for_function("document.querySelector('#ihAdv .lv-note')?.textContent.includes('Tilladelser gemt')", timeout=10000)
    patch = [c for c in calls if c[0] == "PATCH"][-1]
    assert sorted(json.loads(patch[2])["permissions"]) == ["ask", "notify", "share", "workflows"], patch
    await page.click("[data-revoke='3']")
    await page.wait_for_function("document.querySelector('#ihAdv .lv-note')?.textContent.includes('Adgangen er fjernet')", timeout=10000)
    assert any(c[0] == "DELETE" and c[1] == "/api/infra/phones/3" for c in calls)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}-telefoner.png"), full_page=True)
    # Medier: ny video → projekt + rendering
    await page.click("[data-open='media']")
    await page.wait_for_function("document.querySelector('[data-engine=media]')?.textContent.includes('Ingen projekter endnu')", timeout=10000)
    await page.wait_for_function("!document.querySelector('[data-refresh]')?.textContent.includes('Henter')", timeout=10000)
    await page.fill("form[data-form='media'] [name=title]", "Jul")
    await page.fill("form[data-form='media'] [name=scenes]", "# Success Cleaning\nGlædelig jul fra os alle")
    await page.click("form[data-form='media'] button")
    await page.wait_for_function("document.querySelector('#ihAdv .lv-note')?.textContent.includes('renderes')", timeout=10000)
    created = [c for c in calls if c[0] == "POST" and c[1] == "/api/infra/media/projects"][-1]
    spec = json.loads(created[2])["spec"]
    assert spec["scenes"] == [{"title": "Success Cleaning", "text": ""}, {"text": "Glædelig jul fra os alle"}] and spec["voice"] is True, spec
    assert any(c[1] == "/api/infra/media/projects/11/render" for c in calls)
    # Sociale medier: godkend en kladde
    await page.click("[data-open='social']")
    await page.wait_for_selector("[data-approve='5']")
    await page.wait_for_function("!document.querySelector('[data-refresh]')?.textContent.includes('Henter')", timeout=10000)
    await page.click("[data-approve='5']")
    await page.wait_for_function("document.querySelector('#ihAdv .lv-note')?.textContent.includes('Godkendt')", timeout=10000)
    assert any(c[0] == "POST" and c[1] == "/api/infra/social/posts/5/approve" for c in calls)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}-sociale.png"), full_page=True)
    await page.wait_for_timeout(300)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await browser.close()
    assert not errors, errors
    print(f"OK {name}")


async def simple_page(page, name, calls):
    """The page as it is without a Mac: four tools, everything works from the server and the phone."""
    tiles = await page.eval_on_selector_all(".ih-tile b", "els => els.map(e => e.textContent)")
    assert tiles == ["Google-tal", "Opslag", "Video og billeder", "Telefonen"], tiles
    head = await page.inner_text(".ih")
    assert "Ingen Mac" in head and "Avanceret" in head and "QR" not in head and "ADB" not in head, head[:600]
    assert not await page.query_selector(".infra-grid")                      # the Mac machinery is not loaded until asked for
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}-start.png"), full_page=True)
    # Google: one button → login → back on this page with numbers, advice and a safe link when Google lacks an API
    await page.click("[data-tool='google']")
    await page.wait_for_selector("[data-g='connect']", timeout=10000)
    async with page.expect_navigation():
        await page.click("[data-g='connect']")
    await page.wait_for_selector(".ih-site", timeout=30000)
    assert "forbundet" not in page.url                                          # the ?forbundet=… is cleaned away
    gt = await page.inner_text("[data-panel='google']")
    for want in ("successcleaning.dk", "+12 %", "−3 %", "vinduespudser odense", "Tæt på side 1", "hovedrengøring odense", "Skriv en bedre titel",
                 "Ikke i Google Analytics", "rene@gmail.com"):
        assert want in gt, (want, gt)
    link = await page.get_attribute(".ih-err a", "href")
    assert link == "https://console.developers.google.com/apis/api/analyticsdata.googleapis.com/overview?project=42", link
    assert await page.inner_text(".ih-err a") == "Slå det til her"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}-google.png"), full_page=True)
    await page.click("[data-g='retry']")
    await page.wait_for_function("document.querySelector('[data-panel=google]')?.textContent.includes('Besøgende')", timeout=10000)
    assert not await page.query_selector(".ih-err")
    assert any(c[1] == "/api/infra/google/overview" for c in calls)
    # Opslag: Jarvis skriver, telefonen deler
    await page.click("[data-tool='social']")
    await page.fill("textarea[name=topic]", "Ledige tider til vinduespudsning i januar")
    await page.click("label.ih-chip:has(input[value=linkedin])")
    await page.click("form[data-form=write] button")
    await page.wait_for_selector("textarea[data-variant=linkedin]", timeout=10000)
    req = json.loads([c for c in calls if c[1] == "/api/infra/social/write"][-1][2])
    assert req == {"topic": "Ledige tider til vinduespudsning i januar", "platforms": ["instagram", "facebook", "linkedin"]}, req
    await page.fill("textarea[data-variant=instagram]", "Min egen tekst #odense")
    await page.click("[data-share=instagram]")
    await page.wait_for_function("window.__shared.length === 1", timeout=5000)
    shared = await page.evaluate("window.__shared[0]")
    assert shared == {"text": "Min egen tekst #odense", "files": 0} and await page.evaluate("window.__copied[0]") == "Min egen tekst #odense"
    assert "Billedidé: Et skinnende vindue" in await page.inner_text("[data-panel=social]")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}-opslag.png"), full_page=True)
    # Telefonen: ærlig om hvad der kan lade sig gøre
    await page.click("[data-tool='phone']")
    await page.wait_for_function("!document.querySelector('[data-panel=phone]')?.textContent.includes('Tjekker')", timeout=10000)
    pt = await page.inner_text("[data-panel=phone]")
    assert "Notifikationer" in pt and "Del til Jarvis" in pt and "kræver en computer" in pt.lower(), pt
    if SHOTS: await page.screenshot(path=str(SHOTS / f"infra-{name}-telefon.png"), full_page=True)
    # Video og billeder: appens egne værktøjer på telefonen
    await page.click("[data-tool='media']")
    assert len(await page.query_selector_all("[data-panel=media] [data-go]")) == 3
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await page.click("[data-tool='media']")                                     # luk igen


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 860})


asyncio.run(main())
