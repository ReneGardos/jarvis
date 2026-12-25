"""Browsertest: SUCCESS MARKETING (telefon + computer). Alle 17 sektioner tegnes med data optaget fra den rigtige server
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
SECTIONS = {"overview": "Aktive kampagner", "director": "Strategiforslag", "employees": "Brand Manager", "social": "Planlagt", "calendar": "Uden dato", "creative": "Mediebibliotek", "seo": "Prioriteret plan",
            "ads": "Annoncelofter", "leads": "Slå op i CVR", "crm": "Vundet", "email": "Tilføj modtagere", "campaigns": "Ny kampagne", "analytics": "Sådan regnes det", "competitors": "Kilder",
            "automation": "21:00", "business": "Virksomhedens viden", "settings": "Autonomi og rammer"}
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
    ctx = await browser.new_context(viewport=viewport, service_workers="block", device_scale_factor=1)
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
        elif u.path.endswith("/campaigns") or u.path.endswith("/ads"):
            out = {"id": 1}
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
            await page.select_option("[data-section]", sec)
        await page.wait_for_function("(t) => document.querySelector('.mk-body')?.innerHTML.includes(t)", arg=SECTIONS[sec])
        await page.wait_for_timeout(120)

    async def sent(method, path):
        for _ in range(80):
            hit = [c for c in calls if c[0] == method and c[1] == M + path]
            if hit:
                return hit[-1][2]
            await page.wait_for_timeout(100)
        raise AssertionError((method, path, [c[:2] for c in calls if c[0] != "GET"]))

    assert "POWERED BY JARVIS AI" in await page.inner_text(".mk-head")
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
    await page.click("[data-do='stop-all']")
    assert await sent("POST", "/stop") == {"on": True}
    await page.fill("#mkAsk", "Lav et opslag om vinduer")
    await page.press("#mkAsk", "Enter")
    assert await sent("POST", "/ask") == {"text": "Lav et opslag om vinduer", "business_id": 1}
    await page.wait_for_selector(".mk-note:has-text('er i gang')")
    # ny kampagne
    await goto("campaigns")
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
    # konto: nøglen sendes, men bliver ikke stående på skærmen
    await goto("settings")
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
    assert not errors, errors
    await browser.close()


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await asyncio.gather(run(p, "telefon", {"width": 390, "height": 844}), run(p, "computer", {"width": 1440, "height": 900}))
    print("SUCCESS MARKETING: alle 17 sektioner OK på telefon og computer")

asyncio.run(main())
