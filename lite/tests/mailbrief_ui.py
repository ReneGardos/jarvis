"""Browsertest: mail-assistenten (falsk server).

1. Forsiden: kortet "Mail-assistent" viser Jarvis' overblik, tællere og de vigtige mails med grund og knap;
   tallet "Ulæst mail" kommer fra samme gennemgang.
2. "Svar med Jarvis" på forsiden åbner mailen på mailsiden med AI'ens svarudkast klar i svarfeltet (intet sendes).
3. Mailsiden: filteret "Vigtige" med antal, kun de vigtige og grunden ved hver.
4. Ingen vandret scroll, ingen fejl i konsollen.

Kør:  python lite/tests/mailbrief_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1] else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"

LONE = {"uid": "gmail-1|t9", "from": "lone@byg.dk", "from_name": "Lone Jensen", "subject": "Tilbud på tag", "snippet": "Kan I komme torsdag?", "date": "2026-12-27T08:00:00Z",
        "unread": True, "account": "rene@gmail.com", "cat": "svar", "cat_label": "Kræver svar", "score": 100, "rank": 104, "important": True,
        "reasons": ["Fra Byg ApS", "Stiller et spørgsmål"], "action": {"label": "Svar med Jarvis", "kind": "reply"}, "amount": None, "due": None}
EL = {"uid": "gmail-1|t12", "from": "faktura@el.dk", "from_name": "El-selskab", "subject": "Din faktura", "snippet": "1.250 kr. forfald 30.12", "date": "2026-12-26T08:00:00Z",
      "unread": True, "account": "rene@gmail.com", "cat": "regning", "cat_label": "Regning", "score": 88, "rank": 88, "important": True,
      "reasons": ["1.250 kr.", "Frist om 4 dage"], "action": {"label": "Læg i regninger", "kind": "bill"}, "amount": 1250, "due": "2026-12-30"}
NYT = {"uid": "gmail-1|t11", "from": "nyhed@shop.dk", "from_name": "nyhed", "subject": "Ugens nyhedsbrev", "snippet": "", "date": "2026-12-25T08:00:00Z", "unread": True,
       "account": "rene@gmail.com", "cat": "nyhedsbrev", "cat_label": "Nyhedsbrev", "score": 14, "rank": 14, "important": False, "reasons": ["Nyhedsbrev"], "action": {"label": "Læs", "kind": "read"}}


def brief(ai):
    imp = [dict(LONE, **({"ai": "Spørger om I kan komme torsdag", "draft": "Hej Lone\n\nJa, torsdag passer fint."} if ai else {})), EL]
    return {"accounts": [{"source": "gmail-1", "account": "rene@gmail.com", "kind": "gmail", "error": ""}], "items": imp + [NYT], "important": imp,
            "counts": {"svar": 1, "regning": 1, "nyhedsbrev": 1}, "unread": 3, "needs_reply": 1, "bills": 1, "noise": 1,
            "headline": "1 venter på dit svar · 1 regning (1.250 kr.) – 1 automatiske sorteret fra", **({"overview": "Lone venter på svar om torsdag, og elregningen skal betales inden 30/12."} if ai else {})}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport=viewport, service_workers="block", has_touch=name == "telefon", is_mobile=name == "telefon")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(20000)
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"triage": [], "send": 0}

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        out = {}
        if path.startswith("/api/sync"):
            return await route.fulfill(status=404, headers=h, body="{}")
        if path == "/api/hub/triage":
            body = json.loads(req.post_data or "{}"); st["triage"].append(body)
            out = brief(bool(body.get("ai")))
        elif path == "/api/mail/accounts":
            out = [{"id": "gmail-1", "address": "rene@gmail.com", "kind": "gmail", "label": "rene@gmail.com (Gmail)", "can_send": True, "can_draft": True, "default": True}]
        elif path == "/api/hub/inbox":
            out = {"accounts": [{"source": "gmail-1", "account": "rene@gmail.com", "kind": "gmail", "error": ""}],
                   "messages": [{**{k: v for k, v in m.items() if k in ("from", "from_name", "subject", "snippet", "date", "unread", "account")}, "source": "gmail-1", "uid": m["uid"].split("|")[1]} for m in (LONE, EL, NYT)]}
        elif path == "/api/hub/message":
            out = {"uid": "t9", "subject": "Tilbud på tag", "from_name": "Lone Jensen", "from": "lone@byg.dk", "account": "rene@gmail.com", "kind": "gmail", "message": "Kan I komme torsdag?",
                   "thread": [{"from": "lone@byg.dk", "from_name": "Lone Jensen", "date": "2026-12-27T08:00:00Z", "to": ["rene@gmail.com"], "text": "Kan I komme torsdag?"}]}
        elif path in ("/api/mail/send", "/api/mail/draft"):
            st["send"] += 1
        elif path in ("/api/devices", "/api/calendar/events", "/api/connect", "/api/approvals"):
            out = []
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("""import('./core.js').then((C) => { const s = C.state; s.settings.kcHome = false; s.settings.wlStarted = true; s.settings.newsSeen = 9999;
      s.settings.forbind = { ...(s.settings.forbind || {}), dismissed: true, seen: true };
      s.business = { ...(s.business || {}), customers: [{ id: 'c1', navn: 'Byg ApS', email: 'lone@byg.dk' }] }; C.save('settings'); C.save('business'); })""")
    go = lambda tab: page.evaluate(f"import('./app.js').then((m) => m.go('{tab}'))")  # noqa: E731

    # 1) Forsiden
    await go("home")
    await page.wait_for_function("document.querySelector('#dashInbox .mb-act') && document.querySelector('#dashInbox')?.innerText.includes('Lone venter på svar om torsdag')", timeout=30000)
    card = await page.inner_text("#dashInbox")
    for x in ("Lone Jensen", "✦ Spørger om I kan komme torsdag", "El-selskab", "1.250 kr. · Frist om 4 dage", "1 sorteret fra", "Åbn mail · 3 ulæste"):
        assert x in card, (x, card)
    assert "Ugens nyhedsbrev" not in card, card
    n = len(st["triage"]); await page.click("#dashInbox [data-mb=refresh]")           # Opdatér: gennemgår igen – og kunderne sendes med, så de rykker op
    await page.wait_for_function(f"true", timeout=1000); await page.wait_for_timeout(800)
    assert len(st["triage"]) > n and st["triage"][-1].get("known", {}).get("lone@byg.dk") == "Byg ApS", st["triage"]
    await page.wait_for_function("document.querySelector('#dashInbox .mb-act')")
    kpi = await page.evaluate("document.querySelector('.kpi-mail .kpi-value')?.textContent || ''")
    assert kpi in ("", "3"), kpi
    assert not await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
    if SHOTS:
        await page.locator("#dashInbox").scroll_into_view_if_needed(); await page.wait_for_timeout(400)
        await page.screenshot(path=str(SHOTS / f"mailbrief-{name}-forside.png"))
    # 1b) Læg i regninger: ét tryk, med beløb og forfald – knappen bliver til "✓ I regninger"
    await page.click('#dashInbox .mb-act[data-mail="gmail-1|t12"]')
    await page.wait_for_function("document.querySelector('#dashInbox .mb-act.done')?.innerText.includes('I regninger')")
    bill = await page.evaluate("import('./core.js').then((m) => (m.state.bills || []).map((b) => [b.kreditor, b.beloeb, b.forfald, b.kilde, b.mail]))")
    assert bill == [["El-selskab", 1250, "2026-12-30", "mail", "gmail-1|t12"]], bill
    # 2) Svar med Jarvis → mailen åbnes med udkastet klar
    await page.click('#dashInbox .mb-act[data-mail="gmail-1|t9"]')
    await page.wait_for_function("document.querySelector('#mxcText')?.value.includes('torsdag passer fint')", timeout=30000)
    assert st["send"] == 0, "intet må sendes uden et tryk"
    if SHOTS:
        await page.wait_for_timeout(500); await page.screenshot(path=str(SHOTS / f"mailbrief-{name}-udkast.png"))
    # 3) Vigtige på mailsiden
    await go("mail")
    await page.wait_for_function("document.querySelector('[data-f=vigtige]')?.innerText.includes('2')", timeout=20000)
    await page.click("[data-f=vigtige]")
    await page.wait_for_function("document.querySelectorAll('.mx-row').length === 2")
    tags = await page.evaluate("[...document.querySelectorAll('.mx-tag.vigtig')].map((e) => e.innerText)")
    assert tags == ["✦ Spørger om I kan komme torsdag", "1.250 kr."], tags
    lab = await page.inner_text("#mxLabel"); assert "Lone venter på svar" in lab, lab
    assert not await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"mailbrief-{name}-vigtige.png"))
    assert not errors, errors
    await b.close()
    print("OK", name)


async def main():
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 900})

asyncio.run(main())
