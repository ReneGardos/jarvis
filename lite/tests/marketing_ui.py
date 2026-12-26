"""Browsertest: SUCCESS MARKETING (telefon + computer). Alle 18 sektioner tegnes med data optaget fra den rigtige server
(tests/fixtures/marketing.json) · nødstop, godkendelse, ny kampagne, annonce, konto og opgave til direktøren sender de rigtige kald ·
chatten sender marketingopgaver videre · tekst fra modellen og nettet kan ikke køre kode · ingen vandret scroll, ingen JS-fejl.

Kør:  python lite/tests/marketing_ui.py [mappe-til-skærmbilleder]
Mod en rigtig server:  MK_SERVER=http://127.0.0.1:8123 MK_TOKEN=… python lite/tests/marketing_ui.py /tmp/shots   (kun læsning og tegning)
"""
import asyncio, json, mimetypes, os, pathlib, sys, urllib.request
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE, API = "http://jarvis.test/", "https://jarvis-backend-gilt-seven.vercel.app"
REAL, TOKEN = os.environ.get("MK_SERVER", ""), os.environ.get("MK_TOKEN", "t")
FIX = json.loads((ROOT / "tests/fixtures/marketing.json").read_text())
M = "/api/marketing"
SECTIONS = {"overview": "Aktive kampagner", "director": "Strategiforslag", "employees": "Brand Manager", "social": "Planlagt", "inbox": "Mangler svar", "calendar": "Uden dato", "creative": "Mediebibliotek", "seo": "Prioriteret plan",
            "ads": "Annoncelofter", "leads": "Slå op i CVR", "crm": "Vundet", "email": "Tilføj modtagere", "campaigns": "Ny kampagne", "analytics": "Sådan regnes det", "competitors": "Kilder",
            "automation": "21:00", "business": "Virksomhedens viden", "settings": "Autonomi og rammer"}
FREE = next(c for c in FIX["/b/1/content"] if not c["scheduled_at"] and not c["published_at"] and c["status"] in ("draft", "changes", "reviewed", "awaiting", "failed"))
PICK = "valg-1234567890-abcdefghij"
FIX[f"/b/1/login/{PICK}"] = {"kind": "meta", "name": "Facebook", "found": [{"id": "fb:11", "platform": "facebook", "name": "Success Cleaning", "about": "Side"}, {"id": "fb:12", "platform": "facebook", "name": "Nordical Media", "about": "Side"}, {"id": "ig:21", "platform": "instagram", "name": "@successcleaning", "about": "Instagram"}]}
H = {"content-type": "application/json", "access-control-allow-origin": "*"}


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


