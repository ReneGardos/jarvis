"""Browsertest: "Din dag" – kortet på forsiden og siden: fold ud, færdig + fortryd, skjul, vis mindre, næste skridt, mail/kalender fra serveren.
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
        "/api/approvals": [{"id": 1, "status": "pending", "summary": "sende et opslag", "agent": "Marketing", "risk": 3}]}
SEED = """async () => { const C = await import('./core.js'), s = C.state, d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
  s.settings.profile = { ...(s.settings.profile || {}), navn: 'René' }; s.settings.kcHome = false; s.settings.wlStarted = true; s.settings.newsSeen = 9999; s.settings.forbind = { ...(s.settings.forbind || {}), dismissed: true, seen: true };
  s.tasks = [{ id: 't1', title: 'Ring til Nordic Kontor', due: d(-1) }, { id: 't2', title: 'Send tilbud', due: d(0) }, { id: 't3', title: 'Bestil sæbe', due: d(3) }];
  s.bills = [{ id: 'r1', kreditor: 'Norlys', beloeb: 1240, forfald: d(0), status: 'ubetalt' }]; s.business = { customers: [{ id: 'k', navn: 'Holm', email: 'info@holm.dk' }] };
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
    await page.wait_for_function("document.querySelector('#dayCard')?.innerText.includes('Marketing')")     # serverens svar er med
    kort = await page.inner_text("#dayCard"); assert "Se hele dagen" in kort and await page.locator("#dayCard .dy-row").count() == 3, kort
    assert not await page.locator(".dash-pills .pill").count(), "pillerne gentager Din dag"
    await page.wait_for_timeout(1500)   # kuglens startanimation stikker kort ud
    bred = await page.evaluate("document.documentElement.scrollWidth > innerWidth && [...document.querySelectorAll('#view *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.rs-list')).slice(0, 6).map((e) => `${e.id || e.className || e.tagName} ${Math.round(e.getBoundingClientRect().right)}`).concat(document.documentElement.scrollWidth, innerWidth)"); assert not bred, bred
    if OUT: await page.wait_for_timeout(700); await page.screenshot(path=str(OUT / f"dag-forside-{name}.png"))
    await page.click("#dayCard [data-do=all]"); await page.wait_for_selector(".dy-page")
    t = await page.inner_text(".dy-page")
    for x in ("Ring til Nordic Kontor", "Norlys: 1.240 kr.", "Holm har skrevet", "Møde med revisor", "Bestil sæbe", "Længere fremme", "kalender, mail, agenter"): assert x in t, (x, t)
    if OUT: await page.wait_for_timeout(500); await page.screenshot(path=str(OUT / f"dag-side-{name}.png"), full_page=True)
    row = page.locator('[data-dk="opgave:t1"]')
    await row.locator("summary").click(); assert "Kommer fra: Din opgaveliste" in await row.inner_text()
    if OUT: await page.screenshot(path=str(OUT / f"dag-aaben-{name}.png"))
    await row.locator("[data-do=done]").click(); await page.wait_for_function("document.querySelector('.dy-done')?.innerText.includes('Ring til Nordic Kontor')")
    assert await page.evaluate("import('./core.js').then(m => m.state.tasks.find(t => t.id === 't1').done)")
    await page.click("#wlSnack button"); await page.wait_for_selector('[data-dk="opgave:t1"]')
    assert not await page.evaluate("import('./core.js').then(m => m.state.tasks.find(t => t.id === 't1').done)"), "Fortryd skal åbne opgaven igen"
    await page.click('[data-dk="opgave:t2"] summary'); await page.click('[data-dk="opgave:t2"] [data-do=move]')
    await page.wait_for_function("[...document.querySelectorAll('.dy-sec')][1].innerText.includes('Send tilbud')")
    await page.click('[data-dk="regning:r1"] summary'); await page.click('[data-dk="regning:r1"] [data-do=hide]')
    await page.wait_for_function("document.querySelector('.dy-foot').innerText.includes('1 skjult til i morgen')"); assert not await page.locator('[data-dk="regning:r1"]').count()
    await page.click("[data-do=unhide]"); await page.wait_for_selector('[data-dk="regning:r1"]')
    await page.click('[data-dk="regning:r1"] summary'); await page.click('[data-dk="regning:r1"] [data-do=down]'); await page.wait_for_function("document.querySelector('.dy-foot').innerText.includes('Viser mindre af: Regninger')")
    await page.click("[data-do=reset]"); await page.click("[data-do=plan]")
    assert "Norlys" in (await page.evaluate("window.__spurgt"))[-1]
    await page.click('[data-dk="regning:r1"] [data-do=act]'); await page.wait_for_function("document.body.dataset.tab === 'bills'")
    assert not errors, errors
    await b.close(); print("OK", name)


async def main():
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}); await run(p, "computer", {"width": 1280, "height": 900})

asyncio.run(main())
