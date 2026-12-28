"""Tegning: afstand og låse – på telefon og computer.

- Mål → Afstand og lås: tryk på en væg og en nabo, skriv et mål, og væggen flytter sig præcist.
- Hold målet: flyttes den ene væg, følger den anden med; kan det ikke lade sig gøre, sker der ikke noget, og Jarvis siger hvorfor.
- Afstandene i panelet for det valgte kan skrives og låses.
- "Gå planen igennem" viser rettelserne med før og efter og retter kun det, der er flueben ved.
- Med ord: "hold mindst 80 cm mellem …".

Kør:  python lite/tests/afstand_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, pathlib, sys
from playwright.async_api import async_playwright
import naeste_ui as N

SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
MODEL = N.MODEL
LAV = """async () => { const c = await import('./core.js'), A = await import('./arkitekt-ord.js'), O = await import('./cad-ops.js'); let m = A.husFraTekst('Tegn et hus på 140 m² med tre værelser og et bad').m;
  m = O.applyOps(m, O.namedRooms(m).map((r) => ({ op: 'indret', rum: r.navn }))).m; m.site = { ...(m.site || {}), grundPts: [[-6000, -9000], [19000, -8200], [21000, 23000], [-5200, 24000]] }; c.state.settings.cadModel = m; const a = await import('./app.js'); a.go('chat'); await new Promise((r) => setTimeout(r, 300)); a.go('tegning'); }"""
PANEL = """() => { const p = document.querySelector('.pe-props'), r = p.getBoundingClientRect(), bad = []; if (!p.firstElementChild) return ['intet panel']; if (r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push('uden for skærmen');
  for (const b of p.querySelectorAll('button, input')) { const q = b.getBoundingClientRect(); if (!q.width) continue; if (q.height < 39.5) bad.push('lille: ' + (b.textContent || b.getAttribute('aria-label') || b.dataset.af)); if (b.scrollWidth > b.clientWidth + 2 && b.tagName === 'BUTTON') bad.push('klippet: ' + b.textContent); if (q.right > r.right + 1 && !b.classList.contains('pe-x')) bad.push('stikker ud: ' + b.textContent); } return bad; }"""


async def run(browser, name, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); fejl = []; ev = page.evaluate
    page.on("pageerror", lambda e: fejl.append(str(e)[:300]))
    page.on("console", lambda m: fejl.append(m.text[:200]) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text or "afstand" in m.text else None)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(N.BASE) else r.fallback())
    await page.route(N.BASE + "**", N.serve)
    await page.goto(N.BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await ev(LAV); await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(1200)
    shot = lambda n: page.screenshot(path=str(SHOTS / f"afstand-{name}-{n}.png")) if SHOTS else asyncio.sleep(0)
    S = lambda p: ev(f"({N.TIL_SKAERM})({list(p)})")
    async def tryk(p):
        x, y = await S(p); await (page.touchscreen.tap(x, y) if touch else page.mouse.click(x, y)); await page.wait_for_timeout(350)
    async def klik(sel):
        l = page.locator(sel).first; await (l.tap() if touch else l.click()); await page.wait_for_timeout(350)
    toast = lambda: ev("document.querySelector('#toast')?.textContent || ''")
    vaeg = lambda i: ev(MODEL + f".then(m => m.walls[{i}])")
    vaelg = lambda t: ev(f"document.querySelector('.pe-tb[data-tool={t}]').click()")

    # 0. Et færdigt, møbleret hus: Jarvis ser selv, at to vægge er skæve, og at døre slår ind i møbler
    await page.wait_for_timeout(900); f = await ev("[...document.querySelectorAll('.pe-naeste [data-ns] b, .pe-naeste [data-nsgen] b')].map(e => e.textContent)")
    assert any("Gå planen igennem" in t for t in f), (name, "Jarvis ser ikke de skæve mål", f); await shot("0-forslag")

    # 1. Mål fra væggen mellem Værelse 1 og 2 (x = 5740) til væggen mellem Værelse 2 og Soveværelse (x = 9182), og skriv et nyt mål
    m0 = await ev(MODEL); i9, i11 = [next(i for i, q in enumerate(m0["walls"]) if q["type"] == "int" and q["x1"] == q["x2"] == x) for x in (5740, 9182)]
    await vaelg("afst"); await page.wait_for_timeout(700); await tryk((5740, 9000)); assert not (o := await ev(PANEL)), (name, "panelet efter første tryk", o); await shot("1-foerste")
    await tryk((9182, 7300)); assert not (o := await ev(PANEL)), (name, "panelet med mål", o); await shot("2-maal")
    felt = page.locator(".pe-props input[data-af=mm]"); assert abs(float((await felt.input_value()).replace(",", ".")) - 334.6) < 0.2, (name, "forkert afstand", await felt.input_value())
    await felt.fill("320"); await felt.press("Enter"); await page.wait_for_timeout(500)
    a, b = await vaeg(i9), await vaeg(i11); t = (a["thickness"] + b["thickness"]) / 2; assert abs(b["x1"] - a["x1"] - t - 3200) < 1, (name, "afstanden blev ikke 3,20 m", a["x1"], b["x1"], await toast())

    # 2. Lås målet, og flyt den ene væg i panelet: den anden følger med
    await klik(".pe-props [data-af=laas]"); assert len(await ev(MODEL + ".then(m => m.bindinger || [])")) == 1, (name, "målet blev ikke låst", await toast()); await shot("3-laast")
    await vaelg("select"); await page.wait_for_timeout(700); x0 = (await vaeg(i9))["x1"]; await ev("""async (i) => { const c = await import('./core.js'); window.__m = c.state.settings.cadModel; }""", i9)
    assert "pe-bind" in await ev("document.querySelector('.pe-svg').innerHTML"), (name, "låsen ses ikke på planen")
    await tryk((x0, 9100))
    if touch: assert not await page.locator(".pe-props .af-afsnit").is_visible(), (name, "den smalle bjælke skal ikke vise afstandene før Mere"); await klik(".pe-props .pe-mere")
    assert await page.locator(".pe-props [data-afn]").count() >= 2, (name, "afstandene mangler i panelet"); assert not (o := [q for q in await ev(PANEL) if "lille" not in q]), (name, "panelet for væggen", o); await page.locator(".pe-props .af-afsnit").scroll_into_view_if_needed(); await shot("4-panel")
    n = await ev("[...document.querySelectorAll('.pe-props [data-afn]')].findIndex(e => /Bad|Ydervæg|Værelse 1|Værelse/.test(e.getAttribute('aria-label')) && !/Soveværelse/.test(e.getAttribute('aria-label')))"); g = page.locator(f".pe-props [data-afn='{n}']"); foer = float((await g.input_value()).replace(",", "."))
    await g.fill(str(round(foer - 20))); await g.press("Enter"); await page.wait_for_timeout(600); a, b = await vaeg(i9), await vaeg(i11)
    assert abs(a["x1"] - x0) > 150, (name, "væggen flyttede sig ikke", a["x1"], x0, await toast()); assert abs(b["x1"] - a["x1"] - t - 3200) < 2, (name, "den låste væg fulgte ikke med", a["x1"], b["x1"], await toast()); await shot("5-fulgte")

    # 3. Gå planen igennem: før og efter, fravælg én, og ret resten
    await vaelg("afst"); await klik(".pe-props [data-af=gennem]"); await page.wait_for_selector("#afGen", timeout=15000); antal = await page.locator("#afGen [data-g]").count(); assert antal >= 3, (name, "for få fund", antal)
    assert await ev("(() => { const r = document.querySelector('#afGen .cad-ovbox').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })()"), (name, "dialogen går ud over skærmen"); await shot("6-gennem")
    valgt = await page.locator("#afGen [data-g]").first.get_attribute("data-g"); await klik("#afGen [data-g]"); assert not await page.locator("#afGen [data-g]").first.is_checked(), (name, "fluebenet blev ikke fjernet"); await klik("#afGen [data-ja]"); await page.wait_for_timeout(500)
    rest = await ev(MODEL + ".then(async m => (await import('./plantaenk.js')).taenk(m).map(f => f.id))"); assert valgt in rest and len(rest) < antal, (name, "rettelserne passer ikke", valgt, rest)
    assert len(await ev(MODEL + ".then(m => m.bindinger || [])")) == 1, (name, "låsen forsvandt")
    await klik("[data-act=undo]"); assert len(await ev(MODEL + ".then(async m => (await import('./plantaenk.js')).taenk(m).map(f => f.id))")) >= antal, (name, "ét Fortryd skal tage det hele tilbage")

    # 4. Med ord
    svar = await ev("""async () => { const c = await import('./core.js'), Q = await import('./afstand-ord.js'); return Q.udfoerAfstand('hold mindst 80 cm mellem spisebordet og væggen mod syd', c.state.settings.cadModel)?.tekst; }"""); assert svar and "80 cm" in svar, (name, svar)
    await ev("(t) => { const p = document.querySelector('#cadPrompt'); p.value = t; document.querySelector('#cadAsk').requestSubmit(); }", "hvor langt er der fra sofaen til væggen mod syd?"); await page.wait_for_timeout(900)
    assert "Der er" in await page.inner_text("#cadMsg"), (name, "intet svar på afstanden", await page.inner_text("#cadMsg")); await shot("7-spurgt")
    assert not fejl, (name, fejl); assert await ev("document.documentElement.scrollWidth <= innerWidth + 1"), (name, "siden er for bred"); print("ok", name, len(await ev("document.querySelector('.pe-svg').innerHTML")))
    await ctx.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for s in (("telefon", 390, 844, True), ("computer", 1366, 900, False)): await run(b, *s)
        await b.close()

if __name__ == "__main__": asyncio.run(main())
