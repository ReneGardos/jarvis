"""Browsertest: Salg og marked i Værktøjer-menuen + de fem forsidekort (venter, leads, tilbud, papirkonto, kursalarmer).

Kør:  python lite/tests/salg_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
TOOLS = ["venter", "leads", "mineleads", "annoncer", "annonceom", "konvertering", "traderscan", "tidsmaskine", "papirkonto", "kursalarm"]
SEED = """
import('./core.js').then(({ state, save }) => {
  state.business = { customers: [{ id: 'k1', navn: 'Hansen' }], invoices: [],
    quotes: [{ id: 'a', nr: 101, kunde: 'k1', dato: '2026-11-01', status: 'accepteret', linjer: [{ tekst: 'x', antal: 1, pris: 8000 }] },
             { id: 'b', nr: 102, kunde: 'k1', dato: '2026-11-02', status: 'afvist', linjer: [{ tekst: 'x', antal: 1, pris: 5000 }] },
             { id: 'c', nr: 103, kunde: 'k1', dato: '2026-11-10', gyldig: '2027-01-31', status: 'sendt', linjer: [{ tekst: 'x', antal: 1, pris: 3000 }] }] };
  state.settings.leads = { profil: {}, list: [{ id: '1', navn: 'Viborg Tømrer ApS', status: 'udkast', score: 9, udkast: { subject: 'Ny hjemmeside', text: 'Hej' } },
                                               { id: '2', navn: 'Hansen Byg', status: 'sendt', sendt: '2026-11-20', score: 7 }] };
  state.settings.trader = { watch: ['novo', 'AAPL'], last: { novo: 660 }, lastAt: '2026-12-07T10:00:00Z',
    alerts: [{ key: 'novo', navn: 'Novo Nordisk', retning: 'over', graense: 650, ramt: new Date().toISOString().slice(0, 10), kurs: 660 }],
    paper: { start: 100000, kontant: 94000, pos: { novo: { navn: 'Novo Nordisk', antal: 10, snit: 600 } }, handler: [] } };
  save('settings'); save('business');
});
"""


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate(SEED)

    # 1) Værktøjer-menuen har kategorien og alle ti knapper – og de er synlige for ejeren
    await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
    await page.wait_for_selector("#sheet:not(.hidden)", timeout=20000)
    for t in TOOLS:
        b = page.locator(f'#sheet button[data-tool="{t}"]')
        assert await b.count() == 1, t
        if not await b.evaluate("(e) => !!e.closest('.sheet-samlet')"): assert await b.is_visible(), f"{t} er skjult"; continue
        # Investering bor i universet "Jura, tjek og penge", men skal stadig kunne findes ved søgning
        await page.evaluate("document.querySelector('#sheet').classList.add('searching')"); assert await b.is_visible(), f"{t} kan ikke findes"; await page.evaluate("document.querySelector('#sheet').classList.remove('searching')")
    assert await page.locator("#sheet .sheet-cat", has_text="Salg og marked").is_visible()
    if SHOTS:
        await page.locator('#sheet button[data-tool="venter"]').scroll_into_view_if_needed()
        await page.screenshot(path=str(SHOTS / f"salg-menu-{name}.png"))

    # 2) Et værktøj, der venter på tekst, lægger sætningen i chatfeltet uden at sende
    await page.locator('#sheet button[data-tool="leads"]').click()
    await page.wait_for_function("(document.querySelector('#input')?.value || '').startsWith('Find kunder:')", timeout=20000)

    # 3) De fem kort kan lægges på forsiden og viser enhedens egne tal
    await page.evaluate("""import('./widget-ui.js').then((m) => { for (const [t, n] of [['venter','Venter på dig'],['leadpipe','Leads'],['tilbudkonv','Tilbud → ordre'],['papirkonto','Papirkonto'],['kursalarmer','Kursalarmer']]) m.addWidget(m.libWidget(t, n, {})); })""")
    await page.evaluate("import('./app.js').then((m) => m.go('home'))")
    for text in ["Udkast til Viborg Tømrer ApS er klar", "Følg op: Hansen Byg", "af de afgjorte tilbud blev til ordrer", "Novo Nordisk · 10 stk.", "Novo Nordisk over 650,00"]:
        await page.get_by_text(text, exact=False).first.wait_for(state="attached", timeout=30000)
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=10000)
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert w <= 1, f"vandret scroll {w}px ({name})"
    if SHOTS:
        await page.get_by_text("af de afgjorte tilbud blev til ordrer").first.scroll_into_view_if_needed()
        await page.screenshot(path=str(SHOTS / f"salg-kort-{name}.png"))
        await page.screenshot(path=str(SHOTS / f"salg-kort-{name}-hel.png"), full_page=True)

    # 4) Knappen på et kort sender spørgsmålet til chatten
    await page.locator('[data-wask="Hvad venter på mig"]').first.click()
    await page.wait_for_function("location.hash.includes('chat') || document.querySelector('#input')", timeout=20000)
    assert not errors, errors
    await browser.close()
    print("ok", name)


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 800})

asyncio.run(main())
