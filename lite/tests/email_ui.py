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
        if path.startswith("/api/sync"):          # ingen synk i testen (den falske server husker intet og ville tømme testdata)
            return await route.fulfill(status=404, headers=h, body="{}")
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
                   "messages": [{"uid": "t9", "source": "gmail-1", "account": "rene@gmail.com", "from_name": "Lone Jensen", "from": "lone@byg.dk", "subject": "Tilbud", "date": "2026-12-12T08:00:00Z", "unread": True},
                                {"uid": "t10", "source": "gmail-1", "account": "rene@gmail.com", "from_name": "Lone Jensen", "from": "lone@byg.dk", "subject": "Nøgle", "date": "2026-12-12T07:00:00Z", "unread": True},
                                {"uid": "t11", "source": "gmail-1", "account": "rene@gmail.com", "from_name": "", "from": "nyhed@shop.dk", "subject": "Ugens nyhedsbrev", "date": "2026-12-11T07:00:00Z", "unread": True}]}
        elif path == "/api/hub/message" and "uid=t11" in req.url:
            wide = '<div style="min-height:100vh;height:100%"><table height="100%" width="680" style="width:680px;height:100%"><tr><td style="background:#123;color:#fff;padding:20px"><h1>Ugens tilbud</h1><img src="https://shop.dk/x.png" onerror="parent.document.title=\'HACK\'"><a href="https://shop.dk/tilbud">Se tilbud</a></td></tr></table></div>'
            out = {"uid": "t11", "subject": "Ugens nyhedsbrev", "from": "nyhed@shop.dk", "account": "rene@gmail.com", "kind": "gmail", "text": "Ugens tilbud", "message": "Ugens tilbud",
                   "thread": [{"id": "m11", "from": "nyhed@shop.dk", "date": "2026-12-11T07:00:00Z", "to": ["rene@gmail.com"], "text": "Ugens tilbud",
                               "html": wide + "<script>parent.document.title='HACK'</script><div class='gmail_quote'>GAMMEL TEKST</div>",
                               "attachments": [{"filename": "katalog.pdf", "mime": "application/pdf", "size": 1250000, "id": "att1", "inline": False}]}]}
        elif path == "/api/hub/attachment":
            st["att"] = req.url
            return await route.fulfill(status=200, headers={"content-type": "application/pdf", "access-control-allow-origin": "*", "access-control-allow-headers": "*"}, body=b"%PDF-1.4 test")
        elif path == "/api/hub/message":
            out = {"uid": "t9", "subject": "Tilbud", "from_name": "Lone Jensen", "from": "lone@byg.dk", "account": "rene@gmail.com", "message": "Kan I torsdag?",
                   "kind": "gmail", "url": "https://mail.google.com/x", "to": ["rene@gmail.com", "ole@firma.dk"], "cc": ["kim@lejer.dk"],
                   "thread": [{"from": "rene@gmail.com", "from_name": "René", "date": "2026-12-11T08:00:00Z", "to": ["lone@byg.dk"], "text": "Hej Lone, her er tilbuddet."},
                              {"from": "lone@byg.dk", "from_name": "Lone Jensen", "date": "2026-12-12T08:00:00Z", "to": ["rene@gmail.com", "ole@firma.dk"], "cc": ["kim@lejer.dk"],
                               "text": "Kan I torsdag?\n\nDen 11. dec. skrev René:\n> Hej Lone, her er tilbuddet.\n> Mvh"}]}
        elif path == "/api/mail/permissions":
            if req.method == "PUT":
                st["perm"] = json.loads(req.post_data)
            out = {"actions": {"send": "approve"}, "standing": {"auto_reply": {"enabled": bool(st.get("perm", {}).get("enabled"))}}}
        elif path in ("/api/devices", "/api/calendar/events", "/api/connect"):
            out = []
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        prompt = json.dumps(body.get("messages", []), ensure_ascii=False)
        st.setdefault("prompts", []).append(prompt)
        if "needs_user" in prompt:
            text = json.dumps({"reply": True, "why": "spørgsmål om tid", "needs_user": False, "text": "Hej Lone\n\nJa, torsdag passer fint."})
        elif "replies" in prompt:
            text = json.dumps({"replies": [{"label": "Ja tak", "text": "Hej Lone\n\nJa tak, torsdag passer."}, {"label": "Ikke torsdag", "text": "Hej Lone\n\nTorsdag går ikke – fredag?"}, {"label": "Spørg ind", "text": "Hej Lone\n\nHvad tid tænker du?"}]})
        elif "markant kortere" in prompt:
            text = "Ja, torsdag passer."
        elif "Opsummér" in prompt:
            text = "Kort: Lone spørger, om I kan komme torsdag.\nDu skal: Svare ja eller nej.\nVigtigt: Se https://byg.dk/tilbud?id=1&x=2"
        else:
            text = "Hej Lone\n\nTak for din mail. Ja, torsdag kl. 10 passer os fint.\n\nVenlig hilsen"
        sse = "".join(f"data: {json.dumps(e)}\n\n" for e in [{"text": text}, {"done": {"finish": "stop"}}])
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body=sse)

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) and "/api/chat" not in r.request.url else r.fallback())
    await page.route("**/api/chat", chat)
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
    await page.wait_for_selector("#mxNew", timeout=60000)
    await page.wait_for_function("document.querySelectorAll('.mx-row').length >= 3", timeout=20000)
    await page.wait_for_timeout(600)       # siden kan lige tegne listen én gang til (forsidens kort/mail-assistenten henter også)
    await page.wait_for_function("document.querySelectorAll('.mx-row').length === 3", timeout=20000)
    n_rows = await page.locator(".mx-row").count()
    assert n_rows == 3, n_rows
    if SHOTS:
        await page.wait_for_timeout(900); await page.screenshot(path=str(SHOTS / f"email-{name}-list.png"))
    # 2) Ny mail
    await page.click("#mxNew")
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
    await page.click("#mxNew"); await page.wait_for_selector(".ek-sheet")
    await page.locator(".ek-field[data-name=to] input").fill("ny@kunde.dk")
    await page.fill("#ekText", "Udkast")
    await page.click("#ekDraft")
    await page.wait_for_selector(".ek-sheet", state="detached")
    assert st["draft"][-1]["to"] == ["ny@kunde.dk"] and len(st["send"]) == 1
    # 2b2) HTML-mail i originalform: lukket ramme uden scripts, skaleret til skærmen, citat skjult, bilag kan åbnes
    await page.click(".mx-row >> nth=2")
    await page.wait_for_selector("iframe.mx-frame")
    fr = page.locator("iframe.mx-frame")
    assert "allow-scripts" not in (await fr.get_attribute("sandbox")) and "allow-forms" not in (await fr.get_attribute("sandbox"))
    await page.wait_for_function("(() => { const f = document.querySelector('iframe.mx-frame'); return f && f.contentDocument?.body?.innerText.includes('Ugens tilbud') && f.offsetHeight > 100; })()", timeout=10000)
    assert await page.evaluate("document.title") != "HACK"
    frame = page.frame_locator("iframe.mx-frame")
    assert not await frame.locator(".gmail_quote").is_visible()
    assert await frame.locator("a", has_text="Se tilbud").get_attribute("href") == "https://shop.dk/tilbud"
    fits = await page.evaluate("(() => { const f = document.querySelector('iframe.mx-frame'); return f.contentDocument.documentElement.scrollWidth <= f.clientWidth + 6; })()")
    assert fits, "HTML-mailen er bredere end skærmen"
    # "100 % høj"-mails må ikke vokse med rammen (siden blev ved med at blive længere og hakkede)
    h1 = await page.evaluate("document.querySelector('iframe.mx-frame').offsetHeight")
    await page.wait_for_timeout(1500)
    h2 = await page.evaluate("document.querySelector('iframe.mx-frame').offsetHeight")
    assert h2 == h1 and h2 < 1500, f"mailen vokser: {h1} -> {h2}"
    assert "Shop" in await page.inner_text(".mx-msg.open .mx-msg-l1 b")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-html.png"))
    await page.click("[data-att='0:0']")
    await page.wait_for_function("1"); await page.wait_for_timeout(500)
    assert "msg=m11" in st.get("att", "") and "id=att1" in st["att"], st.get("att")
    if await page.locator("#mxBack").is_visible(): await page.click("#mxBack")
    # 2c) Mailklienten: hele tråden, svar alle med Jarvis, kortere, fortryd, citat, fortryd-send
    await page.click(".mx-row >> nth=0")
    await page.wait_for_selector(".mx-msg")
    assert await page.locator(".mx-msg").count() == 2 and await page.locator(".mx-msg.open").count() == 1
    assert await page.locator(".mx-msg.open details.mx-q").count() == 1      # citeret tekst er foldet sammen
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-read.png"))
    await page.click("[data-act=sum]"); await page.wait_for_selector(".mx-assist:not(.busy)")
    assert "torsdag" in await page.inner_text("#mxAssist")
    assert await page.eval_on_selector_all(".mx-sum dt", "els => els.map(e => e.textContent)") == ["Kort", "Du skal", "Vigtigt"]
    assert await page.get_attribute(".mx-sum a", "href") == "https://byg.dk/tilbud?id=1&x=2"
    # Svar alle: svarfeltet åbner under tråden (som i Gmail) – ikke i et vindue
    await page.click(".gm-replies [data-act=replyAll]")
    await page.wait_for_selector(".mx-compose")
    assert await page.locator(".ek-sheet").count() == 0
    assert "Lone Jensen" in await page.inner_text(".mx-c-to b") and "ole@firma.dk" in await page.inner_text(".mx-c-to small")
    assert not await page.locator(".mx-replybar").is_visible()
    # Jarvis skriver svaret ud fra brugerens stikord – og får HELE tråden med
    await page.fill("#mxcAsk", "ja tak, torsdag kl. 10")
    await page.click("#mxcWrite")
    await page.wait_for_function("document.querySelector('#mxcText').value.includes('torsdag kl. 10')")
    assert "ja tak, torsdag kl. 10" in st["prompts"][-1] and "Kan I torsdag" in st["prompts"][-1] and "her er tilbuddet" in st["prompts"][-1] and "mig (brugeren)" in st["prompts"][-1]
    await page.click("[data-re=kortere]")
    await page.wait_for_function("document.querySelector('#mxcText').value.startsWith('Ja, torsdag passer.')")
    await page.click("#mxcUndo")
    assert "kl. 10" in await page.input_value("#mxcText")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-ai.png"))
    # kladden bliver på mailen, hvis man lukker svaret eller går væk og kommer tilbage
    await page.click("#mxcClose"); await page.wait_for_selector(".mx-compose", state="detached")
    assert await page.locator(".mx-replybar").is_visible()
    if name == "telefon": await page.click("#mxBack")
    assert "Kladde" in await page.inner_text(".mx-row >> nth=0")
    await page.click(".mx-row >> nth=0"); await page.wait_for_selector(".mx-compose")
    assert "kl. 10" in await page.input_value("#mxcText")
    # Send: 5 sekunders fortryd – og Fortryd stopper afsendelsen
    n = len(st["send"])
    await page.evaluate("document.querySelector('#mxcSend').scrollIntoView({block: 'center'})"); await page.wait_for_timeout(300)
    await page.click("#mxcSend")
    assert "Fortryd" in await page.inner_text("#mxcSend")
    await page.click("#mxcSend")
    await page.wait_for_timeout(5600)
    assert len(st["send"]) == n and "Fortrudt" in await page.inner_text("#mxcMsg")
    await page.click("#mxcSend")
    await page.wait_for_selector(".mx-compose", state="detached", timeout=15000)
    b = st["send"][-1]
    assert b["reply_to_uid"] == "gmail-1|t9" and b["to"] == ["lone@byg.dk"] and b["confirm"] is True and "> Kan I torsdag?" in b["text"] and "kl. 10" in b["text"], b
    assert b["cc"] == ["ole@firma.dk", "kim@lejer.dk"], b
    assert await page.locator(".mx-msg.mx-sent").count() == 1 and "kl. 10" in await page.inner_text(".mx-msg.mx-sent")
    # "Lad Jarvis svare": ét tryk – Jarvis læser tråden og skriver selv
    np = len(st["prompts"])
    await page.click(".mx-replybar [data-act=jarvis]")
    await page.wait_for_function("document.querySelector('#mxcText')?.value.includes('torsdag kl. 10')")
    assert len(st["prompts"]) == np + 1 and "Brugeren har ikke sagt" in st["prompts"][-1]
    assert await page.locator("#mxcRe").is_visible()
    # tomt svar sendes ikke
    await page.fill("#mxcText", ""); await page.click("#mxcSend")
    assert "Skriv et svar" in await page.inner_text("#mxcMsg") and len(st["send"]) == n + 1
    # stor skriver: teksten og modtagerne følger med
    await page.fill("#mxcText", "Hej Lone\n\nVi ses.")
    await page.click("#mxcBig"); await page.wait_for_selector(".ek-sheet")
    assert "Vi ses." in await page.input_value("#ekText") and await page.input_value("#ekSubj") == "Sv: Tilbud"
    assert await page.eval_on_selector_all(".ek-field[data-name=to] .ek-chip span", "els => els.map(e => e.textContent)") == ["Lone Jensen"]
    await page.click(".ek-close"); await page.wait_for_selector(".ek-sheet", state="detached")
    # hurtigsvar lægges i svarfeltet
    await page.click("[data-act=quick]"); await page.wait_for_selector("[data-qr]")
    assert await page.locator("[data-qr]").count() == 3
    await page.click("[data-qr] >> nth=1"); await page.wait_for_selector(".mx-compose")
    assert "fredag" in await page.input_value("#mxcText")
    w = await page.evaluate("document.documentElement.scrollWidth - innerWidth"); assert w <= 1, f"vandret scroll {w}px med svarfeltet"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-svar.png"))
    await page.fill("#mxcText", ""); await page.click("#mxcClose")
    # videresend
    await page.click(".gm-replies [data-act=forward]"); await page.wait_for_selector(".ek-sheet")
    assert await page.input_value("#ekSubj") == "Vs: Tilbud" and "Videresendt" in await page.text_content(".ek-quote")
    await page.click(".ek-close"); await page.wait_for_selector(".ek-sheet", state="detached")
    # Jarvis svarer: tilladelse gemmes på serveren, svaret sendes med den stående tilladelse
    if await page.locator("#mxBack").is_visible(): await page.click("#mxBack")
    await page.click("#mxAuto"); await page.wait_for_selector("#maRun")
    await page.check("#maSend")
    await page.wait_for_timeout(400)
    assert st.get("perm", {}).get("scope") == "auto_reply" and st["perm"]["enabled"] is True
    await page.click("#maRun")
    await page.wait_for_selector(".mx-al.sendt", timeout=20000)
    b = st["send"][-1]
    assert b["basis"] == "standing:auto_reply" and b["reply_to_uid"] == "gmail-1|t10" and "torsdag passer fint" in b["text"], b
    # mailen, du selv har åbnet (t9), besvares ikke automatisk
    assert not [x for x in st["send"] if x.get("basis") and x["reply_to_uid"] == "gmail-1|t9"], st["send"]
    if SHOTS: await page.screenshot(path=str(SHOTS / f"email-{name}-auto.png"))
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
    # (testens falske server synker tomme data ind efter et stykke tid – læg testdata ind igen)
    await page.evaluate("""import('./core.js').then((m) => { m.state.tasks = [{ id: 't1', title: 'Send tilbud til lone@byg.dk om taget', priority: 2, done: false, createdAt: Date.now() }];
      m.state.business = { ...(m.state.business || {}), customers: [{ id: 'c1', navn: 'Byg ApS', kontakt: 'Lone Jensen', email: 'lone@byg.dk' }], employees: [{ id: 'e1', navn: 'Ole Hansen', email: 'ole@firma.dk' }] }; })""")
    await go("tasks")
    try:
        await page.wait_for_selector("[data-mailto]", timeout=8000)
    except Exception:
        await page.screenshot(path="/tmp/eshots/debug.png")
        print("DEBUG", await page.evaluate("document.body.dataset.tab + ' | ' + (document.querySelector('#view')?.innerText || '').slice(0,300) + ' | sheets=' + document.querySelectorAll('.ek-sheet').length"), flush=True)
        raise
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
