"""Browsertest: "Din dag" – reaktoren på forsiden og siden: vælg, stryg, færdig + fortryd, skjul, vis mindre, næste skridt, mail/kalender fra serveren.
Kør:  python lite/tests/day_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, datetime, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
NOW = datetime.datetime.now()
AFTALE = (NOW + datetime.timedelta(minutes=5)).astimezone()
SVAR = {"/api/hub/agenda": {"calendars": [{"account": "iCloud"}], "events": [{"id": "e1", "title": "Møde med revisor", "start": AFTALE.isoformat(), "end": (AFTALE + datetime.timedelta(hours=1)).isoformat(), "account": "iCloud"}]},
        "/api/hub/inbox": {"accounts": [{"account": "x"}], "messages": [{"uid": "9", "from": "info@holm.dk", "from_name": "Holm", "subject": "Kan I komme fredag?", "unread": True}]},
        "/api/hub/triage": {"accounts": [{"account": "x"}], "unread": 1, "needs_reply": 1, "bills": 0, "noise": 0, "counts": {"svar": 1}, "headline": "1 venter på dit svar",
                            "items": [{"uid": "x|9", "from": "info@holm.dk", "from_name": "Holm", "subject": "Kan I komme fredag?", "unread": True, "cat": "svar", "cat_label": "Kræver svar",
                                       "score": 100, "rank": 104, "important": True, "reasons": ["Fra Holm", "Stiller et spørgsmål"], "action": {"label": "Svar med Jarvis", "kind": "reply"}}],
                            "important": [{"uid": "x|9", "from": "info@holm.dk", "from_name": "Holm", "subject": "Kan I komme fredag?", "unread": True, "cat": "svar", "cat_label": "Kræver svar",
                                           "score": 100, "rank": 104, "important": True, "reasons": ["Fra Holm", "Stiller et spørgsmål"], "action": {"label": "Svar med Jarvis", "kind": "reply"}}]},
        "/api/approvals": [{"id": 1, "status": "pending", "summary": "sende et opslag", "agent": "Marketing", "risk": 3}, {"id": 2, "status": "pending", "summary": "rykke Holm for svar", "agent": "Salg", "risk": 1, "reason": "Tilbuddet er 8 dage gammelt"}]}
SEED = """async () => { const C = await import('./core.js'), s = C.state, d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
  s.settings.profile = { ...(s.settings.profile || {}), navn: 'René' }; s.settings.kcHome = false; s.settings.wlStarted = true; s.settings.newsSeen = 9999; s.settings.forbind = { ...(s.settings.forbind || {}), dismissed: true, seen: true };
  s.tasks = [{ id: 't1', title: 'Ring til Nordic Kontor', due: d(-1) }, { id: 't2', title: 'Send tilbud', due: d(0) }, { id: 't3', title: 'Bestil sæbe', due: d(3) }];
  s.bills = [{ id: 'r1', kreditor: 'Norlys', beloeb: 1240, forfald: d(0), status: 'ubetalt' }]; s.business = { customers: [{ id: 'k', navn: 'Holm', email: 'info@holm.dk' }], employees: [{ id: 'e1', navn: 'Maria Jensen' }], jobs: [{ id: 'j1', kunde: 'k', dato: d(0), status: 'planlagt' }] };
  for (const k of ['settings', 'tasks', 'bills', 'business']) C.save(k); (await import('./app.js')).go('home'); }"""


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"; f = ROOT / path
    if f.is_file(): await route.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    else: await route.fulfill(status=404, body="")


async def ude(route):
    u = route.request.url
    for k, v in SVAR.items():
        if k in u: return await route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(v))
    await route.abort()


async def run(p, name, viewport):
    b = await p.chromium.launch(); ctx = await b.new_context(viewport=viewport, service_workers="block", has_touch=name == "telefon", is_mobile=name == "telefon")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(20000); errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
    await page.route("**/*", ude); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000); await page.wait_for_timeout(800)
    await page.evaluate("document.addEventListener('jarvis-ask', (e) => { (window.__spurgt ||= []).push(e.detail); e.stopImmediatePropagation(); }, true)")
    await page.evaluate(SEED)
    H = "#rxHome "
    await page.wait_for_function("document.querySelector('#rxHome [data-rx=body]')?.innerText.includes('Marketing')")     # serverens svar er med
    assert await page.locator(H + ".rx-seg").count() == 8 and await page.locator(H + ".rx-row").count() == 3, await page.inner_text(H)
    await page.wait_for_timeout(1500)
    bred = await page.evaluate("document.documentElement.scrollWidth > innerWidth"); assert not bred
    smaa = await page.evaluate("[...document.querySelectorAll('#rxHome button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 38).map((b) => b.innerText)"); assert not smaa, smaa
    if OUT: await page.screenshot(path=str(OUT / f"dag-forside-{name}.png"))
    # Cockpit: målere med rigtige tal ved kernen, Jarvis' forslag med ét tryk, og svar lige på forsiden
    maal = await page.evaluate("[...document.querySelectorAll('#rxHome .ck-g')].map((g) => g.innerText.replace(/\\s+/g, ' ').trim())")
    assert maal == ["3 Opgaver 1 over frist", "1 Mail ulæste", "2 Agenter venter på dig", "1 Vagter denne uge"], maal
    klemt = await page.evaluate("[...document.querySelectorAll('#rxHome .ck-g :is(b, span)')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText)"); assert not klemt, klemt
    await page.locator(H + '.rx-row[data-pick="besoeg:j1"]').click(); assert "Maria er fri" in await page.inner_text(H + ".rx-focus"); await page.click(H + ".rx-focus [data-do=assign]")
    assert await page.evaluate("import('./core.js').then(m => m.state.business.jobs[0].medarbejder)") == "e1"; assert "Maria er sat på vagten" in await page.inner_text("#wlSnack")
    await page.click("#wlSnack button"); assert not await page.evaluate("import('./core.js').then(m => m.state.business.jobs[0].medarbejder)"), "Fortryd skal tage Maria af igen"
    assert await page.inner_text(H + ".ck-say") == "Tryk på kernen, og tal med Jarvis"
    await page.evaluate("""import('./day-ui.js').then((D) => { window.__tap = 0; D.Talk.tap = () => window.__tap++; D.Talk.live = () => window.__live || { on: false };
      D.Talk.send = async (t, o) => { o.onToken('Du har to'); await new Promise((r) => setTimeout(r, 250)); return 'Du har to opgaver i dag.'; }; })""")
    await page.fill("#cmdIn", "Hvad skal jeg nå i dag?"); await page.press("#cmdIn", "Enter")
    await page.wait_for_function("document.querySelector('#rxTalk .ja')?.innerText.includes('Du har to opgaver i dag.')"); assert await page.evaluate("document.body.dataset.tab") == "home"
    assert "Hvad skal jeg nå i dag?" in await page.inner_text("#rxTalk .du")
    await page.evaluate("import('./app.js').then((A) => A.refreshHome ? A.refreshHome() : import('./dashboard.js').then((D) => D.refreshDashboard()))"); await page.wait_for_timeout(300)
    assert "Du har to opgaver" in await page.inner_text("#rxTalk"), "svaret skal overleve, at forsiden tegnes om"
    await page.evaluate("window.__live = { on: true, phase: 'listening', du: '', jarvis: '' }; document.dispatchEvent(new Event('voice-live'))")
    assert await page.inner_text(H + ".ck-say") == "Jeg lytter – tal bare" and await page.get_attribute("#rxHome", "data-say") == "listening"
    await page.evaluate("window.__live = { on: false }; document.dispatchEvent(new Event('voice-live'))"); await page.click("#rxTalk [data-talk=clear]"); assert not await page.locator("#rxTalk .ck-talk").count()
    k = await page.locator(H + ".rx-orb canvas").bounding_box(); await page.mouse.click(k["x"] + k["width"] / 2, k["y"] + k["height"] / 2); assert await page.evaluate("window.__tap") == 1, "et tryk på kernen starter samtalen"
    # Agenten med lav risiko kan besvares ved kernen; den med høj risiko sender dig hen for at se detaljerne
    kald = []; page.on("request", lambda r: kald.append(r.url.split("/api/")[-1]) if r.method == "POST" and "/api/approvals/" in r.url else None)
    await page.evaluate("document.querySelector('#rxHome .rx-hit[data-pick^=\"agent:Agenten Salg\"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))")
    t = await page.inner_text(H + ".rx-focus"); assert "Tilbuddet er 8 dage gammelt" in t and "Godkend" in t and "Afvis" in t, t
    await page.click(H + ".rx-focus [data-do=approve]"); await page.wait_for_function("!document.querySelector('#rxHome .rx-hit[data-pick^=\"agent:Agenten Salg\"]')")
    await page.wait_for_function("[...document.querySelectorAll('.toast, #toast, [role=status]')].some((e) => e.innerText.includes('Godkendt'))"); assert kald == ["approvals/2/approve"], kald
    assert await page.evaluate("[...document.querySelectorAll('#rxHome .ck-g')].some((g) => g.innerText.includes('1') && g.innerText.includes('Agenter'))"), "måleren skal følge med"
    await page.evaluate("document.querySelector('#rxHome .rx-hit[data-pick^=\"agent:Agenten Marketing\"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))")
    assert not await page.locator(H + ".rx-focus [data-do=approve]").count() and "Tag stilling" in await page.inner_text(H + ".rx-focus")
    # Dine steder og stationer: forsiden er kort, og søgningen finder værktøjerne
    await page.evaluate("""import('./core.js').then(async (C) => { const n = Date.now(), e = (v, h) => ({ t: n - h * 3600e3, k: 'view', v }); C.state.activity = [e('tegning', 1), e('tegning', 5), e('bills', 2), e('bills', 30), e('invest', 3)]; C.save('activity'); (await import('./dashboard.js')).refreshDashboard(); })""")
    await page.wait_for_function("document.querySelector('#dashHome .dash-quick button')?.innerText.trim() === 'Tegning'")
    q = await page.evaluate("[...document.querySelectorAll('#dashHome .dash-quick button')].map((b) => b.dataset.go + (b.classList.contains('mit') ? '*' : ''))")
    assert q[:3] == ["tegning*", "bills*", "chat"] and q.count("tegning") == 0 and "live" in q, q
    faner = await page.evaluate("[...document.querySelectorAll('.dash-sta [data-sta]')].map((b) => b.dataset.sta)")
    if faner:
        alle = lambda: page.evaluate("[...document.querySelectorAll('#dashGrid .dash-panel')].map((p) => p.dataset.w)")
        assert faner[-1] == "alt" and len(await alle()) < int(await page.inner_text(".dash-sta [data-sta=alt] small")) + 1
        await page.click(".dash-sta [data-sta=alt]"); assert len(await alle()) == int(await page.inner_text(".dash-sta [data-sta=alt] small")); await page.click(f".dash-sta [data-sta={faner[0]}]")
        assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "fanerne må ikke gøre siden bredere"
    await page.click("#cmdBtn"); await page.fill("#cmdkInput", "u-værdi"); await page.wait_for_selector("#cmdkResults [data-tool]")
    assert not await page.evaluate("/\\p{Extended_Pictographic}/u.test(document.querySelector('#cmdkResults').innerText)"), "ingen emojis i søgningen"
    await page.fill("#cmdkInput", ""); await page.wait_for_function("document.querySelector('#cmdkResults .cmdk-group')?.innerText === 'Dine steder'"); await page.keyboard.press("Escape"); await page.evaluate("document.querySelector('#cmdk').classList.add('hidden'); scrollTo(0, 0)")
    # Vælg med listen: den store tekst, segmentet og lyset følger med
    foer = await page.inner_text(H + ".rx-focus h2"); await page.locator(H + ".rx-row", has_text="Norlys").click()
    assert "Norlys" in await page.inner_text(H + ".rx-focus h2") != foer; assert await page.get_attribute("#rxHome", "data-tone") == "hot"
    if name == "telefon":   # stryg til næste
        nu = await page.inner_text(H + ".rx-focus h2")
        await page.evaluate("""() => { const f = document.querySelector('#rxHome .rx-focus'), t = (x) => new Touch({ identifier: 1, target: f, clientX: x, clientY: 500 });
          f.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(300)], changedTouches: [t(300)] })); f.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(120)] })); }""")
        assert await page.inner_text(H + ".rx-focus h2") != nu
    await page.locator(H + "[data-do=all]").click(); await page.wait_for_selector(".rx-page")
    t = await page.inner_text(".rx-page")
    for x in ("Ring til Nordic Kontor", "Norlys: 1.240 kr.", "Holm venter på svar", "Møde med revisor", "Bestil sæbe", "Længere fremme", "kalender, mail, agenter"): assert x in t, (x, t)
    if OUT: await page.wait_for_timeout(700); await page.screenshot(path=str(OUT / f"dag-side-{name}.png"), full_page=True)
    vaelg = lambda k: page.locator(f'.rx-row[data-pick="{k}"]').click()
    await vaelg("opgave:t1"); await page.click(".rx-dots"); assert "Kommer fra: Din opgaveliste" in await page.inner_text(".rx-more")
    await page.click(".rx-focus [data-do=done]"); await page.wait_for_function("document.querySelector('.rx-done')?.innerText.includes('Ring til Nordic Kontor')")
    assert await page.locator(".rx-seg.done").count() == 1 and await page.evaluate("import('./core.js').then(m => m.state.tasks.find(t => t.id === 't1').done)")
    await page.click("#wlSnack button"); await page.wait_for_function("document.querySelector('.rx-focus').dataset.dk === 'opgave:t1'")
    assert not await page.evaluate("import('./core.js').then(m => m.state.tasks.find(t => t.id === 't1').done)"), "Fortryd skal åbne opgaven igen"
    await vaelg("opgave:t2"); await page.click(".rx-focus [data-do=move]")
    await page.wait_for_function("[...document.querySelectorAll('.rx-sec')][1].innerText.includes('Send tilbud')")
    await vaelg("regning:r1"); await page.click(".rx-focus [data-do=hide]")
    await page.wait_for_function("document.querySelector('.rx-foot').innerText.includes('1 skjult til i morgen')"); assert not await page.locator('.rx-row[data-pick="regning:r1"]').count()
    await page.click("[data-do=unhide]"); await vaelg("regning:r1")
    await page.click(".rx-dots"); await page.click(".rx-focus [data-do=down]"); await page.wait_for_function("document.querySelector('.rx-foot').innerText.includes('Viser mindre af: Regninger')")
    await page.click("[data-do=reset]"); await page.click("[data-do=plan]"); assert "Norlys" in (await page.evaluate("window.__spurgt"))[-1]
    await vaelg("regning:r1"); await page.click(".rx-focus [data-do=act]"); await page.wait_for_function("document.body.dataset.tab === 'bills'")
    assert not errors, errors
    await b.close(); print("OK", name)


async def lille(p, w, h, gammel=False):
    """Telefonen: hovedknappen skal kunne trykkes uden at rulle, feltet må ikke zoome, og et gammelt stilark skal hele sig selv."""
    b = await p.chromium.launch(); c = await b.new_context(viewport={"width": w, "height": h}, is_mobile=True, has_touch=True, device_scale_factor=2, service_workers="block")
    await c.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await c.new_page(); await page.route("**/*", ude); await page.route(BASE + "**", serve)
    if gammel:
        async def css(route):
            if "frisk" in route.request.url: return await serve(route)
            await route.fulfill(content_type="text/css", body=(ROOT / "style.css").read_text().replace("--rx", "--gl"))
        await page.route("**/style.css*", css)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000); await page.wait_for_timeout(800); await page.evaluate(SEED); await page.wait_for_selector("#rxHome .rx-do")
    if gammel: await page.wait_for_function("getComputedStyle(document.querySelector('#rxHome')).getPropertyValue('--rx-cool').trim() !== ''")
    await page.wait_for_timeout(500)
    r = await page.evaluate("""() => { const k = document.querySelector('#rxHome .rx-do').getBoundingClientRect(), t = document.elementFromPoint(k.left + k.width / 2, k.bottom - 6), s = document.querySelector('.rx-stage').getBoundingClientRect().width;
      return { fri: !!t?.closest('.rx-do'), felt: parseFloat(getComputedStyle(document.querySelector('#rxHome .cmdbar input')).fontSize), bred: document.documentElement.scrollWidth - innerWidth, kugle: Math.abs(document.querySelector('.rx-orb canvas').getBoundingClientRect().width - s) < 2 }; }""")
    assert r == {"fri": True, "felt": 16, "bred": 0, "kugle": True}, (w, h, r)
    await b.close(); print("OK", w, h, "gammelt stilark" if gammel else "")


async def main():
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}); await run(p, "computer", {"width": 1280, "height": 900})
        await lille(p, 375, 553); await lille(p, 390, 664); await lille(p, 390, 844, gammel=True)

asyncio.run(main())
