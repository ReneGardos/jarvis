"""Browsertest af "Kom i gang", "Status" og "Hele samtalen" på telefon og computer (Playwright).
Appen serveres fra disken, og server, CVR, adresseregister, Mac og AI er falske – ingen netværk, ingen nøgler.

Kør:  python lite/tests/forbind_ui.py [mappe-til-skærmbilleder]
Tjekker: første start på telefonen åbner "Kom i gang"; Find mig slår op i CVR + DAWA og gemmer kun det bekræftede;
mail forbindes i guiden; Digital Post-valg gemmes; Status viser dagen, Digital Post og regninger i én sætning;
Svar → Hele samtalen giver resumé + tre forslag og kan hente samtalen fra Mac'en; ingen JavaScript-fejl, ingen vandret scroll.
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
J = {"content-type": "application/json", "access-control-allow-origin": "*"}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


def sse(text):
    return "data: " + json.dumps({"text": text}) + "\n\ndata: " + json.dumps({"done": {"finish": "stop"}}) + "\n\ndata: [DONE]\n\n"


async def run(browser, name, viewport, mobile):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block", has_touch=mobile,
                                    user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148" if mobile else None)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x',name:'René'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    srv = {"mail": False, "mac_args": None, "conns": [], "calls": []}
    CAT = [{"kind": k, "name": n, "icon": i, "group": g, "about": "…", "auth": a, "ready": True, "key_help": ""} for k, n, i, g, a in [
        ("gmail", "Gmail", "mail", "Mail og kalender", "google"), ("gcal", "Google Kalender", "calendar", "Mail og kalender", "google"),
        ("gdrive", "Google Drive", "folder", "Filer", "google"), ("bank", "Bank (alle danske banker)", "tag", "Penge", "enablebanking"),
        ("github", "GitHub", "code", "Arbejde", "token"), ("custom", "Egen MCP-server", "plus", "Andet", "auto")]]

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        if path == "/api/mail/account" and req.method == "PUT":
            srv["mail"] = True
            return await route.fulfill(status=200, headers=J, body=json.dumps({"connected": True, "email": "rene@icloud.com"}))
        if path == "/api/mail/account":
            return await route.fulfill(status=200, headers=J, body=json.dumps({"connected": srv["mail"], "email": "rene@icloud.com" if srv["mail"] else ""}))
        if path == "/api/mail/inbox":
            return await route.fulfill(status=200, headers=J, body=json.dumps([
                {"uid": "1", "from": "noreply@digitalpost.dk", "from_name": "Digital Post", "subject": "Du har modtaget ny Digital Post", "unread": True},
                {"uid": "2", "from": "faktura@ewii.dk", "from_name": "EWII", "subject": "Din faktura for november", "unread": True},
                {"uid": "3", "from": "ven@gmail.com", "from_name": "Ole", "subject": "Fredag?", "unread": False}]))
        if path == "/api/calendar/status":
            await asyncio.sleep(0.4)     # langsom server: siden må ikke tegne oven i en anden side bagefter
            return await route.fulfill(status=200, headers=J, body=json.dumps({"caldav_configured": True}))
        if path == "/api/calendar/events":
            from datetime import datetime, timedelta
            now = datetime.now().replace(second=0, microsecond=0)
            t = min(now.replace(minute=0) + timedelta(hours=1), now.replace(hour=23, minute=59))  # "i dag", også når testen kører efter kl. 23
            return await route.fulfill(status=200, headers=J, body=json.dumps([{"title": "Kundebesøg", "start": t.isoformat(), "end": (t + timedelta(hours=1)).isoformat(), "location": "Aarhus"}]))
        if path == "/api/connect/catalog":
            return await route.fulfill(status=200, headers=J, body=json.dumps({"redirect_uri": API + "/api/connect/callback", "items": CAT}))
        if path == "/api/connect" and req.method == "GET":
            return await route.fulfill(status=200, headers=J, body=json.dumps(srv["conns"]))
        if path == "/api/connect/tools":
            return await route.fulfill(status=200, headers=J, body=json.dumps([{"id": c["id"], "name": c["name"], "tools": [
                {"name": "list_events", "about": "Aftaler", "args": {"date": "string"}, "read": True}]} for c in srv["conns"]]))
        if path == "/api/connect/banks":
            return await route.fulfill(status=200, headers=J, body=json.dumps(["Danske Bank", "Lunar", "Nordea"]))
        if path == "/api/connect/start":
            body = json.loads(req.post_data or "{}")
            k = body["kind"]
            if k in ("gmail", "gcal", "bank"):    # login hos Google/banken → tilbage til appen
                name = {"gmail": "Gmail", "gcal": "Google Kalender"}.get(k) or f"Bank – {body.get('bank')}"
                srv["conns"].append({"id": k + "-1", "kind": k, "name": name, "icon": "mail", "host": "x", "tools": 5, "status": "ok", "detail": "2 konti" if k == "bank" else ""})
                return await route.fulfill(status=200, headers=J, body=json.dumps({"auth_url": BASE + f"index.html?forbundet={k}#forbind"}))
            c = {"id": "custom-1", "kind": "custom", "name": body.get("name") or "mcp.notion.com", "icon": "plus", "host": "mcp.notion.com", "tools": 12, "status": "ok"}
            srv["conns"].append(c)
            return await route.fulfill(status=200, headers=J, body=json.dumps({"done": True, "conn": c}))
        if path == "/api/connect/call":
            body = json.loads(req.post_data or "{}")
            srv["calls"].append(body)
            return await route.fulfill(status=200, headers=J, body=json.dumps({"conn": "Google Kalender", "ok": True,
                "text": json.dumps([{"summary": "Tandlæge", "start": "2026-12-08T09:00"}] * 12)}))
        if path == "/api/devices":
            return await route.fulfill(status=200, headers=J, body=json.dumps([{"id": 7, "name": "Mac", "status": "active", "online": True}]))
        if path == "/api/devices/7/actions" and req.method == "POST":
            body = json.loads(req.post_data or "{}")
            srv["mac_args"] = body
            if body.get("action") == "sms_read":
                return await route.fulfill(status=200, headers=J, body=json.dumps({"status": "done", "result": {"messages": [
                    {"text": "Fint, ses kl. 14 👍", "from_me": True, "at": "2026-12-07 10:05", "contact": "+4511223344"},
                    {"text": "Kan du torsdag?", "from_me": False, "at": "2026-12-07 10:01", "contact": "+4511223344"}]}}))
            return await route.fulfill(status=200, headers=J, body=json.dumps({"status": "done", "result": {"letters": []}}))
        return await route.fulfill(status=200, headers=J, body="[]" if req.method == "GET" and path.endswith("s") else "{}")

    async def cvr(route):
        await route.fulfill(status=200, headers=J, body=json.dumps({"name": "René Nielsen Rengøring", "vat": 12345678, "address": "Vestergade 1",
                                                                    "zipcode": "8000", "city": "Aarhus C", "industrydesc": "Rengøring", "companydesc": "Enkeltmandsvirksomhed"}))

    async def dawa(route):
        await route.fulfill(status=200, headers=J, body=json.dumps([{"tekst": "Vestergade 1, 8000 Aarhus C", "adresse": {"vejnavn": "Vestergade", "husnr": "1",
                                                                     "postnr": "8000", "postnrnavn": "Aarhus C", "kommunenavn": "Aarhus", "x": 10.2, "y": 56.15}}]))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        sysmsg = (body.get("messages") or [{}])[0].get("content", "")
        if "Svar kort på dansk ud fra DATA" in sysmsg:
            return await route.fulfill(status=200, headers=h, body=sse("I morgen kl. 9 skal du til tandlæge."))
        last = (body.get("messages") or [{}])[-1].get("content", "")
        if isinstance(last, str) and "kalender i morgen" in last:
            allsys = " ".join(m.get("content", "") for m in body["messages"] if m.get("role") == "system" and isinstance(m.get("content"), str))
            if "Google Kalender: list_events(date)" in allsys and "connect_read" in allsys:
                return await route.fulfill(status=200, headers=h, body=sse('Jeg kigger i din kalender.\n\n```json\n{"tool":"connect_read","forbindelse":"Google Kalender","vaerktoej":"list_events","args":{"date":"2026-12-08"}}\n```'))
            return await route.fulfill(status=200, headers=h, body=sse("INGEN VÆRKTØJER"))
        if "MIG er brugerens egne" in sysmsg:
            return await route.fulfill(status=200, headers=h, body=sse(json.dumps({"resume": "Anne vil mødes torsdag, og I har aftalt efter kl. 14.",
                "aabent": ["Hvor mødes I?"], "stemning": "glad", "replies": ["Ved caféen? 😊", "Skal vi sige caféen kl. 14.30?", "Super! Jeg foreslår caféen på hjørnet kl. 14.30 – passer det?"]})))
        return await route.fulfill(status=200, headers=h, body=sse('{"memories":[]}'))

    await page.route("**/*", lambda r: r.fallback() if r.request.url.startswith(BASE) or "/api/chat" in r.request.url or r.request.url.startswith(API)
                     or "cvrapi.dk" in r.request.url or "dataforsyningen.dk" in r.request.url else r.abort())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.route("https://cvrapi.dk/**", cvr)
    await page.route("https://api.dataforsyningen.dk/**", dawa)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")

    async def no_hscroll(where):
        await page.wait_for_function("!document.querySelector('main.vt-enter')", timeout=5000)   # sideskift-animationen glider ind fra siden
        over = await page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        assert over <= 1, f"{name}/{where}: siden kan scrolles vandret ({over}px)"

    async def open_tool(t):
        await page.evaluate(f"document.querySelector('[data-tool={t}]').click()")

    # 1) Første start: telefonen åbner Kom i gang, computeren forsiden
    if mobile:
        await page.wait_for_selector(".fb-page .fb-step.open[data-step=dig]", timeout=15000)
    else:
        await page.wait_for_selector("[data-tab=home]")
        await page.wait_for_timeout(600)
        assert not await page.query_selector(".fb-page"), "computeren skal ikke tvinges ind i guiden"
        await page.evaluate("document.querySelector('[data-tool=forbind]').click(); document.querySelector('[data-tool=tasks]').click()")   # videre med det samme
        await page.wait_for_timeout(1200)
        assert not await page.query_selector(".fb-page"), "Kom i gang tegnede oven i en anden side: " + await page.evaluate("location.href + ' ' + (document.querySelector('#view').firstElementChild||{}).className + ' ' + document.querySelectorAll('.fb-page').length + ' ' + (document.querySelector('.fb-page')?.parentElement?.id)")
        await open_tool("forbind")
        await page.wait_for_selector(".fb-page .fb-step.open[data-step=dig]")
    await page.wait_for_selector(".fb-step[data-step=kalender].done")    # kalender = forbundet på serveren
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-1-kom-i-gang.png"))
    await no_hscroll("kom i gang")

    # 2) Find mig: CVR + adresse → fravælg adressen → kun firmaet gemmes
    await page.fill("#fbId [name=navn]", "René Nielsen")
    await page.fill("#fbId [name=firma]", "René Nielsen Rengøring")
    await page.fill("#fbId [name=adresse]", "Vestergade 1, 8000")
    await page.click("#fbId [type=submit]")
    await page.wait_for_selector(".fb-id[data-i='1']")
    assert "Navnet ligner dit" in await page.inner_text("#fbFound")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-2-fundet.png"))
    await page.click("[data-not='1']")
    await page.click("#fbSave")
    await page.wait_for_selector(".fb-step[data-step=dig].done")
    prof = await page.evaluate("(async () => { const C = await import('./core.js'); return C.state.settings.profile; })()")
    assert prof["navn"] == "René Nielsen" and prof["cvr"] == "12345678", prof
    assert not prof.get("by"), "fravalgt adresse må ikke gemmes"

    # 3) Mail. Telefon: ét tryk på Gmail (Google-login simuleret – serveren sender os tilbage med ?forbundet=gmail).
    #    Computer: iCloud/IMAP-formularen under "iCloud, Outlook eller anden mail".
    await page.click("[data-toggle=mail]")
    if mobile:
        await page.wait_for_selector("[data-connect=gmail]:not([disabled])")
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-2b-mail-et-tryk.png"))
        async with page.expect_navigation():
            await page.click("[data-connect=gmail]")          # ?forbundet=… er ryddet væk
        await page.wait_for_selector(".fb-step[data-step=mail].open .fb-conn")
        srv["mail"] = True                                                       # (Status læser indbakken via serveren)
    else:
        await page.click(".fb-step[data-step=mail] .fb-more > summary")
        await page.select_option("#fbMail [name=provider]", "icloud")
        await page.fill("#fbMail [name=email]", "rene@icloud.com")
        await page.fill("#fbMail [name=password]", "abcd-efgh-ijkl-mnop")
        await page.click("#fbMail [type=submit]")
    await page.wait_for_selector(".fb-step[data-step=mail].done")

    # 4) Digital Post: besked på mail
    await page.click("[data-toggle=post]")
    await page.click(".fb-choice:has(input[value=mail])")
    await page.wait_for_selector(".fb-step[data-step=post].done #fbPostHow .okbox")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-3-digital-post.png"))
    await page.click("[data-toggle=post] ")   # luk og åbn igen → gemt
    await page.click("[data-toggle=post]")
    assert await page.is_checked(".fb-step[data-step=post] input[value=mail]")
    await page.wait_for_selector(".fb-step[data-step=post].done")

    # 5) Beskeder: test Mac'en
    await page.click("[data-toggle=beskeder]")
    await page.click("#fbSms")
    await page.wait_for_selector(".fb-step[data-step=beskeder] .okbox")
    await page.wait_for_selector(".fb-step[data-step=beskeder].done")

    # 5b) Bank: vælg bank → MitID hos banken (simuleret) → tilbage, forbundet
    await page.click("[data-toggle=bank]")
    await page.wait_for_selector("#fbBankPick option[value='Lunar']", state="attached")
    await page.select_option("#fbBankPick", "Lunar")
    async with page.expect_navigation():
        await page.click("#fbBankGo")
    await page.wait_for_selector(".fb-step[data-step=bank].done.open .fb-conn")
    assert "Bank – Lunar" in await page.inner_text(".fb-step[data-step=bank] .fb-conn")

    # 5c) Flere forbindelser: Google Kalender med ét tryk + egen MCP-server
    await page.click("[data-toggle=flere]")
    async with page.expect_navigation():
        await page.click(".fb-step[data-step=flere] [data-connect=gcal]")
    await page.wait_for_selector(".fb-step[data-step=kalender].open.done")   # efter login åbner guiden kalender-trinnet
    await page.click("[data-toggle=flere]")
    await page.wait_for_selector(".fb-step[data-step=flere].open #fbCustom")
    await page.fill("#fbCustom [name=url]", "https://mcp.notion.com/mcp")
    await page.fill("#fbCustom [name=name]", "Notion")
    await page.click("#fbCustom [type=submit]")
    await page.wait_for_selector(".fb-step[data-step=flere].done")
    await page.wait_for_selector(".fb-conns li >> text=Notion")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-3b-forbindelser.png"), full_page=True)
    await no_hscroll("forbindelser")

    # 5d) Chatten bruger forbindelsen: værktøjslisten følger med, data hentes og koges ned til et svar
    await page.evaluate("document.querySelector('[data-tab=chat]').click()")
    await page.wait_for_selector("#input")
    await page.fill("#input", "Hvad står der i min kalender i morgen?")
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_function("document.querySelector('#chat') && document.querySelector('#chat').innerText.includes('tandlæge')", timeout=15000)
    assert srv["calls"] and srv["calls"][0]["tool"] == "list_events" and srv["calls"][0]["confirm"] is False, srv["calls"]
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-3c-chat.png"))

    # 6) Status: dagen, Digital Post, regninger
    await page.evaluate("""(async () => { const C = await import('./core.js');
      C.state.bills = [{ id: 'b1', kreditor: 'TDC', beloeb: 299, forfald: '2026-01-01' }]; C.save('bills'); })()""")
    await open_tool("status")
    await page.wait_for_selector(".st-card")
    await page.wait_for_function("document.querySelector('.st-line') && /Digital Post/.test(document.querySelector('.st-line').textContent)", timeout=8000)
    line = await page.inner_text(".st-line")
    assert "1 aftale i dag" in line and "forfaldne regninger" in line, line
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-4-status.png"), full_page=True)
    await no_hscroll("status")

    # 7) Svar → Hele samtalen
    await open_tool("reply")
    await page.wait_for_selector(".r-mode [data-mode=thread]")
    await page.click(".r-mode [data-mode=thread]")
    await page.wait_for_selector("#tTxt")
    await page.fill("#tTxt", "Anne: Hej! Kan du torsdag?\nRené: Ja, efter kl. 14\nAnne: Super, hvor mødes vi?")
    await page.wait_for_selector(".t-who [data-me='René'].on")      # gættet ud fra profilen
    await page.click("#tGo")
    await page.wait_for_selector(".t-sum")
    await page.wait_for_selector(".reply-card >> nth=2")
    assert "Hvor mødes I?" in await page.inner_text(".t-sum")
    ex = await page.evaluate("(async () => (await import('./core.js')).state.settings.replyExamples)()")
    assert "Ja, efter kl. 14" in ex, ex
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-5-samtale.png"), full_page=True)
    await no_hscroll("samtale")

    # 8) Hent samtalen fra Mac'en
    await page.click(".t-mac summary")
    await page.fill("#tContact", "Anne")
    await page.click("#tMac")
    await page.wait_for_function("document.querySelector('#tTxt').value.includes('Mig: Fint, ses kl. 14')")
    assert srv["mac_args"]["action"] == "sms_read" and srv["mac_args"]["args"]["contact"] == "Anne", srv["mac_args"]
    first = (await page.input_value("#tTxt")).split("\n")[0]
    assert first == "Anne: Kan du torsdag?", first

    # 9) Forsiden: kortet viser fremdriften og kan skjules
    await page.evaluate("document.querySelector('[data-tab=home]').click()")
    await page.wait_for_selector(".fb-home")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-6-forside.png"))
    await page.click("#fbHide")
    assert not await page.query_selector(".fb-home")

    # 7) Forbindelser og Kom i gang hænger sammen: guidekortet står øverst (også når forsidekortet er skjult) og fører til guiden
    await page.evaluate("import('./app.js').then(m => m.go('forbindelser'))")
    await page.wait_for_selector(".fb-guide [data-go=forbind]")
    await page.click(".fb-guide [data-go=forbind]")
    await page.wait_for_selector(".fb-page .fb-foot [data-go=forbindelser]")
    await page.click(".fb-page .fb-foot [data-go=forbindelser]")
    await page.wait_for_selector("#connCard")
    await no_hscroll("forbindelser")

    assert not errors, f"{name}: JavaScript-fejl: {errors}"
    await ctx.close()
    print(f"✓ {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        await run(b, "telefon", {"width": 390, "height": 844}, True)
        await run(b, "computer", {"width": 1280, "height": 860}, False)
        await b.close()


asyncio.run(main())
