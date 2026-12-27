"""Browsertest: Jobsøgning – indstillinger på siden (telefon), "Find job og send" og jobagenten fra chatten.
Falsk server (søgning, opslag, mail) og falsk AI. Tjekker at mailen sendes med to PDF-bilag, og at intet sendes to gange.

Kør:  python lite/tests/job_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
POST = "https://www.jobindex.dk/jobannonce/1/lagermedarbejder"
APPLICATION = {"titel": "Lagermedarbejder", "virksomhed": "Coop Aarhus", "email": "job@coop.dk", "ansoeg_via": "email", "frist": "2099-12-20",
               "match": 86, "grund": "Truckcertifikat og fem års lager", "krav_mangler": [], "skal_bruge": [], "emne": "Ansøgning: Lagermedarbejder – Mette Jensen",
               "ansoegning": "Kære Coop Aarhus\n\n" + "Jeg har fem års erfaring fra PostNords lager og truckcertifikat B. " * 8 + "\n\nMed venlig hilsen\nMette Jensen"}


SERVER_ENTRY = {"id": "s1", "status": "planlagt", "sendAt": "2099-01-13T07:52:00+00:00", "titel": "Lagermedarbejder", "virksomhed": "Coop Aarhus",
                "email": "job@coop.dk", "kontaktperson": "Lone Holm", "match": 88, "type": "job", "url": POST, "dato": "2099-01-12",
                "tekst": APPLICATION["ansoegning"], "cvTekst": "# Profil\nLagermedarbejder med truckcertifikat B\n# Erfaring\nPostNord, Aarhus",
                "grund": "Sendes tirsdag kl. 8.52 – det bedste tidspunkt",
                "noter": {"vinkel": "Erfaren og sikkerhedsbevidst", "styrker": ["truckcertifikat B", "plukning"], "mangler": [], "kvalitet": 92, "rettet": True}}


def sse(events):
    return "".join(f"data: {json.dumps(e)}\n\n" for e in events)


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def setup(browser, viewport, server=False):
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    st = {"errors": [], "sent": [], "tool": False, "runs": [], "ticks": 0}
    page.on("pageerror", lambda e: st["errors"].append(str(e)))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        prompt = json.dumps(body.get("messages", []), ensure_ascii=False)
        if body.get("json"):
            text = json.dumps(APPLICATION, ensure_ascii=False) if "ansoegning" in prompt else '{"memories":[]}'
            return await route.fulfill(status=200, headers=h, body=sse([{"text": text}, {"done": {"finish": "stop"}}]))
        if "jobagent_run" in prompt:
            st["tool"] = True
            text = 'Jeg går i gang med at søge for dig.\n\n```json\n{"tool":"jobagent_run","antal":2,"q":"lagermedarbejder"}\n```'
        else:
            text = "Det kan jeg ikke."
        await route.fulfill(status=200, headers=h, body=sse([{"text": text}, {"done": {"finish": "stop"}}]))

    async def api(route):
        path = route.request.url[len(API):].split("?")[0]
        body = json.loads(route.request.post_data or "{}") if route.request.method == "POST" else {}
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        out = {}
        if path.startswith("/api/jobagent/"):
            if not server:                      # ældre server uden jobagenten → appens egen kæde
                return await route.fulfill(status=404, headers=h, body='{"detail":"Not Found"}')
            if path == "/api/jobagent/run":
                st["runs"].append(body)
                out = {"entries": [SERVER_ENTRY], "forslag": ["Truckfører"], "hvorfor": "Truck og lager"}
            elif path == "/api/jobagent/cv":
                st["cv"] = body.get("filename")
                out = {"navn": "Mette Jensen", "email": "mette@mail.dk", "tlf": "12345678", "cv": "# Erfaring\n- 2019-2024 Lagermedarbejder, PostNord, Aarhus\n- Truckcertifikat B og plukning med håndscanner",
                       "stillinger": ["Lagermedarbejder", "Lagerassistent"], "niveau": "Erfaren", "koerekort": "B"}
            elif path == "/api/jobagent/stop":
                st["stop"] = body.get("id")
                out = {"stoppet": True, "entry": {**SERVER_ENTRY, "status": "klar", "sendAt": ""}}
            elif path == "/api/jobagent/tick":
                st["ticks"] += 1
                out = {"changed": [], "sendt": 0, "svar": 0, "opf": 0, "nye": 0}
            return await route.fulfill(status=200, headers=h, body=json.dumps(out))
        if path == "/api/search":
            out = {"answer": "", "sources": [{"url": POST, "title": "Lagermedarbejder – Coop Aarhus", "snippet": "Aarhus, fuldtid"}]}
        elif path == "/api/ansog/side":
            if body.get("url") == POST:
                out = {"url": POST, "title": "Lagermedarbejder – Coop Aarhus", "text": "Coop søger lagermedarbejder i Aarhus. Send ansøgning til job@coop.dk. " * 5, "emails": ["job@coop.dk"]}
            else:
                out = {"url": body.get("url"), "title": "Firma", "text": "Et firma. " * 30, "emails": []}
        elif path == "/api/mail/account":
            out = {"connected": True, "email": "mette@mail.dk"}
        elif path == "/api/mail/accounts":
            out = [{"id": "main", "address": "mette@mail.dk", "kind": "imap", "can_send": True, "can_draft": True, "default": True}]
        elif path == "/api/mail/permissions":
            if route.request.method == "PUT":
                st["perm"] = json.loads(route.request.post_data or "{}")
            out = {"actions": {"send": "approve"}, "standing": {"jobs": {"enabled": True, "daily_max": 5}}}
        elif path == "/api/mail/send":
            st["sent"].append(body)
            out = {"ok": True}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]", state="attached", timeout=90000)
    await page.wait_for_selector("#view > *", timeout=90000)   # opstarten har vist forsiden; før det kan den tegne chatten om under testen
    return ctx, page, st


async def page_flow(browser):
    ctx, page, st = await setup(browser, {"width": 390, "height": 844})
    await page.evaluate("import('./app.js').then((m) => m.go('job'))")
    await page.wait_for_selector("#jobRun", timeout=60000)
    assert await page.locator(".warnbox").count() == 1, "skal vise hvad der mangler"
    await page.fill("form[data-add=stillinger] input", "lagermedarbejder")
    await page.press("form[data-add=stillinger] input", "Enter")
    await page.wait_for_selector("[data-tags=stillinger] .chip.on")
    await page.click("text=Midtjylland")
    await page.fill("#jobNavn", "Mette Jensen")
    await page.fill("#jobEmail", "mette@mail.dk")
    await page.fill("#jobCv", "Uddannet logistikassistent. Fem års erfaring fra PostNords lager i Aarhus med truckcertifikat B, plukning og oplæring af nye kolleger.")
    await page.wait_for_timeout(800)
    s = await page.evaluate("import('./core.js').then((m) => m.state.settings.jobsoeg)")
    assert s["stillinger"] == ["lagermedarbejder"] and s["omraader"] == ["Midtjylland"] and s["navn"] == "Mette Jensen" and "PostNord" in s["cv"], s
    wide = await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
    assert not wide, "siden må ikke kunne scrolles vandret på en telefon"
    if SHOTS:
        await page.screenshot(path=str(SHOTS / "job_settings.png"), full_page=True)
    await page.click("#jobRun")
    await page.wait_for_function("document.querySelector('.job-st.job-sendt')", timeout=60000)
    assert len(st["sent"]) == 1, st["sent"]
    m = st["sent"][0]
    assert m.get("basis") == "standing:jobs", m              # jobagentens stående tilladelse – serveren håndhæver den
    assert m["to"] == ["job@coop.dk"] and m["confirm"] is True and len(m["attachments"]) == 2, m
    assert all(a["mime"] == "application/pdf" for a in m["attachments"])
    if SHOTS:
        await page.screenshot(path=str(SHOTS / "job_sent.png"), full_page=True)
    # Anden gang: samme opslag sendes ikke igen
    await page.click("#jobRun")
    await page.wait_for_function("!document.querySelector('#jobRun').disabled", timeout=60000)
    assert len(st["sent"]) == 1, "samme stilling må ikke søges to gange"
    assert not st["errors"], st["errors"]
    await ctx.close()
    print("OK: siden Jobsøgning (telefon)")


async def server_flow(browser):
    """Jobagenten på serveren: planlagt til det bedste tidspunkt, overvejelser, tilpasset CV, Stop, nye indstillinger."""
    ctx, page, st = await setup(browser, {"width": 390, "height": 844}, server=True)
    await page.evaluate("""import('./core.js').then((m) => { m.state.settings.jobsoeg = { stillinger: ['lagermedarbejder'], byer: ['Aarhus'], navn: 'Mette Jensen', email: 'mette@mail.dk',
      cv: 'Uddannet logistikassistent. Fem års erfaring fra PostNords lager i Aarhus med truckcertifikat B, plukning og oplæring af nye kolleger.' }; m.state.ansog = []; })""")
    await page.evaluate("import('./app.js').then((m) => m.go('job'))")
    await page.wait_for_selector("#jobSelv", state="attached", timeout=60000)
    # Læs CV fra en fil: tomme felter udfyldes, eget navn og CV bevares, forslag vises
    await page.set_input_files("#jobCvRead", files=[{"name": "Mit CV.pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.4 test"}])
    await page.wait_for_function("document.querySelector('#jobCvMsg')?.textContent.includes('udfyldt i forvejen')", timeout=30000)
    s = await page.evaluate("import('./core.js').then((m) => m.state.settings.jobsoeg)")
    assert st.get("cv") == "Mit CV.pdf" and s["koerekort"] == "B" and s["tlf"] == "12345678" and "PostNord" in s["cv"] and "Lagerassistent" in s.get("forslag", []), s
    await page.fill("#jobLoenF", "32.000 kr. pr. måned")
    await page.wait_for_timeout(700)
    await page.click("label.job-sw:has(#jobSelv)")
    await page.select_option("#jobTid", "straks")
    await page.wait_for_timeout(300)
    s = await page.evaluate("import('./core.js').then((m) => m.state.settings.jobsoeg)")
    assert s["selvKoer"] is True and s["tidspunkt"] == "straks", s
    await page.select_option("#jobTid", "bedst")
    await page.click("#jobRun")
    await page.wait_for_function("document.querySelector('.job-st.job-planlagt')", timeout=60000)
    assert st["runs"] and st["runs"][0]["settings"]["selvKoer"] is True, st["runs"]
    assert not st["sent"], "planlagt må ikke sendes fra appen"
    txt = await page.inner_text("#view")
    assert "Planlagt (1)" in txt, txt[:600]
    await page.evaluate("document.querySelectorAll('.job-wait details').forEach((d) => d.open = true)")
    txt = await page.inner_text("#view")
    assert "Sådan tænkte jeg" in txt and "CV tilpasset til dette job" in txt and "92/100" in txt, txt[:1500]
    wide = await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
    assert not wide, "siden må ikke kunne scrolles vandret på en telefon"
    if SHOTS:
        await page.screenshot(path=str(SHOTS / "job_server.png"), full_page=True)
    await page.click("[data-forslag='Truckfører']")
    await page.wait_for_timeout(300)
    s = await page.evaluate("import('./core.js').then((m) => m.state.settings.jobsoeg)")
    assert "Truckfører" in s["stillinger"] and "Truckfører" not in (s.get("forslag") or []), s
    await page.click("[data-stop=s1]")
    await page.wait_for_function("!document.querySelector('[data-stop]')", timeout=10000)
    state = await page.evaluate("import('./core.js').then((m) => m.state.ansog[0].status)")
    assert state == "klar" and st.get("stop") == "s1", (state, st.get("stop"))
    # Formularpakken: to PDF'er, og "Jeg har sendt den" flytter den til sendt med tidspunkt (så svar kan genkendes)
    got = []
    page.on("download", lambda d: got.append(d.suggested_filename))
    await page.click("[data-pdf=s1]")
    await page.wait_for_timeout(2500)
    assert sorted(got) == ["Ansøgning Mette Jensen.pdf", "CV Mette Jensen.pdf"], got
    await page.click("[data-done=s1]")
    e = await page.evaluate("import('./core.js').then((m) => m.state.ansog[0])")
    assert e["status"] == "sendt" and e["sentAt"] and not st["sent"], e
    assert not st["errors"], st["errors"]
    await ctx.close()
    print("OK: jobagenten på serveren (planlagt, overvejelser, Stop)")


async def chat_flow(browser):
    ctx, page, st = await setup(browser, {"width": 1280, "height": 900})
    await page.evaluate("""import('./core.js').then((m) => { m.state.settings.jobsoeg = { stillinger: ['lagermedarbejder'], byer: ['Aarhus'], navn: 'Mette Jensen', email: 'mette@mail.dk',
      cv: 'Uddannet logistikassistent. Fem års erfaring fra PostNords lager i Aarhus med truckcertifikat B, plukning og oplæring af nye kolleger.' }; m.state.ansog = []; })""")
    await page.evaluate("document.querySelector('[data-tab=chat]').click()")
    await page.wait_for_selector("#input", state="visible", timeout=60000)
    await page.fill("#input", "find job som lagermedarbejder i Aarhus og send ansøgningerne for mig")
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_function("[...document.querySelectorAll('.job-st')].some(e => e.textContent.includes('Sendt'))", timeout=60000)
    assert st["tool"], "jobagent_run blev ikke sendt med i prompten"
    assert len(st["sent"]) == 1 and st["sent"][0]["to"] == ["job@coop.dk"], st["sent"]
    assert await page.locator("[data-apply]").count() == 0, "jobagenten skal køre uden at brugeren trykker Udfør"
    if SHOTS:
        await page.screenshot(path=str(SHOTS / "job_chat.png"))
    assert not st["errors"], st["errors"]
    await ctx.close()
    print("OK: jobagenten fra chatten")


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        for flow in (page_flow, server_flow, chat_flow):
            browser = await p.chromium.launch()
            await flow(browser)
            await browser.close()


asyncio.run(main())
