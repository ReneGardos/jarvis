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


def sse(events):
    return "".join(f"data: {json.dumps(e)}\n\n" for e in events)


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def setup(browser, viewport):
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    st = {"errors": [], "sent": [], "tool": False}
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
        for flow in (page_flow, chat_flow):
            browser = await p.chromium.launch()
            await flow(browser)
            await browser.close()


asyncio.run(main())
