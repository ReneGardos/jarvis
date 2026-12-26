"""Browsertest: Indbakke (alle mailkonti + alle kalendere), Tilføj anden mail, Status bruger den samlede hub.

Kør:  python lite/tests/hub_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from datetime import datetime, timedelta
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
NOW = datetime.now().replace(second=0, microsecond=0)
SNART = min(NOW + timedelta(hours=1), NOW.replace(hour=23, minute=58))      # altid i dag, også når testen kører efter kl. 23
SOON = min(NOW + timedelta(hours=1), NOW.replace(hour=23, minute=59))  # "i dag", også når testen kører efter kl. 23
iso = lambda d: d.isoformat()  # noqa: E731


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport, launch):
    browser = await p.chromium.launch(**launch)
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"imap": [], "reads": []}
    msgs = [
        {"uid": "t1", "source": "gmail-1", "account": "rene@gmail.com", "kind": "gmail", "from_name": "Kunde A/S", "from": "k@x.dk", "subject": "Tilbud på maling", "snippet": "Kan I komme torsdag?", "date": iso(NOW - timedelta(minutes=30)), "unread": True, "url": "https://mail.google.com/x", "count": 2},
        {"uid": "5", "source": "main", "account": "rene@successcleaning.dk", "kind": "imap", "from_name": "Ørsted", "from": "no-reply@orsted.dk", "subject": "Din regning", "date": iso(NOW - timedelta(days=1)), "unread": False},
    ]

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        out = {}
        if path == "/api/hub/inbox":
            accts = [{"source": "main", "account": "rene@successcleaning.dk", "kind": "imap", "error": ""}, {"source": "gmail-1", "account": "rene@gmail.com", "kind": "gmail", "error": ""}]
            accts += [{"source": c["id"], "account": c["account"], "kind": "imap", "error": "Forkert adgangskode"} for c in st["imap"]]
            out = {"accounts": accts, "messages": msgs}
        elif path == "/api/hub/message":
            q = dict(x.split("=") for x in req.url.split("?")[1].split("&"))
            st["reads"].append(q["source"])
            out = {"uid": q["uid"], "subject": "Tilbud på maling", "from_name": "Kunde A/S", "from": "k@x.dk", "account": "rene@gmail.com", "message": "Hej René\n\nKan I komme torsdag kl. 8?\n<script>alert(1)</script>", "url": "https://mail.google.com/x"}
        elif path == "/api/hub/agenda":
            out = {"calendars": [{"source": "gcal-1", "account": "rene@gmail.com", "kind": "gcal", "error": ""}], "caldav_error": "", "events": [
                {"title": "Tandlæge", "start": iso(SOON), "end": iso(SOON + timedelta(hours=1)), "location": "Vejle", "account": "rene@gmail.com", "url": "https://calendar.google.com/e"},
                {"title": "Fødselsdag – mor", "start": (NOW + timedelta(days=1)).date().isoformat(), "all_day": True, "account": "rene@gmail.com"}]}
        elif path == "/api/connect/catalog":
            out = {"redirect_uri": API + "/api/connect/callback", "items": [{"kind": "google", "ready": True}, {"kind": "github", "ready": True}]}
        elif path == "/api/connect" and req.method == "GET":
            out = [{"id": "gmail-1", "kind": "gmail", "account": "rene@gmail.com", "status": "ok"}] + st["imap"]
        elif path == "/api/connect/imap":
            b = json.loads(req.post_data)
            if b["password"] != "rigtig":
                return await route.fulfill(status=400, headers=h, body=json.dumps({"detail": "Login afvist: forkert adgangskode"}))
            c = {"id": "imap-1", "kind": "imap", "account": b["email"].lower(), "detail": "iCloud", "status": "ok"}
            st["imap"].append(c); out = c
        elif path in ("/api/mail/account",):
            out = {"connected": True, "email": "rene@successcleaning.dk"}
        elif path in ("/api/devices", "/api/calendar/events"):
            out = []
        elif path == "/api/github/status":
            out = {"connected": True, "installed": True}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)

    # 1) Indbakke: mails fra to konti, nyeste først, konto-chips med ulæste
    await page.goto(BASE + "index.html#indbakke")
    await page.wait_for_selector(".hub-mail", timeout=90000)
    subj = await page.eval_on_selector_all(".hub-subj", "els => els.map(e => e.textContent.trim())")
    assert subj[0].startswith("Tilbud på maling") and subj[1] == "Din regning", subj
    chips = await page.eval_on_selector_all(".hub-chips .chip", "els => els.map(e => e.textContent.trim())")
    assert chips[0].startswith("Alle") and "1" in chips[0] and any("rene@gmail.com" in c for c in chips), chips
    await page.click(".hub-chips .chip:has-text('successcleaning')")
    assert await page.locator(".hub-mail").count() == 1
    await page.click(".hub-chips .chip:has-text('Alle')")
    await page.check("#hubUnread")
    assert await page.locator(".hub-mail").count() == 1
    await page.uncheck("#hubUnread")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"hub-{name}-1.png"))
    # 2) Åbn en mail: teksten vises som tekst (ingen HTML), og "Åbn i Gmail" findes
    await page.click(".hub-mail.unread")
    await page.wait_for_selector(".hub-read")
    txt = await page.inner_text(".hub-text")
    assert "Kan I komme torsdag" in txt and "<script>" in txt, txt
    assert await page.locator(".hub-read a:has-text('Åbn i Gmail')").count() == 1 and st["reads"] == ["gmail-1"]
    if SHOTS: await page.screenshot(path=str(SHOTS / f"hub-{name}-2.png"))
    await page.click("#hubBack")
    # 3) Kalender: i dag + i morgen fra Google-kalenderen
    await page.click("[data-tab-h=kal]")
    await page.wait_for_selector(".hub-ev")
    days = await page.eval_on_selector_all(".hub-day h3", "els => els.map(e => e.textContent)")
    assert days[:2] == ["I dag", "I morgen"], days
    assert "Tandlæge" in await page.inner_text(".hub-day:first-child") and "Hele dagen" in await page.inner_text(".hub-day:nth-child(2)")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"hub-{name}-3.png"))
    # 4) Tilføj anden mail under Forbindelser: forkert kode → fejl, rigtig → kontoen vises
    await page.evaluate("import('./app.js').then((m) => m.go('forbindelser'))")
    await page.wait_for_selector("[data-acct-add=imap]", timeout=60000)
    await page.click("[data-acct-add=imap]")
    await page.wait_for_selector("#acctImap:not([hidden])")
    await page.select_option("#imProv", "icloud")
    assert "app-specifik" in await page.inner_text("#imHelp")
    await page.fill("#imMail", "Rene@icloud.com"); await page.fill("#imPass", "forkert")
    await page.click("#acctImap [type=submit]")
    await page.wait_for_selector("#acctImap [type=submit]:not([disabled])")
    assert not st["imap"]
    await page.fill("#imPass", "rigtig")
    await page.click("#acctImap [type=submit]")
    await page.wait_for_selector(".acct-row:has-text('rene@icloud.com')")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"hub-{name}-4.png"))
    # 5) Status bruger den samlede hub (kalender-kortet viser Google-aftalen)
    await page.evaluate("import('./app.js').then((m) => m.go('status'))")
    await page.wait_for_function("document.body.innerText.includes('Tandlæge')", timeout=60000)
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=10000)
    await page.wait_for_timeout(600)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    if over > 1:
        print("for bred:", await page.evaluate("[...document.querySelectorAll('#view *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map(e => e.className + ' ' + Math.round(e.getBoundingClientRect().right))"))
    assert over <= 1, over
    await browser.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    launch = {"executable_path": sys.argv[2], "args": ["--no-sandbox"]} if len(sys.argv) > 2 else {}
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}, launch)
        await run(p, "computer", {"width": 1280, "height": 860}, launch)

asyncio.run(main())
