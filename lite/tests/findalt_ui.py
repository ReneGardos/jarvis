"""Browsertest: alt kan findes. Hvert punkt i Værktøjer-menuen er synligt for ejeren og fører et sted hen (en side uden fejl,
eller et spørgsmål i chatten) og viser synligt indhold – også efter et besøg på Bolig (hvis fane-valg engang skjulte alle andre sider), Indstillinger har genveje og kontakter, og Forbindelser peger videre til bank, nøgler og Mac.

Kør:  python lite/tests/findalt_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, re, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
HTML = (ROOT / "index.html").read_text()
TOOLS = [t for t in re.findall(r'data-tool="([a-z0-9]+)"', HTML) if t != "agents"]   # "agents" er samme side som "company" (DUBLET i samling.js)
APP = (ROOT / "app.js").read_text()
VIEWS = set(re.findall(r'"([a-z0-9]+)"', re.search(r"const VIEW_TOOLS = \[(.*?)\];", APP, re.S).group(1)))
ASK = dict(re.findall(r'([a-z0-9]+): *"([^"]*)"', re.search(r"export const ASK_TOOLS = \{(.*?)\};", APP, re.S).group(1)))
CATS = ["Dig", "Virksomhed", "Byggeri og bolig", "Skab", "Viden og hjælp", "Jarvis"]   # afsnittene i samling.js


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def open_menu(page):
    await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click()")
    await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
    await page.wait_for_selector("#sheet:not(.hidden)", timeout=20000)


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: None if "sandboxed" in str(e) else errors.append(str(e)))   # init-scriptet kører også i sandkasse-rammer (forventet)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)

    # 1) Menuen: alle kategorier i den nye rækkefølge, og hvert punkt er synligt for ejeren
    await open_menu(page)
    cats = await page.eval_on_selector_all("#sheet .sheet-cat:not(.hidden)", "els => els.map(e => e.textContent.trim())")
    assert [c for c in cats if c in CATS] == CATS, cats
    for t in TOOLS:
        b = page.locator(f'#sheet button[data-tool="{t}"]')   # Webstudiet har også genveje i sin egen menu
        assert await b.count() == 1 or (t == "code" and await b.count() > 1), f"{t}: {await b.count()} knapper"
        b = b.first
        assert not await b.evaluate("b => b.classList.contains('hidden') || b.hidden"), f"{t} er skjult for ejeren"
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"findalt-{name}-menu.png"), full_page=False)

    # Søgning folder alt ud og finder også på andre ord; et tryk uden for søgningen er uændret
    for q, t in [("canva", "grafik"), ("todo", "tasks"), ("beton", "beton"), ("gennemgå aftale", "aftaletjek")]:
        await page.fill("#sheetSearch", q)
        await page.wait_for_function(f"document.querySelector('#sheet button[data-tool={t}]').offsetParent", timeout=10000)
    await page.fill("#sheetSearch", "xyzxyz"); await page.wait_for_selector("#sheet .mm-tom:not([hidden])")
    await page.fill("#sheetSearch", ""); await page.wait_for_selector("#sheet .mm-nav")
    # Oversigten Salg: skriv på kortet, så står hele spørgsmålet i chatten
    await page.evaluate("document.querySelector('#sheet [data-fam=salg] .mm-top').click()")
    await page.wait_for_selector(".hubs form[data-ask=leads]")
    # Fanerne skifter side og markerer den, man står på
    await page.evaluate("import('./app.js').then((m) => m.go('tasks'))"); await page.wait_for_selector("#famBar [data-fane=tasks][aria-current=page]")
    await page.click("#famBar [data-fane=bills]"); await page.wait_for_function("document.body.dataset.tab === 'bills'")
    await page.evaluate("import('./app.js').then((m) => m.go('tegning'))"); await page.wait_for_function("!document.querySelector('#famBar')")

    # 2) Hver side åbner uden fejl og uden "ingen adgang"
    for t in [x for x in TOOLS if x in VIEWS and x not in ("chat", "voice", "home")]:
        errors.clear()
        await page.evaluate(f"import('./app.js').then((m) => m.go('home'))")
        await open_menu(page)
        await page.evaluate(f"document.querySelector('#sheet button[data-tool=\"{t}\"]').click()")
        await page.wait_for_function(f"document.body.dataset.tab === '{'lab' if t.startswith('lab') else t}' && document.querySelector('#view').children.length > 0", timeout=30000)
        await page.wait_for_timeout(250)
        toast = await page.evaluate("(() => { const t = document.querySelector('#toast'); return t && !t.classList.contains('hidden') ? t.textContent : '' })()")
        assert "adgang" not in toast, f"{t}: {toast}"
        assert not errors, f"{t}: {errors}"
        assert len((await page.inner_text("#view")).strip()) > 20, f"{t}: siden er tom (skjult indhold?)"

    await page.wait_for_timeout(2500)   # sider, der henter fra serveren, tegner færdig, før vi går videre

    # 3) Spørge-genvejene lægger teksten i chatten (dem med ': ' venter på resten; de andre sendes)
    # Byggesag er en side med dine sager, ikke længere kun et spørgsmål til chatten
    await open_menu(page)
    await page.evaluate("document.querySelector('#sheet button[data-tool=\"byggesag\"]').click()")
    await page.wait_for_selector(".bs", timeout=20000)
    for t in ["lovopslag", "dokument", "aktier", "skycomputer"]:
        await page.evaluate("import('./app.js').then((m) => m.go('home'))")
        await open_menu(page)
        await page.evaluate(f"document.querySelector('#sheet button[data-tool=\"{t}\"]').click()")
        await page.wait_for_function("document.querySelector('#input') && document.querySelector('#input').value.length > 5", timeout=20000)
        assert (await page.input_value("#input")) == ASK[t].strip() or (await page.input_value("#input")) == ASK[t], (t, await page.input_value("#input"))
        await page.evaluate("document.querySelector('#input').value = ''")

    # 4) Indstillinger (oversigt med emner): kontakterne til selv-søgning/analyse ligger under AI-hjerne, genveje under "Andre sider"
    await page.wait_for_timeout(1500)
    await page.evaluate("history.replaceState(null, '', '#more-ai'); import('./app.js').then((m) => m.go('more'))")
    await page.wait_for_selector(".set-sec[data-sec=ai]:not([hidden]) #setAutoWeb")
    assert await page.locator(".set-pages [data-go-page=account]").count() == 1
    assert await page.is_checked("#setAutoWeb") and await page.is_checked("#setAnalysis")
    await page.uncheck("#setAutoWeb")
    assert await page.evaluate("import('./core.js').then(({ state }) => state.settings.autoWeb)") is False
    await page.check("#setAutoWeb")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"findalt-{name}-indstillinger.png"))
    await page.evaluate("history.replaceState(null, '', location.pathname); import('./app.js').then((m) => m.go('forbindelser'))")
    await page.wait_for_selector("#view .conn-more")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"findalt-{name}-forbindelser.png"))
    await page.click("#famBar [data-fane=forbind]")                          # fanen "Trin for trin"
    await page.wait_for_function("document.body.dataset.tab === 'forbind'")

    # 5) +-menuen i chatten har de nye grupper
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))")
    await page.wait_for_selector("#composer")
    await page.click("#fnBtn")
    await page.wait_for_selector("#fnSheet .fn-list")
    secs = await page.eval_on_selector_all("#fnSheet section .sheet-cat", "els => els.map(e => e.textContent)")
    for need in ["Jura og tjek", "Job og ansøgninger", "Research", "Bolig og ejendomme"]:
        assert need in secs, f"mangler {need}: {secs}"
    await page.fill("#fnSheet .fn-search", "skycomputer")
    vis = await page.eval_on_selector_all("#fnSheet [data-fn]:not(.hidden) b", "els => els.map(e => e.textContent)")
    assert vis == ["Skycomputer"], vis
    assert not errors, errors
    await browser.close()
    print("OK", name, len(TOOLS), "menupunkter")


async def main():
    async with async_playwright() as p:
        await run(p, "mobil", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 900})

asyncio.run(main())
