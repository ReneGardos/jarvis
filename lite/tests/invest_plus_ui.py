"""Browsertest: de ekstra kort på Investering (telefon + computer) mod en efterlignet server.
Sammenlign papirer, import af beholdning (fil fra Nordnet + fri tekst), fordeling og kommende regnskaber – uden vandret scroll.

Kør:  python lite/tests/invest_plus_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, datetime, json, mimetypes, pathlib, sys, urllib.parse
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
T0 = 1766410000
Q = {"novo": ("Novo", 412.5, -2.1, "DKK"), "vestas": ("Vestas", 151.2, 1.4, "DKK"), "mærsk": ("Mærsk", 11250, 0.3, "DKK"), "aapl": ("Apple Inc.", 251.3, 0.8, "USD"),
     "nvda": ("NVIDIA Corporation", 188.4, 4.6, "USD"), "btc": ("BTC", 97850, -3.2, "USD"), "dkk=x": ("USD/DKK", 7.0, 0.1, "DKK"), "eurdkk=x": ("EUR/DKK", 7.46, 0.0, "DKK")}
SLOPE = {"nvda": 0.9, "novo": -0.4, "vestas": 0.2, "aapl": 0.1, "btc": -0.2, "mærsk": 0.05}
NORDNET = "Navn;Valuta;Antal;GAK;ISIN\nNovo Nordisk B;DKK;25;650,40;DK0062498333\nNVIDIA;USD;10;100,00;US67066G1040\nI alt;;;;\n"


def quote(sym):
    k = sym.lower()
    if k not in Q:
        return {"symbol": sym, "key": k, "type": "aktie", "navn": sym, "fejl": "ingen kurs"}
    n, kurs, ch, val = Q[k]
    return {"symbol": sym, "key": k, "type": "aktie", "navn": n, "kurs": kurs, "aendring_pct": ch, "valuta": val, "tid": T0, "spark": [kurs] * 5}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport, finnhub=True):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors, charts, funds = [], [], []
    page.on("pageerror", lambda e: None if "sandboxed" in str(e) else errors.append(str(e)))
    soon = (datetime.date.today() + datetime.timedelta(days=3)).isoformat()

    async def api(route):
        req = route.request
        u = urllib.parse.urlparse(req.url); q = urllib.parse.parse_qs(u.query)
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        out, code = {}, 200
        if u.path == "/api/markets/overview":
            out = {"kurser": [{"symbol": "^GSPC", "key": "^gspc", "navn": "S&P 500", "kurs": 6890.2, "aendring_pct": 0.4, "valuta": "", "tid": T0, "spark": [1, 2, 3]}], "tid": T0}
        elif u.path == "/api/markets/quotes":
            out = {"kurser": [quote(s) for s in q["symbols"][0].split(",")], "tid": T0}
        elif u.path == "/api/markets/news":
            out = {"nyheder": []}
        elif u.path == "/api/markets/brief":
            out = {"overblik": "Roligt marked.", "hold_oeje": [], "metode": "tal", "tid": T0}
        elif u.path == "/api/markets/chart":
            s = q["symbol"][0].lower(); charts.append((s, q["range"][0]))
            out = {"punkter": [] if s == "mærsk" else [[T0 - (40 - i) * 86400, 100 + i * SLOPE.get(s, 0)] for i in range(40)], "valuta": "USD"}
        elif u.path == "/api/markets/fundamentals":
            s = q["symbol"][0].lower(); funds.append(s)
            out = {"ok": False, "grund": "ingen nøgle"} if not finnhub else {"ok": True, "tal": {}, "naeste_regnskab": {"nvda": soon, "aapl": "2099-01-01"}.get(s, "")} if s in ("nvda", "aapl") else {"ok": False, "grund": "kun amerikanske aktier"}
        elif u.path == "/api/markets/analyze":
            out = {"symbol": {"type": "aktie", "navn": "NVDA"}, "teknisk": {}, "nyheder": {}}
        else:
            code = 404
        await route.fulfill(status=code, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html#invest")
    await page.wait_for_selector('#ivRoot [data-tab="mine"]', timeout=90000)
    await page.click('#ivRoot [data-tab="mine"]')                       # Investering har faner; de ekstra kort ligger under "Mine papirer"
    await page.wait_for_selector("#ivPlus .ivp-card", timeout=90000)
    await page.wait_for_function("!document.querySelector('.vt-enter')", timeout=15000)
    wide = lambda: page.evaluate("document.documentElement.scrollWidth")  # noqa: E731

    if not finnhub:                                   # uden nøgle: ét kald, ærlig besked, ingen liste
        await page.wait_for_function("document.querySelector('#ivPlus').innerText.includes('Finnhub-nøgle')")
        assert len(funds) == 1, funds
        await browser.close(); print(f"OK {name} (uden Finnhub)"); return

    # Kommende regnskaber: kun dem inden for fire måneder, nærmeste først, og et klik åbner papiret
    await page.wait_for_function("document.querySelector('#ivPlus').innerText.includes('om 3 dage')")
    txt = await page.inner_text("#ivPlus")
    assert "kommende regnskaber" in txt.lower() and "NVIDIA Corporation" in txt and "2099" not in txt, txt
    assert len(funds) == 6 and len(set(funds)) == 6, funds

    # Sammenlign: tre første valgt, hentes først ved tryk; skift periode; højst fire; papir uden kurser siges ærligt
    assert not charts
    await page.click('[data-px="cmpopen"]')
    await page.wait_for_selector("svg.ivp-cmp path.c1", state="attached")
    assert sorted(s for s, r in charts) == ["mærsk", "novo", "vestas"] and all(r == "6mo" for s, r in charts), charts
    assert "Ingen kurser for Mærsk" in await page.inner_text("#ivPlus")
    await page.click('[data-px="cmp:mærsk"]'); await page.click('[data-px="cmp:NVDA"]')
    await page.wait_for_function("document.querySelector('.ivp-legend').innerText.includes('NVIDIA')")
    leg = await page.inner_text(".ivp-legend")
    assert leg.index("NVIDIA") < leg.index("Vestas") < leg.index("Novo") and "+35,10 %" in leg and "-15,60 %" in leg, leg
    await page.click('[data-px="rng:1y"]')
    await page.wait_for_function("document.querySelector('[data-px=\"rng:1y\"]').getAttribute('aria-selected') === 'true'")
    await page.wait_for_function("document.querySelectorAll('svg.ivp-cmp path').length === 3")
    n = len(charts); await page.click('[data-px="rng:6mo"]'); await page.wait_for_timeout(300)
    assert len(charts) == n, "allerede hentede perioder hentes ikke igen"
    await page.click('[data-px="cmp:AAPL"]'); await page.click('[data-px="cmp:btc"]')
    assert await page.locator(".ivp-chip.on").count() == 4

    # Import: Nordnet-fil → forhåndsvisning med et usikkert symbol, som rettes → lagt ind
    await page.click('[data-px="impopen"]')
    await page.set_input_files('.ivp-imp input[type=file]', files=[{"name": "beholdning.csv", "mimeType": "text/csv", "buffer": ("\ufeff" + NORDNET).encode("utf-16")}])
    await page.wait_for_selector(".ivp-prev li")
    assert await page.locator(".ivp-prev li").count() == 2 and await page.locator(".ivp-prev input.tjek").count() == 1
    assert await page.input_value('[name="sym0"]') == "novo" and "1 linjer sprunget over" in await page.inner_text(".ivp-imp")
    await page.fill('[name="sym1"]', "NVDA")
    await page.wait_for_timeout(200)
    await page.click('.ivp-imp button.btn.sm >> nth=0')
    await page.wait_for_function("document.querySelector('.iv-hero')?.textContent.includes('23.501')")      # 25 × 412,5 + 10 × 188,4 × 7
    # Fri tekst: samme papir lægges sammen (vægtet købskurs)
    await page.click('[data-px="impopen"]'); await page.fill(".ivp-imp textarea", "10 NVDA 200\nvrøvl her"); await page.click('.ivp-imp button.btn.sm >> nth=0')
    await page.wait_for_selector(".ivp-prev li"); await page.click('.ivp-imp button.btn.sm >> nth=0')
    await page.wait_for_function("document.querySelector('.iv-hero')?.textContent.includes('36.689')")
    st = await page.evaluate("import('./core.js').then((m) => m.state.settings.invest.holdings.map((h) => [h.sym, h.antal, h.kurs]))")
    assert st == [["novo", 25, 650.4], ["NVDA", 20, 150]], st

    # Fordeling: søjler pr. papir, valuta og dollar-note
    await page.wait_for_selector(".ivp-bars li")
    f = await page.inner_text(".ivp-bars"); al = await page.inner_text("#ivPlus")
    assert "NVIDIA Corporation" in f and "72 %" in f and "28 %" in f, f
    assert "USD 72 %" in al and "ligger i dollar" in al, al
    assert await wide() <= viewport["width"] + 1, f"siden er {await wide()} px"
    over = await page.evaluate("[...document.querySelectorAll('#ivPlus *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length")
    assert over == 0, f"{over} elementer stikker ud"
    if SHOTS:
        await page.locator("#ivPlus").screenshot(path=str(SHOTS / f"invest-plus-{name}.png"))
    # Regnskabsrækken åbner papirsiden; kortene vender tilbage med samme valg bagefter
    await page.click('#ivPlus [data-open="NVDA"]'); await page.wait_for_selector(".iv-detail")
    assert await page.locator("#ivPlus").count() == 0
    await page.click('[data-act="back"]'); await page.wait_for_selector("svg.ivp-cmp")
    assert await page.locator(".ivp-chip.on").count() == 4
    assert not errors, errors
    await browser.close()
    print(f"OK {name}")


async def main():
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 800})
        await run(p, "telefon", {"width": 390, "height": 844}, finnhub=False)

asyncio.run(main())
