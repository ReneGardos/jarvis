"""Browsertest: siden Investering (telefon + computer) mod en efterlignet server.
Markedet nu, AI-overblik, liste (tilføj/fjern), beholdning med værdi i kroner, største bevægelser, nyheder,
en side pr. papir med graf, perioder, nøgletal og kursalarm – uden vandret scroll.

Kør:  python lite/tests/invest_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys, urllib.parse
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
T0 = 1766410000
SP = [100, 101, 99, 102, 104, 103, 106]


def quote(sym):
    table = {"novo": ("Novo", "novo-b.co", 412.5, -2.1, "DKK"), "vestas": ("Vestas", "vws.co", 151.2, 1.4, "DKK"), "mærsk": ("Mærsk", "maersk-b.co", 11250, 0.3, "DKK"),
             "aapl": ("Apple Inc.", "aapl", 251.3, 0.8, "USD"), "nvda": ("NVIDIA Corporation", "nvda", 188.4, 4.6, "USD"), "btc": ("BTC", "bitcoin", 97850, -3.2, "USD"),
             "dkk=x": ("USD/DKK", "dkk=x", 7.0, 0.1, "DKK"), "eurdkk=x": ("EUR/DKK", "eurdkk=x", 7.46, 0.0, "DKK"), "tsla": ("Tesla, Inc.", "tsla", 420.0, -6.5, "USD")}
    k = sym.lower()
    if k not in table:
        return {"symbol": sym, "key": k, "type": "aktie", "navn": sym, "fejl": "ingen kurs"}
    n, key, kurs, ch, val = table[k]
    return {"symbol": sym, "key": key, "type": "krypto" if k == "btc" else "aktie", "navn": n, "kurs": kurs, "aendring_pct": ch, "forrige": round(kurs / (1 + ch / 100), 4), "valuta": val, "tid": T0,
            "spark": [kurs * x / 106 for x in (SP if ch >= 0 else SP[::-1])], "kilde": "Yahoo Finance (kan være 15 min forsinket)"}


OVER = [{"symbol": s, "key": s.lower(), "type": "aktie", "navn": n, "kurs": k, "aendring_pct": c, "valuta": "", "tid": T0, "spark": SP if c >= 0 else SP[::-1]} for n, s, k, c in [
    ("OMX C25", "^OMXC25", 1712.4, -0.6), ("S&P 500", "^GSPC", 6890.2, 0.4), ("Nasdaq", "^IXIC", 23110.5, 0.9), ("Europa (STOXX 50)", "^STOXX50E", 5720.1, -0.2), ("Tyskland (DAX)", "^GDAXI", 24010.0, 0.1),
    ("VIX (uro)", "^VIX", 15.2, -3.0), ("USA 10-årig rente", "^TNX", 4.12, 0.5), ("Dollar i kroner", "DKK=X", 7.0, 0.1), ("Guld", "GC=F", 4310.0, 0.7), ("Olie (Brent)", "BZ=F", 62.4, -1.1), ("Bitcoin", "btc", 97850, -3.2), ("Ethereum", "eth", 3320, -2.4)]]
ANALYZE = {"symbol": {"type": "aktie", "yahoo": "NVDA", "navn": "NVDA"}, "kilde": "Stooq",
           "teknisk": {"kurs": 188.4, "dato": "2026-12-22", "afkast": {"1u": 3.1, "1m": 8.2, "3m": 14.0, "1aar": 41.5}, "sma50": 176.2, "sma200": 150.9, "rsi14": 66.4, "rsi_tekst": "neutral",
                       "volatilitet_pct": 38.0, "max_fald_1aar_pct": -27.0, "trend": "optrend", "top_1aar": 195.0, "bund_1aar": 96.0},
           "backtest": {"ok": True, "traeffer_pct": 54.0, "naivt_pct": 58.0, "paalidelig": False, "sandsynlighed_op": 57},
           "nyheder": {"score": 0.3, "metode": "AI", "opsummering": "Nyhederne handler mest om stærk efterspørgsel efter AI-chips.", "items": [
               {"titel": "Nvidia beats expectations on data center demand", "url": "https://example.com/a", "kilde": "example.com", "dato": "20261222", "sentiment": 0.6}]},
           "vurdering": {"retning": "neutral (usikker)", "sandsynlighed_op": 57, "noter": ["Signalet har ingen dokumenteret fordel her (54 % træf mod 58 % ved bare at gætte) – brug det ikke som købssignal."], "forbehold": "Ikke investeringsrådgivning."},
           "historik": [], "seneste": {}}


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
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: None if "sandboxed" in str(e) else errors.append(str(e)))

    sent = {}

    async def api(route):
        req = route.request
        u = urllib.parse.urlparse(req.url); q = urllib.parse.parse_qs(u.query)
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        calls.append(u.path)
        out, code = {}, 200
        if u.path == "/api/markets/overview":
            out = {"kurser": OVER, "tid": T0, "realtid_usa": False}
        elif u.path == "/api/markets/quotes":
            out = {"kurser": [quote(s) for s in q["symbols"][0].split(",")], "tid": T0, "realtid_usa": False}
        elif u.path == "/api/markets/news":
            out = {"nyheder": [{"titel": "Novo stiger efter opjustering", "url": "https://example.dk/0", "kilde": "Børsen", "tid": T0, "sentiment": 1.0, "sprog": "da"},
                               {"titel": "Stocks rally as inflation cools", "url": "https://example.com/1", "kilde": "example.com", "tid": T0, "sentiment": 1.0},
                               {"titel": "Bitcoin drops after record run", "url": "https://example.com/2", "kilde": "example.org", "tid": T0 - 3600, "sentiment": -1.0}]}
        elif u.path == "/api/markets/brief":
            out = {"overblik": "De amerikanske indeks er svagt oppe, mens C25 og krypto falder.", "hold_oeje": ["NVIDIA stiger 4,6 % efter stærke tal."], "metode": "AI", "tid": T0, "forbehold": "x"}
        elif u.path == "/api/markets/thesis":
            out = {"metode": "AI", "kort": "Stærk trend det seneste år.", "for": [{"tekst": "Kursen ligger over 200-dages snit", "kilde": {"titel": "Nvidia hæver", "url": "https://example.com/n"}}], "imod": [{"tekst": "Store udsving"}],
                   "hold_oeje": ["Næste regnskab"], "forbehold": "Ikke en anbefaling om at købe eller sælge."}
        elif u.path == "/api/markets/digest":
            out = {"metode": "AI", "forbehold": "Læs artiklen.", "temaer": [{"tema": "Renter og inflation", "antal": 2, "resume": "Flere centralbanker ventes at sænke renten.", "overskrifter": [{"titel": "Fed signals cut", "url": "https://example.com/a", "kilde": "MarketWatch"}]}]}
        elif u.path == "/api/markets/risk":
            sent["risk"] = json.loads(req.post_data or "{}")
            out = {"udsving_pct": 24.3, "vaerste_dag_95_pct": 2.41, "stoerste_fald_pct": -18.2, "beta": 1.12, "dage": 250, "spredning_gevinst_pct": 22, "forbehold": "Regnet på det seneste års kurser.",
                   "bidrag": [{"symbol": p["sym"], "vaegt_pct": 50, "udsving_pct": 30, "andel_af_risiko_pct": 50} for p in sent["risk"]["positioner"][:2]], "foelges_ad": [], "modsat": [], "mangler": []}
        elif u.path == "/api/markets/ideas":
            mk = lambda sym, navn, score, typ, risiko, kurs, g, a: {"symbol": sym, "key": sym.lower(), "navn": navn, "klasse": "amerikansk aktie", "valuta": "USD", "score": score, "type": typ, "risiko": risiko, "kurs": kurs, "dele": {"Momentum 3 mdr.": 9.5, "Trend": 8.0, "Udsving": -3.2}, "score_uge_siden": score - 7, "score_aendring": 7,  # noqa: E731
                                                                   "afkast_3m": 14.2, "afkast_1aar": 41.5, "rsi": 66, "udsving_pct": 38, "fra_top_pct": -3, "grunde": g, "advarsler": a, "spark": SP}
            bud = [mk("NVDA", "NVDA", 84, "Momentum", "Middel", 188.4, ["Op 42 % på et år", "Over både 50- og 200-dages snit (optrend)"], ["RSI 80 – steget meget på kort tid"]),
                   mk("novo", "Novo", 71, "Momentum", "Lav", 412.5, ["Op 12 % på 3 måneder"], []), mk("btc", "BTC", 66, "Momentum", "Høj", 97850, ["Tæt på årets top"], ["Udsving 78 % om året – kursen kan flytte sig meget"]),
                   mk("MSFT", "MSFT", 60, "Neutral", "Lav", 480, ["Op 15 % på et år"], [])]
            svage = [mk("TSLA", "TSLA", 24, "Svag", "Høj", 420, [], ["Ned 18 % på 3 måneder", "Under både 50- og 200-dages snit (nedtrend)"])]
            out = {"bud": bud, "svage": svage, "klima": {"navn": "Medvind", "bredde_pct": 70, "optrend": 21, "nedtrend": 4, "steget_3m": 20, "antal": 30, "snit_score": 58, "tekst": "De fleste målte papirer ligger i optrend."},
                   "alle": [{**x, "afkast_1d": [2.6, -0.8, 3.1, 0.1, -3.4, -1.2, 0.9, -0.2][k % 8], "klasse": "krypto" if x["symbol"] == "btc" else x["klasse"], "dele": {"Momentum 3 mdr.": 9.5, "Trend": 8.0, "Udsving": -3.2}} for k, x in enumerate((bud + svage) * 2)][:8],
                   "efterproevning": {"perioder": 3, "slog_snittet": 2, "top_snit_pct": 2.1, "alle_snit_pct": 1.2, "forskel_pct": 0.9, "top_antal": 5,
                                      "raekke": [{"maaneder_siden": 3, "top_pct": 4, "alle_pct": 2}, {"maaneder_siden": 2, "top_pct": -1, "alle_pct": 0.5}, {"maaneder_siden": 1, "top_pct": 3.3, "alle_pct": 1.1}]},
                   "tilbageblik": {"dage": 63, "top_antal": 5, "top_snit_pct": 6.1, "alle_snit_pct": 2.0, "bund_snit_pct": -4.0, "antal": 28, "top": []}, "univers": 28, "sprunget_over": 2, "tid": T0,
                   "metode": "Score 0–100 ud fra momentum, trend, afstand til årets top, overophedning og udsving.", "forbehold": "En målt rangliste, ikke en anbefaling. Jarvis kender ikke din økonomi og lægger ingen ordrer."}
        elif u.path == "/api/markets/chart":
            n = 60 if q["range"][0] != "1d" else 30
            out = {"symbol": {"navn": "NVDA"}, "interval": q["range"][0], "punkter": [[T0 - (n - i) * 3600, 150 + i * 0.6 + (i % 5)] for i in range(n)], "valuta": "USD", "forrige": 180.1, "kilde": "Yahoo Finance", "snit": {"50": [150 + i * 0.5 for i in range(n)], "200": [None if i < 20 else 140 + i * 0.4 for i in range(n)]}}
        elif u.path == "/api/markets/analyze":
            out = ANALYZE
        elif u.path == "/api/markets/fundamentals":
            out = {"ok": True, "kilde": "Finnhub", "tal": {"pe": 48.2, "markedsvaerdi_mio": 4600000, "udbytte_pct": 0.02, "omsaetning_vaekst_pct": 62.0, "margin_pct": 55.1}, "naeste_regnskab": "2027-02-24"}
        else:
            code = 404
        await route.fulfill(status=code, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html#invest")
    await page.wait_for_selector("#ivRoot .iv-tile", timeout=90000)
    await page.wait_for_function("!document.querySelector('.vt-enter')", timeout=15000)      # sideskift-animationen flytter siden et par pixel
    wide = lambda: page.evaluate("document.documentElement.scrollWidth")  # noqa: E731

    # Overblik: 12 markeder, AI-overblik, liste med 6 papirer, bevægelser, nyheder
    assert await page.locator(".iv-tile").count() == 12
    await page.wait_for_function("document.querySelector('.iv-brief').textContent.includes('svagt oppe')")
    txt = await page.inner_text("#ivRoot")
    for must in ("Største bevægelser i dag", "Stocks rally", "NVIDIA Corporation", "+4,60 %", "Ikke investeringsrådgivning"):
        assert must.lower() in txt.lower(), f"mangler: {must}"
    # Overblik har Jarvis' tre øverste bud; fanen Jarvis' bud har hele ranglisten med grunde, risiko, tilbageblik og forbehold
    await page.wait_for_selector(".ivb-mini")
    assert await page.locator(".ivb-mini").count() == 3 and await page.locator(".iv-tabs [role=tab]").count() == 5
    await page.click('.iv-tabs [data-tab="bud"]')
    await page.wait_for_selector(".ivb-card")
    bud = (await page.inner_text("#ivRoot")).lower()
    for must in ("jarvis' bud lige nu", "op 42 % på et år", "risiko: middel", "rsi 80", "holder opskriften? efterprøvet", "2 af 3", "varmekort", "score i bevægelse", "på en uge", "markedsklima: medvind", "21 af 30", "svagest lige nu", "ikke en anbefaling", "fra i morgen kan du se her", "2 papirer kunne ikke måles"):
        assert must in bud, f"mangler på bud-fanen: {must}"
    assert await page.locator(".ivb-list >> nth=0 >> .ivb-card").count() == 4
    await page.click('[data-bud-k="krypto"]')
    assert await page.locator(".ivb-list").first.locator("> li").count() == 2 and await page.get_attribute('[data-bud-k="krypto"]', "aria-pressed") == "true"
    await page.click('[data-bud-k="alle"]')
    await page.click(".ivb-dele summary >> nth=0")
    assert "udgangspunkt" in (await page.inner_text(".ivb-dele >> nth=0")).lower()
    assert await page.locator(".ivh-t").count() == 8
    saved = await page.evaluate("import('./core.js').then((m) => m.state.settings.invest.bud)")
    assert len(saved) == 1 and [b["sym"] for b in saved[0]["bud"]] == ["NVDA", "novo", "btc", "MSFT"], saved
    if await wide() > viewport["width"] + 1:
        raise AssertionError(f"Bud-fanen er {await wide()} px")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"invest-bud-{name}.png"), full_page=True)
    await page.click('[data-bud-watch="MSFT"]')
    # Nyheder: filter på danske og på egne papirer
    await page.click('.iv-tabs [data-tab="nyheder"]')
    await page.wait_for_selector(".iv-filter")
    await page.wait_for_selector(".ivt")
    assert "flere centralbanker" in (await page.inner_text(".ivt")).lower()
    assert await page.locator(".iv-news li").count() == 3
    await page.click('[data-news="da"]'); assert await page.locator(".iv-news li").count() == 1
    await page.click('[data-news="mine"]'); assert "Novo stiger" in await page.inner_text(".iv-news")
    assert await wide() <= viewport["width"] + 1
    # Mine papirer: liste, beholdning, signaler
    await page.click('.iv-tabs [data-tab="mine"]')
    await page.wait_for_selector("[data-del-watch]")
    assert await page.locator("[data-del-watch]").count() == 7                 # 6 + MSFT fra bud-fanen
    await page.click('[data-del-watch="MSFT"]')
    assert await page.locator("[data-del-watch]").count() == 6
    assert await page.evaluate("import('./core.js').then((m) => m.state.settings.invest.tab)") == "mine"
    if await wide() > viewport["width"] + 1:
        bad = await page.evaluate("[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right))")
        raise AssertionError(f"Overblik er {await wide()} px: {bad}")

    # Listen: tilføj og fjern
    await page.fill('form[data-form="watch"] input', "TSLA"); await page.press('form[data-form="watch"] input', "Enter")
    await page.wait_for_function("document.querySelector('#ivRoot').innerText.includes('Tesla, Inc.')")
    await page.click('[data-del-watch="TSLA"]')
    assert await page.locator("[data-del-watch]").count() == 6

    # Beholdning: 10 NVDA købt til 100 USD + 0,1 BTC → kroner
    await page.click('[data-act="add"]')
    await page.fill('form[data-form="hold"] [name=sym]', "NVDA"); await page.fill('form[data-form="hold"] [name=antal]', "10"); await page.fill('form[data-form="hold"] [name=kurs]', "100")
    await page.press('form[data-form="hold"] [name=kurs]', "Enter")
    await page.wait_for_selector(".iv-hero")
    await page.wait_for_function("document.querySelector('.iv-hero').textContent.includes('13.188')")      # 10 × 188,4 × 7
    hero = await page.inner_text(".iv-hero")
    assert "+6.188" in hero and "+88,40 %" in hero, hero
    st = await page.evaluate("import('./core.js').then((m) => ({ h: m.state.settings.invest.holdings.length, last: m.state.settings.trader.last.nvda }))")
    assert st == {"h": 1, "last": 188.4}, st
    # Risiko i beholdningen: regnes på tryk og sender kun symbol + værdi
    await page.click('[data-act="risk"]')
    await page.wait_for_function("document.querySelector('#ivRoot').innerText.includes('Hvem står for risikoen')")
    risk = (await page.inner_text("#ivRoot")).lower()
    for must in ("værdi over tid", "jarvis' tjek af min beholdning", "kun ét papir", "24 %", "en dårlig dag", "beta mod s&p 500", "regn risikoen igen", "stresstest", "markedet falder 20 %"):
        assert must in risk, f"mangler i risiko: {must}"
    assert sent["risk"]["positioner"] == [{"sym": "NVDA", "vaerdi": 13188}], sent
    await page.fill('form[data-form="hvis"] [name="sym"]', "novo"); await page.fill('form[data-form="hvis"] [name="kr"]', "5.000")
    await page.click('form[data-form="hvis"] button')
    await page.wait_for_selector(".ivw-t")
    assert sent["risk"]["positioner"] == [{"sym": "NVDA", "vaerdi": 13188}, {"sym": "novo", "vaerdi": 5000}], sent
    assert "hvis du lagde 5.000 kr. i novo" in (await page.inner_text(".ivw")).lower()
    assert await wide() <= viewport["width"] + 1
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"invest-{name}.png"), full_page=True)

    # Et papir: graf, perioder, nøgletal, målt signal, nyheder, kursalarm
    await page.click('.iv-rowb[data-open="NVDA"] >> nth=0')
    await page.wait_for_selector("svg.iv-chart", timeout=30000)
    await page.wait_for_function("document.querySelector('.iv-detail').textContent.includes('Næste regnskab')")
    await page.click('[data-act="thesis"]')
    await page.wait_for_selector(".ivth")
    th = (await page.inner_text(".ivth")).lower()
    assert "taler for" in th and "store udsving" in th and "næste regnskab" in th and "skrevet af ai" in th, th
    assert await page.locator("svg.iv-chart .snit").count() == 2 and "fra 200-dages snittet" in await page.inner_text(".iv-detail")
    d = await page.inner_text(".iv-detail")
    assert "optrend" in d and "P/E" in d and "48,2" in d and "2027-02-24" in d and "Ingen dokumenteret fordel" in d and "AI-chips" in d and "84 af 100" in d and "Jarvis' måling" in d, d[:900]
    await page.click('[data-range="1d"]')
    await page.wait_for_selector('[data-range="1d"][aria-selected="true"]'); await page.wait_for_selector("svg.iv-chart .prev", state="attached")
    await page.click('[data-act="alarm"]'); await page.fill('form[data-form="alarm"] [name=graense]', "200"); await page.press('form[data-form="alarm"] [name=graense]', "Enter")
    al = await page.evaluate("import('./core.js').then((m) => m.state.settings.trader.alerts)")
    assert len(al) == 1 and al[0]["key"] == "nvda" and al[0]["graense"] == 200 and al[0]["retning"] == "over", al
    assert await wide() <= viewport["width"] + 1, f"Papirsiden er {await wide()} px"
    over = await page.evaluate("[...document.querySelectorAll('#ivRoot *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length")
    assert over == 0, f"{over} elementer stikker ud"
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"invest-papir-{name}.png"), full_page=True)
    await page.click('[data-act="back"]'); await page.wait_for_selector("[data-del-watch]")
    # Plan: målfordeling + opsparing
    await page.click('.iv-tabs [data-tab="plan"]'); await page.wait_for_selector(".ivf")
    await page.fill('[name="m:nvda"]', "80"); await page.click('form[data-form="maal"] button'); await page.wait_for_function("document.querySelector('#ivRoot').innerText.includes('skal give 100 %')")
    await page.fill('[name="m:nvda"]', "100"); await page.fill('[name="indskud"]', "5.000"); await page.click('form[data-form="maal"] button')
    await page.wait_for_function("document.querySelector('#ivRoot').innerText.toLowerCase().includes('uden at sælge noget')")
    før = await page.inner_text(".ivo ~ .iv-hero"); await page.fill('[name="md"]', "3.000"); await page.click('form[data-form="opspar"] button')
    await page.wait_for_function("(f) => document.querySelector('.ivo ~ .iv-hero').innerText !== f", arg=før)
    assert await page.evaluate("import('./core.js').then((m) => m.state.settings.invest.opspar.md)") == 3000
    w = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert w[0] <= w[1], w
    assert "/api/markets/quotes" in calls and "/api/markets/chart" in calls
    assert not errors, errors
    await browser.close()
    print(f"OK {name}")


async def main():
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 800})

asyncio.run(main())