def real(method, url, body):
    r = urllib.request.Request(REAL + url, method=method, data=body.encode() if body else None, headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=60) as x:
            return x.status, x.read(), x.headers.get("content-type", "")
    except urllib.error.HTTPError as e:
        return e.code, e.read(), "application/json"


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block", device_scale_factor=1, has_touch=viewport["width"] < 800)
    await ctx.add_init_script(f"localStorage.setItem('jarvis_backend_token',{json.dumps(TOKEN)});localStorage.setItem('jarvis_backend_user',JSON.stringify({{id:1,role:'super_admin',email:'r@x'}}));")
    page = await ctx.new_page()
    page.set_default_timeout(20000)
    errors, calls, dialogs = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def dialog(d):
        dialogs.append(d.message)
        await d.accept()
    page.on("dialog", lambda d: asyncio.ensure_future(dialog(d)))

    async def api(route):
        u, m, body = urlsplit(route.request.url), route.request.method, route.request.post_data
        if m == "OPTIONS":
            return await route.fulfill(status=204, headers={**H, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.path.startswith(M) or m != "GET":
            calls.append((m, u.path, json.loads(body) if body else None))
        if REAL and u.path.startswith((M, "/api/jobs/", "/api/approvals")):
            st, raw, ct = await asyncio.to_thread(real, m, u.path + (f"?{u.query}" if u.query else ""), body)
            return await route.fulfill(status=st, headers={**H, "content-type": ct}, body=raw)
        out = {}
        if u.path.startswith(M) and m == "GET":
            key = u.path[len(M):].replace("/b/2", "/b/1")   # den anden virksomhed låner den førstes data
            if key.endswith("/file"):
                return await route.fulfill(status=200, headers={**H, "content-type": "image/svg+xml"}, body='<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')
            if key not in FIX:
                return await route.fulfill(status=404, headers=H, body='{"detail":"Findes ikke"}')
            out = FIX[key]
        elif u.path == f"{M}/ask":
            out = {"type": "plan", "job_id": 900, "business_id": 1, "text": "AI Marketing Director er i gang for **Success Cleaning ApS**."}
        elif u.path.endswith("/advance"):
            out = {"job": {"id": 900, "goal": "x", "status": "succeeded", "terminal": True, "steps": [], "result": "Planen er færdig."}, "ran": None}
        elif u.path == f"{M}/stop":
            out = {"stopped": True, "text": "Nødstoppet er slået til for alle virksomheder."}
        elif u.path.endswith("/share"):
            out = {"id": 3}
        elif u.path.endswith("/campaigns") or u.path.endswith("/ads"):
            out = {"id": 1}
        elif "/login/" in u.path:
            out = [{"platform": "facebook", "name": "Success Cleaning", "status": "ok", "error": ""}]
        elif u.path == "/api/secrets" or u.path.startswith("/api/secrets/"):
            out = {"ok": True}
        elif "/accounts/" in u.path:
            out = {"status": "error", "error": "Nøglen blev afvist"}
        elif u.path.endswith("/start"):
            out = {"status": "paused", "message": "Kampagnen er oprettet på pause hos Meta.", "job_id": 900}
        elif u.path.startswith("/api/approvals/"):
            out = {"ok": True, "result": {"message": "Udgives nu"}}
        elif u.path == "/api/health":
            out = {"version": "3.0.0-dev", "database": True}
        elif u.path == "/api/jobs/live":
            out = {"unchanged": True}
        await route.fulfill(status=200, headers=H, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, "blob:", "data:")) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    for _ in range(3):
        await page.evaluate("import('./app.js').then(m => m.go('marketing'))")
        try:
            await page.wait_for_selector(".mk-body", timeout=15000)
            break
        except Exception:
            pass
    wide = viewport["width"] >= 1040

    async def goto(sec):
        if wide:
            await page.click(f"[data-sec='{sec}']")
        else:
            # telefonen har sin egen menu i bunden; resten ligger under Mere
            await page.click(".mk-tabs [data-do='menu']")
            await page.click(f".mk-menu [data-sec='{sec}']")
        await page.wait_for_function("(t) => document.querySelector('.mk-body')?.innerHTML.includes(t)", arg=SECTIONS[sec])
        await page.wait_for_timeout(120)

    async def sent(method, path):
        for _ in range(80):
            hit = [c for c in calls if c[0] == method and c[1] == M + path]
            if hit:
                return hit[-1][2]
            await page.wait_for_timeout(100)
        raise AssertionError((method, path, [c[:2] for c in calls if c[0] != "GET"]))

    async def drag(src, dst):
        """Mus på computer. På telefon: hold fingeren nede, og træk (rigtige touch-hændelser)."""
        await page.locator(src).first.scroll_into_view_if_needed()
        a, b = [await page.locator(x).first.bounding_box() for x in (src, dst)]
        # begge skal være på skærmen samtidig
        await page.evaluate("([y, h]) => scrollBy(0, y + h / 2 - innerHeight / 2)", [(a["y"] + b["y"]) / 2, (a["height"] + b["height"]) / 2])
        await page.wait_for_timeout(150)
        a, b = [await page.locator(x).first.bounding_box() for x in (src, dst)]
        p0, p1 = (a["x"] + 30, a["y"] + a["height"] / 2), (b["x"] + min(30, b["width"] / 2), b["y"] + min(40, b["height"] / 2))
        if wide:
            await page.mouse.move(*p0)
            await page.mouse.down()
            await page.mouse.move((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, steps=4)
            await page.mouse.move(*p1, steps=4)
        else:
            cdp = await ctx.new_cdp_session(page)
            pt = lambda q: [{"x": q[0], "y": q[1]}]
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": pt(p0)})
            await page.wait_for_timeout(450)
            for i in range(1, 6):
                await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": pt((p0[0] + (p1[0] - p0[0]) * i / 5, p0[1] + (p1[1] - p0[1]) * i / 5))})
        # på telefonen ruller tavlen selv videre, til den næste kolonne er under fingeren
        await page.wait_for_function("(d) => document.querySelector('.mk-ghost') && document.querySelector(d)?.classList.contains('mk-over')", arg=dst, timeout=6000)
        if SHOTS and "day" in dst:
            await page.screenshot(path=str(SHOTS / f"mk-{name}-traek.png"))
        if wide:
            await page.mouse.up()
        else:
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        await page.wait_for_function("() => !document.querySelector('.mk-ghost')")

    assert "Powered by JARVIS AI" in await page.text_content(".mkt")
    if not wide:
        assert await page.evaluate("[...document.querySelectorAll('.top, .dock')].every(e => !e.offsetParent)"), "bureauet skal fylde hele telefonen"
    await page.select_option(".mk-pick select", "1")   # listen er alfabetisk; vælg Success Cleaning ApS
    await page.wait_for_selector("text=Aktive kampagner")
    for sec in SECTIONS:
        await goto(sec)
        over = await page.evaluate("[document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.mk-body > *')].map(e => Math.round(e.getBoundingClientRect().right - document.querySelector('.mkt').getBoundingClientRect().right))]")
        assert max(over) <= 1, (name, sec, over)
        small = await page.evaluate("[...document.querySelectorAll('.mkt button, .mkt select, .mkt input:not([type=checkbox]):not([type=radio]):not([hidden])')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 32).map(e => e.outerHTML.slice(0, 90))")
        assert not small, (name, sec, small[:3])
        txt = await page.inner_text(".mk-body")
        assert not [w for w in ("undefined", "NaN", "[object", "null") if w in txt], (sec, txt[:500])
        if SHOTS:
            await page.screenshot(path=str(SHOTS / f"mk-{name}-{sec}.png"), full_page=not wide)
    assert not await page.evaluate("window.XSS"), "tekst fra serveren kørte kode"
    await goto("competitors")
    assert not await page.query_selector("a[href^='javascript:']")
    if REAL:
        assert not errors, errors
        return await browser.close()

    # godkendelse, nødstop og opgave til direktøren
    await goto("overview")
    ap = FIX["/b/1/approvals"][0]
    await page.click("[data-do='approve']")
    await page.wait_for_selector("text=Udgives nu")
    assert any(c[1] == f"/api/approvals/{ap['id']}/approve" for c in calls)
    if not wide:
        await page.click(".mk-tabs [data-do='menu']")
    await page.click("[data-do='stop-all'] >> visible=true")
    assert await sent("POST", "/stop") == {"on": True}
    if not wide:
        await page.click(".mk-tabs [data-do='menu']")
    await page.click(f"{'.mk-tools' if wide else '.mk-tabs'} [data-do='ask-open']")
    await page.fill("#mkAsk", "Lav et opslag om vinduer")
    await page.press("#mkAsk", "Enter")
    assert await sent("POST", "/ask") == {"text": "Lav et opslag om vinduer", "business_id": 1}
    await page.wait_for_selector(".mk-note:has-text('er i gang')")
    # ny kampagne
    await goto("campaigns")
    await page.click("[data-key='fold-campaign'] > summary")
    f = "form[data-form='campaign']"
    await page.fill(f"{f} [name=name]", "Forår")
    await page.fill(f"{f} [name=goal]", "20 nye kunder")
    await page.fill(f"{f} [name=budget_dkk]", "5000")
    await page.click(f"{f} .gold")
    b = await sent("POST", "/b/1/campaigns")
    assert b["budget_dkk"] == 5000 and b["channels"] == ["facebook", "instagram", "linkedin"] and b["start_on"] is None
    await sent("POST", "/b/1/campaigns/1/start")
    # annonce: beløbet bekræftes og sendes præcis, som det vises
    await goto("ads")
    await page.click("[data-do='ad-start']")
    assert await sent("POST", "/b/1/ads/1/start") == {"daily_budget_dkk": 100.0} and "100" in dialogs[-1]
    # indbakken: forslaget står klar, men sendes først, når man trykker
    await goto("inbox")
    assert "Skriv til os med adressen" in await page.input_value("form[data-form='reply'][data-id='1'] textarea")
    assert not [c for c in calls if c[1].endswith("/reply")] and not await page.evaluate("window.XSS")
    await page.fill("form[data-form='reply'][data-id='1'] textarea", "Hej Kim. Ring til os.")
    await page.click("form[data-form='reply'][data-id='1'] .gold")
    assert await sent("POST", "/b/1/inbox/1/reply") == {"text": "Hej Kim. Ring til os."}
    await page.click("[data-do='inbox-done'][data-id='4'][data-on='0']")
    assert await sent("POST", "/b/1/inbox/4/done") == {"on": False}
    # forhåndsvisningen følger teksten, mens man skriver
    await goto("social")
    await page.click("[data-do='content-new']")
    await page.fill("form[data-form='content'] [name=body]", "Nyt opslag <b onclick=1>x</b> " + "ord " * 120)
    await page.fill("form[data-form='content'] [name=hashtags]", "rengøring")
    await page.wait_for_selector(".mk-pv.facebook")
    assert await page.locator(".mk-pv button").count() == 1 and not await page.query_selector(".mk-pv b[onclick]")
    await page.click(".mk-pv button")
    assert "#rengøring" in await page.inner_text(".mk-pv")
    await page.select_option("form[data-form='content'] [name=platform]", "instagram")
    await page.wait_for_selector(".mk-pv.instagram")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"mk-{name}-preview.png"))
    # et kort ord i feltet øverst er en genvej
    await page.click(f"{'.mk-tools' if wide else '.mk-tabs'} [data-do='ask-open']")
    await page.fill("#mkAsk", "indbak")
    await page.click("#mkJump >> text=Gå til Indbakke")
    await page.wait_for_selector(".mk-inbox")
    assert await page.input_value("#mkAsk") == ""
    # kalenderen: træk et opslag til en anden dag, skift visning, og opret på dagen
    await goto("calendar")
    await page.click("[data-do='cal-view'][data-id='week']")
    await page.wait_for_selector(".mk-week")
    await page.click("[data-do='cal-view'][data-id='month']")
    chip = FREE["id"]
    target = await page.evaluate("[...document.querySelectorAll('.mk-dayc:not(.out)')].at(-1).dataset.day")
    await drag(f".mk-tray [data-id='{chip}']", f".mk-dayc[data-day='{target}']")
    when = (await sent("POST", f"/b/1/content/{chip}/move"))["when"]
    assert when[:10] == target and "T" in when, (when, target)
    await page.click(f"[data-do='cal-day'][data-id='{target}']")
    q = "form[data-form='quick']"
    await page.fill(f"{q} [name=body]", "Forårsrengøring til fast pris")
    await page.click(f"{q} button[value=save]")
    b = await sent("POST", "/b/1/content")
    assert b["platform"] == "facebook" and b["scheduled_at"][:10] == target and b["body"] == "Forårsrengøring til fast pris"
    await page.fill(f"{q} [name=body]", "Vinduer")
    await page.click(f"{q} button[value=ai]")
    await page.wait_for_function("() => document.querySelector('.mk-note')")
    assert "facebook om: Vinduer" in [c for c in calls if c[1] == f"{M}/ask"][-1][2]["text"]
    # en artikel på hjemmesiden bliver til en LinkedIn-kladde, som åbnes til gennemsyn
    await goto("social")
    await page.click(".mk-post[data-id='6']")
    await page.click("[data-do='share'][data-id='6']")
    await sent("POST", "/b/1/content/6/share")
    await page.wait_for_selector("form[data-form='content'][data-id='3']")
    # CRM: træk et lead til næste trin
    await goto("crm")
    deal = FIX["/b/1/crm"]["deals"][0]
    order = [x["key"] for x in FIX["/b/1/crm"]["pipeline"]["stages"]]
    to = order[order.index(deal["stage"]) + 1]
    await drag(f".mk-board [data-id='{deal['id']}']", f".mk-col[data-stage='{to}']")
    assert await sent("PATCH", f"/b/1/crm/deals/{deal['id']}") == {"stage": to}
    # ét login: Facebook sender videre, LinkedIn viser opsætningen først, WordPress sender adressen
    await goto("settings")
    await page.click("[data-do='connect'][data-id='linkedin']")
    await page.wait_for_selector("form[data-form='app-setup'] code")
    assert "/public/login/callback" in await page.inner_text(".mk-copy code")
    await page.fill("form[data-form='app-setup'] [name=id]", "klient-id-123")
    await page.fill("form[data-form='app-setup'] [name=secret]", "klient-hemmelighed")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"mk-{name}-opsaetning.png"))
    await page.click("form[data-form='app-setup'] .gold")
    for _ in range(40):
        if sum("/api/secrets" in c[1] for c in calls) == 2:
            break
        await page.wait_for_timeout(100)
    assert sum("/api/secrets" in c[1] for c in calls) == 2, [c[:2] for c in calls[-6:]]
    await page.wait_for_selector("text=LinkedIn er klar")
    # konto: nøglen sendes, men bliver ikke stående på skærmen
    await goto("settings")
    await page.click(".mk-adv > summary")
    await page.click("[data-do='account'][data-id='facebook']")
    await page.fill("form[data-form='account'] [name=page_id]", "123")
    await page.fill("form[data-form='account'] [name=token]", "hemmelig-noegle-123")
    await page.click("form[data-form='account'] .gold")
    assert (await sent("PUT", "/b/1/accounts/facebook"))["token"] == "hemmelig-noegle-123"
    await page.wait_for_selector("text=Nøglen blev afvist")
    assert "hemmelig-noegle" not in await page.content()
    # det, man er ved at skrive, overlever en opdatering i baggrunden
    await goto("business")
    await page.fill("form[data-form='note'] [name=text]", "Halvt færdig tekst")
    await page.wait_for_timeout(9000)
    assert await page.input_value("form[data-form='note'] [name=text]") == "Halvt færdig tekst"
    # chatten: marketing går til direktøren
    n = len([c for c in calls if c[1] == f"{M}/ask"])
    await page.evaluate("import('./app.js').then(m => m.go('chat'))")
    await page.wait_for_selector("#input")
    await page.fill("#input", "JARVIS, start en kampagne")
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_selector("#chat >> text=er i gang for")
    asks = [c for c in calls if c[1] == f"{M}/ask"]
    assert len(asks) == n + 1 and asks[-1][2]["text"] == "start en kampagne", asks[-1]
    await page.wait_for_selector("#chat >> text=Planen er færdig.")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"mk-{name}-chat.png"))
    # tilbage fra login hos Meta: vælg side, og forbind
    await page.goto(BASE + f"index.html?mk_virksomhed=1&mk_valg={PICK}#marketing")
    await page.wait_for_selector("form[data-form='pick']", timeout=60000)
    assert "mk_valg" not in page.url
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"mk-{name}-vaelg.png"))
    # den side, der ligner virksomhedens navn, er foreslået; den anden virksomheds side er ikke
    assert await page.is_checked("form[data-form='pick'] input[value='fb:11']")
    await page.click("form[data-form='pick'] .gold")
    assert await sent("POST", f"/b/1/login/{PICK}") == {"ids": ["fb:11", "ig:21"]}
    await page.wait_for_selector("text=Success Cleaning er forbundet.")
    await page.goto(BASE + "index.html?mk_virksomhed=1&mk_fejl=Login%20blev%20afbrudt%3Cimg%20src%3Dx%20onerror%3D%22window.XSS%3D1%22%3E#marketing")
    await page.wait_for_selector(".mk-note.bad:has-text('Login blev afbrudt')", timeout=60000)
    assert not await page.evaluate("window.XSS")
    assert not errors, errors
    await browser.close()


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await asyncio.gather(run(p, "telefon", {"width": 390, "height": 844}), run(p, "computer", {"width": 1440, "height": 900}))
    print("SUCCESS MARKETING: alle 18 sektioner OK på telefon og computer")

asyncio.run(main())
