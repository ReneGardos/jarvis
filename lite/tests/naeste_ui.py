"""Tegning: næste skridt, frihånd og flugt-linjer – på telefon og computer.

- Del et rum med en indervæg → Jarvis foreslår en dør; ét tryk sætter den.
- Tegn to vægge i træk → "Luk rummet" (Tab på computer) tegner de to sidste.
- Frihånd: en rystet streg bliver en lige væg; kruseduller hen over den sletter den igen.
- Forslagene ligger ikke oven på andre knapper, er store nok til en finger og kan slås fra under Lag.
- Skrå vægge: med "Kun vandret og lodret" slået fra beholder væggen sin vinkel og danner rum.
- Lagvisninger (Myndighed, Arbejde, Indretning, Rent) sætter lagene med ét tryk og huskes.

Kør:  python lite/tests/naeste_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
MODEL = "import('./core.js').then(m => m.state.settings.cadModel)"
TIL_SKAERM = "([x, y]) => { const s = document.querySelector('.pe-svg'), p = s.createSVGPoint(); p.x = x; p.y = -y; const q = p.matrixTransform(s.getScreenCTM()); return [q.x, q.y]; }"
# Forslagene må ikke dække andre øer, og skal ligge inde på skærmen
OVER = """() => { const n = document.querySelector('.pe-naeste'); if (!n || n.hidden || getComputedStyle(n).display === 'none') return ['skjult']; const r = n.getBoundingClientRect(), bad = [];
  if (r.left < -1 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight) bad.push('uden for skærmen');
  for (const s of ['.pe-toolbar', '.pe-float', '.pe-laybtn', '.pe-tip', '.cad-ask', '.cd-btn', '.pip-paa', '.lvl-sw', '.dock']) for (const e of document.querySelectorAll(s)) { const q = e.getBoundingClientRect(); if (!q.width || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') continue; if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) bad.push('oven på ' + s); }
  for (const b of n.querySelectorAll('button')) if (b.getBoundingClientRect().height < 39.5) bad.push('lille knap');
  return bad; }"""


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); fejl = []
    page.on("pageerror", lambda e: fejl.append(str(e)[:200]))
    page.on("console", lambda m: fejl.append(m.text[:200]) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("import('./app.js').then(async m => { m.go('chat'); await new Promise(r => setTimeout(r, 300)); m.go('tegning'); })")
    await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(1200)
    cdp = await ctx.new_cdp_session(page) if touch else None
    ev = page.evaluate
    vaegge = lambda: ev(MODEL + ".then(m => m.walls.length)")
    doere = lambda: ev(MODEL + ".then(m => m.walls.reduce((n, w) => n + (w.openings || []).filter(o => o.type === 'door').length, 0))")
    forslag = lambda: ev("(() => { const n = document.querySelector('.pe-naeste'); return n && !n.hidden && getComputedStyle(n).display !== 'none' ? [...n.querySelectorAll('[data-ns] b')].map(e => e.textContent) : []; })()")
    vaerktoej = lambda t: ev(f"document.querySelector('.pe-tb[data-tool={t}]').click()")
    S = lambda p: ev(f"({TIL_SKAERM})({list(p)})")
    shot = lambda n: page.screenshot(path=str(SHOTS / f"naeste-{name}-{n}.png")) if SHOTS else asyncio.sleep(0)

    async def tryk(p):
        x, y = await S(p)
        if touch: await page.touchscreen.tap(x, y)
        else: await page.mouse.move(x, y); await page.mouse.click(x, y)
        await page.wait_for_timeout(300)

    async def streg(pkt, ryst=3):  # en rystet håndtegnet streg gennem punkterne (modelmål)
        P = [await S(p) for p in pkt]; vej = []
        for i in range(1, len(P)):
            for k in range(1, 15): vej.append((P[i - 1][0] + (P[i][0] - P[i - 1][0]) * k / 14 + (ryst if k % 2 else -ryst), P[i - 1][1] + (P[i][1] - P[i - 1][1]) * k / 14 + (ryst if k % 3 else -ryst)))
        if touch:
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": P[0][0], "y": P[0][1]}]})
            for x, y in vej: await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y}]}); await page.wait_for_timeout(8)
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            await page.mouse.move(*P[0]); await page.mouse.down()
            for x, y in vej: await page.mouse.move(x, y)
            await page.mouse.up()
        await page.wait_for_timeout(500)

    # Testhuset: 10 × 8 m med et værelse i hjørnet (indervægge ved x = 4000 og y = 5000)
    m = await ev(MODEL); assert len(m["walls"]) == 6, (name, "uventet testhus", len(m["walls"]))
    await page.wait_for_timeout(500); f0 = await forslag()
    assert all(t.startswith("Indret ") for t in f0), (name, "et færdigt hus uden møbler skal kun have forslag om indretning", f0)
    assert "pe-ghost" not in await ev("document.querySelector('.pe-svg').innerHTML"), (name, "indretningsforslag må ikke tegne oven på planen, før man peger på dem")

    # 1. Del værelset med en indervæg → forslag om dør → ét tryk
    await vaerktoej("int"); await tryk((7500, 0)); await tryk((7500, 5000)); assert await vaegge() == 7, (name, "indervæg")
    await vaerktoej("select")
    try: await page.wait_for_selector(".pe-naeste [data-ns]", timeout=8000)   # forslagene regnes lidt efter, så tegningen ikke hakker
    except Exception: pass
    f = await forslag(); assert any("Dør mellem" in t for t in f), (name, "dørforslag mangler", f, await ev("(() => { const n = document.querySelector('.pe-naeste'); return [n.hidden, getComputedStyle(n).display, n.innerHTML.length, document.querySelector('.pe-props').innerHTML.slice(0, 200), !!document.querySelector('.pe-show[open]'), [...document.querySelectorAll('.pe-fly:not([hidden])')].length]; })()"))
    assert not (o := await ev(OVER)), (name, "forslagene ligger forkert", o); await shot("1-forslag")
    assert "pe-ghost" in await ev("document.querySelector('.pe-svg').innerHTML"), (name, "forslaget vises ikke på planen")
    d0 = await doere(); knap = page.locator(".pe-naeste [data-ns^='doer-']").first
    await (knap.tap() if touch else knap.click()); await page.wait_for_timeout(600)
    assert await doere() == d0 + 1, (name, "døren blev ikke sat"); assert not any("Dør mellem" in t for t in await forslag()), (name, "forslaget blev stående")

    # 2. Frihånd: en rystet streg bliver en lige indervæg, der rammer ydervæggen – kruseduller sletter den igen
    await vaerktoej("pen"); n0 = await vaegge(); await streg([(250, 6500), (3400, 6500)])
    assert await vaegge() == n0 + 1, (name, "frihånd gav ingen væg")
    ny = (await ev(MODEL))["walls"][-1]; assert ny["type"] == "int" and ny["y1"] == ny["y2"] and min(ny["x1"], ny["x2"]) == 0, (name, "væggen er ikke rettet op", ny)
    await shot("2-frihaand")
    await streg([(1500, 6100), (2100, 6900), (1500, 6850), (2100, 6150), (1500, 6200), (2100, 6800)], ryst=1)
    assert await vaegge() == n0, (name, "kruseduller slettede ikke væggen", await vaegge(), n0)

    # 3. To vægge i træk midt i stuen → "Luk rummet" tegner de to sidste (Tab på computer)
    await vaerktoej("int"); await tryk((1000, 1500)); await tryk((3000, 1500)); await tryk((3000, 3500)); n1 = await vaegge(); assert n1 == n0 + 2, (name, "to vægge", n1, n0)
    f = await forslag(); assert f == ["Luk rummet"], (name, "luk rummet", f)
    if touch: await page.locator(".pe-naeste [data-ns='luk']").tap()
    else: await page.keyboard.press("Tab")
    await page.wait_for_timeout(600); assert await vaegge() == n1 + 2, (name, "rummet blev ikke lukket", await vaegge(), n1); await shot("3-lukket")

    # 4. Kan slås fra under Lag, og valget huskes
    await ev("document.querySelector('[data-tg=naeste]').click()"); await page.wait_for_timeout(400)
    assert not await forslag() and await ev("import('./core.js').then(m => m.state.settings.cadNaeste)") is False, (name, "kunne ikke slås fra")
    # 5. Lagvisninger: ét tryk sætter lagene, det valgte huskes, og et lag ændret i hånden nulstiller valget
    await ev("document.querySelector('.pe-show').open = true"); await page.wait_for_selector("[data-lv='myndighed']")
    assert not (sm := await ev("[...document.querySelectorAll('.pe-lv button')].filter(b => b.getBoundingClientRect().height < 39.5).length")), (name, "små knapper i lagvisning", sm)
    await ev("document.querySelector('[data-lv=myndighed]').click()"); await page.wait_for_timeout(400)
    tilstand = "[document.querySelector('[data-lv][aria-pressed=true]')?.dataset.lv || null, document.querySelector('[data-tg=items]').classList.contains('on'), document.querySelector('[data-tg=dims]').classList.contains('on'), document.querySelector('.ws').dataset.vis]"
    assert await ev(tilstand) == ["myndighed", False, True, "maal"], (name, "myndighedsvisning", await ev(tilstand)); await shot("5-myndighed")
    await ev("import('./app.js').then(m => m.go('chat'))"); await page.wait_for_timeout(300); await ev("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar"); await page.wait_for_timeout(600)
    assert (await ev(tilstand))[:3] == ["myndighed", False, True], (name, "lagvisningen blev glemt", await ev(tilstand))
    await ev("document.querySelector('[data-tg=grid]').click()"); await page.wait_for_timeout(200)
    assert (await ev(tilstand))[0] is None, (name, "et lag ændret i hånden skal slippe den faste visning")
    await ev("document.querySelector('[data-lv=alt]').click()"); await page.wait_for_timeout(300); assert (await ev(tilstand))[:3] == ["alt", True, True], (name, "alt", await ev(tilstand))
    # 6. Skrå vægge: slå "Kun vandret og lodret" fra, og en væg på tværs af stuens hjørne beholder sin vinkel og danner et nyt rum
    rum = lambda: ev("Promise.all([import('./core.js'), import('./cad-plan.js')]).then(([c, p]) => p.detectRooms(c.state.settings.cadModel).length)")
    await ev("document.querySelector('.pe-show').open = false"); r0 = await rum(); n2 = await vaegge()
    await ev("document.querySelector('[data-tg=ortho]').click()"); await vaerktoej("int"); await tryk((0, 5600)); await tryk((2400, 8000)); await vaerktoej("select"); await page.wait_for_timeout(300)
    w = (await ev(MODEL))["walls"][-1]; assert await vaegge() == n2 + 1 and abs(w["x2"] - w["x1"]) > 500 and abs(w["y2"] - w["y1"]) > 500, (name, "væggen blev ikke skrå", w)
    assert await rum() == r0 + 1, (name, "den skrå væg gav ikke et nyt rum", await rum(), r0); await shot("6-skraa")
    await ev("document.querySelector('[data-tg=ortho]').click()"); await vaerktoej("int"); await tryk((5000, 6000)); await tryk((6500, 7000)); await vaerktoej("select")
    w = (await ev(MODEL))["walls"][-1]; assert w["x1"] == w["x2"] or w["y1"] == w["y2"], (name, "med 'Kun vandret og lodret' slået til skal væggen være lige", w)
    assert await ev("document.documentElement.scrollWidth - innerWidth") <= 0, (name, "vandret scroll")
    assert not fejl, (name, fejl[:4]); await ctx.close(); print("OK", name)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for n, w, h, t in (("telefon", 390, 844, True), ("computer", 1366, 900, False)): await run(b, n, w, h, t)
        await b.close()
if __name__ == "__main__": asyncio.run(main())
