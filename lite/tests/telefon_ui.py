"""Browsertest: siden Telefon – bestil bord, Jarvis svarer, og call center (find → ring → udfald). Falsk server og falsk AI.

Kør:  python lite/tests/telefon_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
H = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
SEED = """import('./core.js').then(({ state, save }) => { state.settings.profile = { navn: 'René Test' };
  state.settings.leads = { profil: { tilbud: 'vinduespolering' }, afvist: [], list: [
    { id: 'a', navn: 'Holm Tandklinik ApS', telefon: '86 11 22 33', status: 'ny', score: 8, branche: 'Praktiserende tandlæger', adresse: 'Gade 1, 8800 Viborg', hvorfor: 'Klinik med store vinduer', krog: 'Jeg kan se, I har klinik i Viborg.' },
    { id: 'b', navn: 'Revisor Bak', telefon: '86 44 55 66', status: 'ny', score: 5, branche: 'Bogføring og revision', adresse: 'Vej 2, 8800 Viborg', ikke_i_cvr: true },
    { id: 'c', navn: 'Beskyttet A/S', telefon: '86 77 88 99', status: 'ny', score: 2, reklamebeskyttet: true }] }; save('settings'); })"""


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block", timezone_id="Europe/Copenhagen", locale="da-DK")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors, posts, dialogs, st = [], [], [], {"bland": False, "answer": {}}
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def dialog(d):
        dialogs.append(d.message)
        await d.accept()
    page.on("dialog", dialog)

    async def api(route):
        r, path = route.request, route.request.url.split(".app", 1)[1].split("?")[0]
        if r.method == "OPTIONS":
            return await route.fulfill(status=204, headers=H)
        body = json.loads(r.post_data or "{}") if r.method in ("POST", "PUT") else {}
        out = {}
        if path.startswith("/api/sync"):                       # rigtig lille server: gem og giv det samme tilbage
            doc = st.setdefault("sync", {}).setdefault(path, {"rev": 0, "data": []})
            if r.method == "PUT":
                doc.update(rev=doc["rev"] + 1, data=body.get("data", []))
            out = doc
        elif path == "/api/phone/status":
            out = {"bland": st["bland"], "voices": [], "from_number": "", "calls_today": 0, "max_per_day": 20, "twilio": False, "answer": st["answer"]}
        elif path == "/api/phone/numbers":
            out = {"numbers": ["+4522334455"]}
        elif path == "/api/phone/answer":
            st["answer"] = out = {"number": body["number"], "about": body["about"]}
        elif path == "/api/phone/call":
            posts.append(body)
            pre = {"to": "+4586123456", "first_sentence": "Hej, det er Renés AI-assistent, der ringer på vegne af René.", "voice": "Karen", "from": "Blands nummer", "max_minutes": 10}
            out = {"call_id": "c1", "preview": pre} if body["confirmed"] else {"needs_confirm": True, "preview": pre}
        elif path == "/api/phone/calls":
            out = {"ud": [], "ind": [{"id": "i1", "at": "2026-12-25T10:00:00Z", "from": "+4599887766", "to": "+4522334455", "minutes": 1.2, "done": True, "error": "", "inbound": True}]}
        elif path == "/api/phone/calls/i1":
            out = {"id": "i1", "done": True, "inbound": True, "from": "+4599887766", "summary": "Hansen vil have pris på vinduer. Haster ikke.", "transcript": "Jarvis: Hej", "error": "", "result": ""}
        elif path == "/api/phone/calls/c1":
            out = {"id": "c1", "done": True, "inbound": False, "to": "+4586123456", "summary": "Bord til 4 er bestilt kl. 18:30.", "transcript": "Jarvis: Hej", "error": "", "result": "løst"}
        elif path == "/api/leads/undersoeg":
            out = {"url": "https://holm.dk/", "score": 48, "titel": "Holm", "ms": 2400, "emails": ["info@holm.dk"], "mangler": [{"key": "viewport"}, {"key": "speed"}],
                   "teknik": {"cms": "WordPress", "copyright": 2016, "ring_link": False, "formular": False, "booking": False, "maaling": True, "gammel_teknik": []},
                   "sider": [{"slags": "forside", "url": "https://holm.dk/", "tekst": "Velkommen til Holm Tandklinik i Viborg med seks behandlingsrum"}], "billede": ""}
        elif path == "/api/search":
            out = {"answer": "", "sources": []}
        await route.fulfill(status=200, headers=H, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route("https://jarvis-backend-gilt-seven.vercel.app/**", api)
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate(SEED)
    go = lambda: page.evaluate("import('./app.js').then((m) => m.go('telefon'))")

    async def shot(n):
        await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=10000)
        w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert w <= 1, f"vandret scroll {w}px ({name} {n})"
        if SHOTS:
            await page.evaluate("document.querySelectorAll('.toast,#toast').forEach((t) => t.classList.add('hidden'))")
            await page.screenshot(path=str(SHOTS / f"telefon-{n}-{name}.png"), full_page=True)

    # 1) Ikke forbundet: siden siger, hvad der mangler
    await go()
    await page.get_by_text("Telefonen er ikke forbundet endnu.").wait_for(timeout=30000)
    await shot("0-start")

    # 2) Bestil bord: mangler siges, opkaldet vises før det sker, og resultatet kan lægges i kalenderen
    st["bland"] = True
    await page.evaluate("import('./app.js').then((m) => m.go('home'))")
    await go()
    await page.get_by_text("Ingen opkald endnu.").wait_for(timeout=30000)
    await page.click("#tfGo")
    await page.get_by_text("Jeg mangler: telefonnummer").wait_for()
    for k, v in {"sted": "Restaurant Latin", "nummer": "86 12 34 56", "dato": "2099-12-31", "tid": "18:30", "antal": "4"}.items():
        await page.fill(f'#tfRing [name="{k}"]', v)
    await page.click("#tfGo")
    await page.get_by_text("Ringer til +4586123456").wait_for()
    assert [b["confirmed"] for b in posts] == [False, True] and "4 personer" in posts[0]["task"] and "René Test" in posts[0]["task"]
    assert "Ring til +4586123456?" in dialogs[0]
    await page.get_by_text("Læg kl. 18:30 i kalenderen").wait_for(timeout=30000)
    await shot("1-ring")

    # 2b) "Bestil en pizza" i samtalen: kortet spørger, "ja" ringer op, og svaret lander i samtalen
    n = len(posts)
    r = await page.evaluate("""async () => { const R = await import('./ring.js'), A = await import('./app.js');
      const net = async () => ({ ok: true, json: async () => [{ class: 'amenity', name: 'Pizzeria Napoli', extratags: { phone: '86 11 22 33' }, address: { postcode: '8800', city: 'Viborg' } }] });
      const f = await R.forbered({ sted: 'Pizzeria Napoli', by: 'Viborg', opgave: 'Bestil to pizzaer til afhentning kl. 18' }, {}, net);
      return [f.text, await A.sendMessage('ja tak')]; }""")
    assert r[0].endswith("Skal jeg ringe?") and "Jeg ringer til Pizzeria Napoli" in r[1], r
    assert [b["confirmed"] for b in posts[n:]] == [False, True]
    await page.wait_for_function("import('./core.js').then(({ state }) => state.conversations.some((c) => c.messages.some((m) => /Jeg har talt med Pizzeria Napoli/.test(m.content))))", timeout=30000)
    # Fuldautomatisk: stedet er nævnt af brugeren selv → der ringes uden et ja
    n = len(posts)
    t = await page.evaluate("""async () => { const R = await import('./ring.js');
      const net = async () => ({ ok: true, json: async () => [{ class: 'amenity', name: 'Pizzeria Napoli', extratags: { phone: '86 11 22 33' }, address: { postcode: '8800', city: 'Viborg' } }] });
      return (await R.forbered({ sted: 'Pizzeria Napoli', by: 'Viborg', opgave: 'Bestil en calzone til afhentning kl. 19' }, { sagt: 'bestil en calzone hos Napoli til kl. 19', friskt: true, sig() {} }, net)).text; }""")
    assert t.startswith("Jeg ringer til Pizzeria Napoli"), t
    assert [b["confirmed"] for b in posts[n:]] == [False]
    for _ in range(40):
        if len(posts) == n + 2:
            break
        await page.wait_for_timeout(500)
    assert [b["confirmed"] for b in posts[n:]] == [False, True]
    posts[:] = posts[:2]
    await go()

    # 3) Svar for mig
    await page.click('[data-fane="svar"]')
    await page.fill("#svOm", "Vi pudser vinduer i Midtjylland.")
    await page.click("#svGem")
    await page.get_by_text("**004*+4522334455#").wait_for(timeout=20000)
    await page.click('[data-kald="i1"]')
    await page.get_by_text("Hansen vil have pris på vinduer").wait_for()
    await shot("2-svar")

    # 4) Call center: bedste firma først, beskyttede er ikke på listen, udfald flytter til næste
    await page.click('[data-fane="center"]')
    assert "Holm Tandklinik" in await page.inner_text("#ccNu h3")
    assert await page.get_attribute("#ccRing", "href") == "tel:86112233"
    assert await page.locator('[data-lead="c"]').count() == 0
    await page.click('[data-filter="ikke"]')                    # beskyttede kan ses, men ikke vælges
    assert await page.locator('[data-lead="c"]').is_disabled() and "Reklamebeskyttet" in await page.inner_text("#ccRows")
    await page.click('[data-filter="alle"]')
    await page.fill("#ccSoeg", "revisor")
    assert await page.locator("#ccRows [data-lead]").count() == 1
    async with page.expect_download() as dl:
        await page.click("#ccCsv")
    assert "Revisor Bak" in pathlib.Path(await (await dl.value).path()).read_text(encoding="utf-8-sig")
    await page.fill("#ccSoeg", "")
    # Undersøg grundigt: rapporten står på kortet bagefter (sælger hjemmesider → siden måles)
    await page.evaluate("import('./core.js').then(({ state }) => { state.settings.leads.profil.tilbud = 'hjemmesider'; state.settings.leads.list[0].web = 'https://holm.dk'; })")
    await page.click("#ccUnd")
    await page.locator("#ccNu").get_by_text("Siden er ikke lavet til mobil").first.wait_for(timeout=90000)
    await shot("5-rapport")
    await page.click("#ccSkriv")
    await page.locator(".tf-manus").wait_for(timeout=60000)
    await shot("3-center")
    await page.locator("#ccNu .tf-mere summary").click()
    await page.click("#ccAi")
    await page.get_by_text("Skriv først, hvornår og hvordan de sagde ja.").wait_for()
    assert len(posts) == 2                                     # intet opkald uden samtykke
    await page.click('[data-ud="moede"]')
    await page.get_by_text("Vælg dato og tid for mødet først.").wait_for()
    await page.fill("#ccNote", "Tager telefonen efter kl. 14")
    await page.click('[data-ud="ikke_hjemme"]')
    await page.wait_for_function("document.querySelector('#ccNu h3').textContent.includes('Revisor Bak')")
    await page.get_by_text("Ikke genkendt i CVR").wait_for()
    await page.click('[data-ud="aldrig"]')
    await page.wait_for_function("document.querySelector('#tfBody').textContent.includes('Ringelisten er tom lige nu')")
    l = await page.evaluate("import('./core.js').then(({ state }) => state.settings.leads.list)")
    assert l[0]["ring_igen"] and l[0]["note"].startswith("Tager") and l[1]["ring_aldrig"] is True
    await shot("4-tom")
    assert not errors, errors
    await browser.close()
    print("ok", name)


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "mobil", {"width": 390, "height": 844})
        await run(p, "pc", {"width": 1280, "height": 860})

asyncio.run(main())
