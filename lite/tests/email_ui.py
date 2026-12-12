"""Browsertest: den fælles mail i hele Jarvis (falsk server).

1. Mail-siden virker med kun Google forbundet (ingen IMAP-hovedkonto) og har "Ny mail".
2. Mail-skriveren: forslag fra kunder/medarbejdere/senest brugte, tastatur (pil + Enter), flere modtagere ved indsæt,
   dubletter afvises, ugyldig adresse markeres og stopper afsendelsen, CC/BCC, Fra-konto, "Send" kræver "Ja, send",
   og serveren får præcis Til/CC/BCC + confirm. Kladde virker uden bekræftelse.
3. Svar fra Indbakken: Til, emne og tråd (kilde|uid) er udfyldt.
4. Opgave med en mailadresse → ✉-knap åbner skriveren.
5. Kundens mailfelt (Firma): fejltekst ved ugyldig adresse, gemmer ikke; advarsel om at adressen allerede bruges.
6. Login-feltet: kun kontrol (ingen kontaktforslag).
7. Ingen vandret scroll på telefon med skriveren åben; ingen fejl i konsollen.

Kør:  python lite/tests/email_ui.py [mappe-til-skærmbilleder] [chrome]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1] else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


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
    st = {"send": [], "draft": []}

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        out = {}
        if path == "/api/mail/account":
            out = {"connected": False}
        elif path == "/api/mail/accounts":
            out = [{"id": "gmail-1", "address": "rene@gmail.com", "kind": "gmail", "label": "rene@gmail.com (Gmail)", "can_send": True, "can_draft": True, "default": True},
                   {"id": "outlook-1", "address": "rene@firma.dk", "kind": "outlook", "label": "rene@firma.dk (Outlook)", "can_send": True, "can_draft": True, "default": False}]
        elif path == "/api/mail/inbox":
            out = [{"uid": "gmail-1|t9", "from": "lone@byg.dk", "from_name": "Lone Jensen", "subject": "Tilbud", "date": "2026-12-12T08:00:00Z", "unread": True}]
        elif path.startswith("/api/mail/message/"):
            out = {"uid": "gmail-1|t9", "from": "lone@byg.dk", "from_name": "Lone Jensen", "subject": "Tilbud", "message": "Kan I torsdag?", "to": [], "cc": [], "attachments": []}
        elif path == "/api/mail/send":
            b = json.loads(req.post_data); st["send"].append(b)
            out = {"ok": True, "status": "sent", "draft": False, "subject": b.get("subject") or "Sv: Tilbud", "account": "rene@gmail.com", "provider": "gmail", "duplicates": [], "note": ""}
        elif path == "/api/mail/draft":
            b = json.loads(req.post_data); st["draft"].append(b)
            out = {"ok": True, "status": "draft", "draft": True, "subject": b.get("subject"), "account": "rene@gmail.com", "url": "https://mail.google.com/mail/#drafts/d1"}
        elif path == "/api/hub/inbox":
            out = {"accounts": [{"source": "gmail-1", "account": "rene@gmail.com", "kind": "gmail", "error": ""}],
                   "messages": [{"uid": "t9", "source": "gmail-1", "account": "rene@gmail.com", "from_name": "Lone Jensen", "from": "lone@byg.dk", "subject": "Tilbud", "date": "2026-12-12T08:00:00Z", "unread": True}]}
        elif path == "/api/hub/message":
            out = {"uid": "t9", "subject": "Tilbud", "from_name": "Lone Jensen", "from": "lone@byg.dk", "account": "rene@gmail.com", "message": "Kan I torsdag?"}
        elif path in ("/api/devices", "/api/calendar/events", "/api/connect"):
            out = []
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)

    await page.goto(BASE + "index.html")
    await page.wait_for_function("window.document.body && document.querySelector('#view')", timeout=90000)
    # kontakter i appen: en kunde, en medarbejder og en senest brugt modtager
    await page.evaluate("""import('./core.js').then((m) => {
      m.state.business = { ...(m.state.business || {}), customers: [{ id: 'c1', navn: 'Byg ApS', kontakt: 'Lone Jensen', email: 'lone@byg.dk' }],
        employees: [{ id: 'e1', navn: 'Ole Hansen', email: 'ole@firma.dk' }] };
      m.state.settings.mailRecents = [{ email: 'kim@lejer.dk', name: 'Kim', n: 2, at: Date.now() }];
      m.state.tasks = [{ id: 't1', title: 'Send tilbud til lone@byg.dk om taget', priority: 2, done: false, createdAt: Date.now() }];
    })""")
    go = lambda tab: page.evaluate(f"import('./app.js').then((m) => m.go('{tab}'))")  # noqa: E731

    # 1) Mail-siden med kun Google forbundet
    await go("mail")
    await page.wait_for_selector("#mNew", timeout=60000)
    await page.wait_for_selector(".mail-row")
    assert await page.locator(".mail-row").count() == 1 and await page.locator("#mOff").count() == 0
    # 2) Ny mail
    await page.click("#mNew")
    await page.wait_for_selector(".ek-sheet")
    await page.wait_for_function("document.querySelector('#ekFrom option')?.value === 'gmail-1'")
    to = page.locator(".ek-field[data-name=to] input")
    await to.fill("lo")
    await page.wait_for_selector(".ek-field[data-name=to] .ek-list:not([hidden]) li")
    first = await page.inner_text(".ek-field[data-name=to] .ek-list li >> nth=0")
    assert "Lone Jensen" in first and "Kunde" in first, first
    await to.press("ArrowDown"); await to.press("Enter")
    chips = await page.eval_on_selector_all(".ek-field[data-name=to] .ek-chip span", "els => els.map(e => e.textContent)")
    assert chips == ["Lone Jensen"], chips
    # indsæt flere på én gang (med en dublet og en ugyldig)
    await to.focus()
    await page.evaluate("""() => { const i = document.querySelector('.ek-field[data-name=to] input'); const dt = new DataTransfer();
      dt.setData('text', 'ole@firma.dk; lone@byg.dk, ikke-en-mail'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    chips = await page.eval_on_selector_all(".ek-field[data-name=to] .ek-chip", "els => els.map(e => e.className + '|' + e.innerText)")
    assert len(chips) == 3 and "bad" in chips[2] and "ikke-en-mail" in chips[2], chips
    assert "allerede" in await page.inner_text(".ek-field[data-name=to] .ek-err") or "@" in await page.inner_text(".ek-field[data-name=to] .ek-err")
    await page.fill("#ekText", "Hej\n\nHer er tilbuddet.")
    await page.fill("#ekSubj", "Tilbud på tag")
    await page.click("#ekSend")
    assert "Ugyldig" in await page.inner_text(".ek-msg") and not st["send"]
    # fjern den ugyldige med tastaturet (Backspace i tomt felt)
    await to.focus(); await to.press("Backspace")
    # CC / BCC
    await page.click(".ek-cctoggle")
    cc = page.locator(".ek-field[data-name=cc] input")
    await cc.fill("kim"); await page.wait_for_selector(".ek-field[data-name=cc] .ek-list:not([hidden]) li")
    await cc.press("ArrowDown"); await cc.press("Enter")
    bcc = page.locator(".ek-field[data-name=bcc] input")
    await bcc.fill("bogholder@firma.dk"); await bcc.press("Enter")
    await page.select_option("#ekFrom", "outlook-1")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-1.png"))
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    # Send → bekræft
    await page.click("#ekSend")
    assert "Ja, send" in await page.inner_text("#ekSend") and "fra rene@firma.dk" in await page.inner_text(".ek-msg") and not st["send"]
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-2.png"))
    await page.click("#ekSend")
    await page.wait_for_selector(".ek-sheet", state="detached")
    b = st["send"][-1]
    assert b["to"] == ["lone@byg.dk", "ole@firma.dk"] and b["cc"] == ["kim@lejer.dk"] and b["bcc"] == ["bogholder@firma.dk"], b
    assert b["confirm"] is True and b["from_account"] == "outlook-1" and b["subject"] == "Tilbud på tag", b
    recents = await page.evaluate("import('./core.js').then((m) => m.state.settings.mailRecents.map((r) => r.email))")
    assert {"lone@byg.dk", "ole@firma.dk", "kim@lejer.dk", "bogholder@firma.dk"} <= set(recents[:4]), recents
    # 2b) Kladde: ingen bekræftelse
    await page.click("#mNew"); await page.wait_for_selector(".ek-sheet")
    await page.locator(".ek-field[data-name=to] input").fill("ny@kunde.dk")
    await page.fill("#ekText", "Udkast")
    await page.click("#ekDraft")
    await page.wait_for_selector(".ek-sheet", state="detached")
    assert st["draft"][-1]["to"] == ["ny@kunde.dk"] and len(st["send"]) == 1
    # 3) Svar fra Indbakken
    await go("indbakke")
    await page.wait_for_selector(".hub-mail"); await page.click(".hub-mail")
    await page.wait_for_selector("#hubAnswer"); await page.click("#hubAnswer")
    await page.wait_for_selector(".ek-sheet")
    assert await page.input_value("#ekSubj") == "Sv: Tilbud"
    assert await page.eval_on_selector_all(".ek-field[data-name=to] .ek-chip span", "els => els.map(e => e.textContent)") == ["Lone Jensen"]
    await page.fill("#ekText", "Ja, torsdag passer.")
    await page.click("#ekSend"); await page.click("#ekSend")
    await page.wait_for_selector(".ek-sheet", state="detached")
    assert st["send"][-1]["reply_to_uid"] == "gmail-1|t9", st["send"][-1]
    # 4) Opgave med mailadresse
    await go("tasks")
    await page.wait_for_selector("[data-mailto]")
    await page.click("[data-mailto]")
    await page.wait_for_selector(".ek-sheet")
    assert await page.eval_on_selector_all(".ek-field[data-name=to] .ek-chip span", "els => els.map(e => e.textContent)") == ["Lone Jensen"]
    assert "Send tilbud til" in await page.input_value("#ekSubj")
    await page.keyboard.press("Escape")
    await page.wait_for_selector(".ek-sheet", state="detached")
    # 5) Kundens mailfelt i Firma
    await go("firma")
    await page.wait_for_selector("[data-sub=customers]", state="attached", timeout=30000)
    await page.evaluate("document.querySelector('.fd-item[data-sub=customers]')?.click() || document.querySelector('[data-sub=customers]').click()")
    await page.wait_for_selector("#bizAdd")
    em = page.locator('.card [data-f=email] >> nth=0')
    await em.wait_for()
    await page.fill('.card [data-f=navn] >> nth=0', "Ny Kunde")
    await em.click(); await em.fill("lone(at)byg.dk"); await em.press("Tab")
    assert await em.get_attribute("aria-invalid") == "true"
    err = await page.inner_text(".card .ek-err >> nth=0")
    assert "@" in err, err
    n = await page.evaluate("import('./core.js').then((m) => m.state.business.customers.length)")
    await page.click("#bizAdd")
    assert await page.evaluate("import('./core.js').then((m) => m.state.business.customers.length)") == n
    await em.fill("Ole@Firma.DK"); await em.press("Tab")
    assert await em.input_value() == "Ole@firma.dk"
    assert "Ole Hansen" in await page.inner_text(".card .ek-err >> nth=0")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-3.png"))
    # kunden med mail har ✉-knap
    assert await page.locator("[data-mail-to='lone@byg.dk']").count() == 1
    # 6) Login-felt: kun kontrol, ingen forslag
    await page.evaluate("""() => { const f = document.createElement('form'); f.id = 'tmpLogin';
      f.innerHTML = '<input name="email" type="email" autocomplete="username" required>'; document.body.appendChild(f); }""")
    li = page.locator("#tmpLogin input")
    await li.focus(); await li.fill("lo"); await page.wait_for_timeout(150)
    assert await page.locator("#tmpLogin .ek-list").count() == 0
    await li.press("Tab")
    assert await li.get_attribute("aria-invalid") == "true"
    await browser.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    launch = {"executable_path": sys.argv[2], "args": ["--no-sandbox"]} if len(sys.argv) > 2 else {}
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}, launch)
        await run(p, "computer", {"width": 1440, "height": 900}, launch)

asyncio.run(main())
