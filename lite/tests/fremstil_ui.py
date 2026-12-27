"""Browsertest: Labs, Fremstilling – metode til hver del, fræseprogram, prøvekørsel i 3D og G-kode som fil.
Kør:  python lite/tests/fremstil_ui.py [mappe-til-skærmbilleder] [computer|ipad|telefon]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5241/"


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


async def run(p, name, vp, touch):
    b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
    ctx = await b.new_context(viewport=vp, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); fejl = []; page.on("pageerror", lambda e: fejl.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback()); await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    await page.route("**/api/sync/**", lambda r: r.fulfill(status=503, headers={"access-control-allow-origin": "*"}, body=""))
    async def start():
        await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000); await page.wait_for_function("!!document.body.dataset.tab", timeout=60000)
        await page.evaluate("Promise.all([import('./app.js'), import('./lab-ui.js'), import('./nav-ui.js')]).then(([a, l, n]) => { window.__go = a.go; window.__lab = l._lab; window.__nav = n._nav; }); import('./lab-cam-ui.js').then((c) => { window.__cam = c._cam; })"); await page.wait_for_timeout(1500)
    await start(); press = lambda s: page.locator(s).first.tap() if touch else page.locator(s).first.click()
    async def sted(n, ms=30000):
        try: await page.wait_for_function("(n) => { const H = window.__nav.H, s = H.l[H.pos]?.s; return s && [s.k, s.t || s.id || s.sek, s.del || s.win ? 'lag' : ''].join('/') === n; }", arg=n, timeout=ms, polling=100)
        except Exception: raise AssertionError((name, "ventede", n, await page.evaluate("[window.__nav.H.pos, window.__nav.H.l.map((x) => x.s)]")))
    klar = lambda: page.wait_for_selector("#lb3d[data-klar='1'] canvas", timeout=90000)
    async def shot(n):
        await page.wait_for_timeout(400); w = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert w[0] <= w[1] + 1, (name, n, w)
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))
    async def nav(k): await press(("#univ " if await page.locator("#univ").count() else "") + f"[data-nav='{k}']")   # universet ligger oven på Labs
    tilbage = lambda: nav("tilbage"); frem = lambda: nav("frem")

    cam = lambda: page.wait_for_function("window.__cam?.spiller && document.querySelector('#lb3d')?.dataset.klar === '1'", timeout=90000)
    async def ny(t, felter={}):
        await page.evaluate("document.querySelector('[data-dock=Ny]').click()"); await page.evaluate(f"document.querySelector('[data-g=skabelon][data-v={t}]').click()"); await page.wait_for_selector("[data-form='mangler']")
        await page.evaluate("document.querySelector('[data-form=mangler] .prim').click()"); await klar()
    async def hent(sel):
        async with page.expect_download(timeout=30000) as d: await press(sel)
        v = await d.value; return v.suggested_filename, pathlib.Path(await v.path()).read_text()

    # 1 – plade: metode, program, prøvekørsel og fil
    await page.evaluate("window.__go('lab')"); await sted("lab/oversigt/"); await ny("loeftebuk"); await page.evaluate("document.querySelector('.lb-nav [data-sek=fremstil]').click()"); await sted("lab/fremstil/"); await cam(); await shot("1-faerdig")
    t = await page.inner_text(".lb-panel"); assert "Laserskæres" in t and "0 mm" in t and "stiv nok til stål" in t, t[:700]
    H = await page.evaluate("window.__cam.S.P.H"); assert await page.evaluate("Math.min(...window.__cam.spiller.E.Z)") < -H
    await page.evaluate("window.__cam.spiller.til(0)"); assert await page.evaluate("Math.min(...window.__cam.spiller.E.Z)") == 0, "ved start er emnet urørt"
    r = page.locator("[data-camtid]"); await r.evaluate("(e) => { e.value = 0.5; e.dispatchEvent(new Event('input', { bubbles: true })); }"); a = await page.evaluate("window.__cam.spiller.E.Z.reduce((s, v) => s + v, 0)"); assert a < 0 and "%" in await page.inner_text("#lbCamTid"); await shot("2-halvvejs")
    await page.evaluate("window.__cam.spiller.til(0.9); window.__cam.spiller.til(0.5)"); b2 = await page.evaluate("window.__cam.spiller.E.Z.reduce((s, v) => s + v, 0)"); assert abs(a - b2) < abs(a) * 1e-3, ("spol tilbage giver samme emne", a, b2)
    await press("[data-g='cam-spil']"); await page.wait_for_timeout(1200); assert await page.evaluate("window.__cam.spiller.t") > 0.5; await press("[data-g='cam-spil']")
    n, k = await hent("[data-g='cam-hent'][data-v='0']"); assert n.endswith(".nc") and "G21 G90" in k and "M6" not in k and "M30" in k, k[:300]
    # 2 – anden maskine og fræser giver et andet program; et trin kan afspilles
    m0 = await page.evaluate("window.__cam.S.P.tid"); await press("[data-g='cam-maskine'][data-v='center']"); await page.wait_for_function("window.__cam.S.P?.maskine === 'center'", timeout=30000); await cam(); assert await page.evaluate("window.__cam.S.P.tid") < m0; n, k = await hent("[data-g='cam-hent'][data-v='0']"); assert "T1 M6" in k and k.startswith("%")
    await page.select_option("[data-cam='fraeser']", "6"); await page.wait_for_function("window.__cam.S.P?.vaerktoej[0].D === 6", timeout=30000); await cam(); await press("[data-g='cam-trin'][data-v='1']"); await page.wait_for_selector(".lb-camtrin [data-nu]")
    # 3 – en del, der ikke fræses, får en anden metode og intet program
    await page.evaluate("[...document.querySelectorAll('[data-g=cam-del]')].at(-1).click()"); await page.wait_for_selector(".lb-ikkefraes"); assert not await page.locator(".lb-tid").is_visible(); assert await page.locator("[data-g='cam-hent']").count() == 0 and await page.locator("[data-g='deltegning']").count() == 1; await shot("3-anden")
    # 4 – fra den valgte del i 3D direkte til dens fremstilling, og tilbage igen
    await ny("gearkasse"); await page.evaluate("window.__lab.view.vaelg(1)"); await page.wait_for_selector("[data-g='fremstildel']"); navn = await page.evaluate("window.__lab.B.s.komp[1].navn"); await page.evaluate("document.querySelector('[data-g=fremstildel]').click()"); await sted("lab/fremstil/"); await cam(); assert navn in await page.inner_text("[data-g='cam-del'][aria-checked='true']"); await page.evaluate("window.__cam.spiller.til(0.7)"); await shot("4-gearkasse")
    smaa = await page.evaluate("[...document.querySelectorAll('.lab button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height < 38 && !e.matches('.lb-greb'); }).map((e) => e.textContent.slice(0, 30))"); assert not smaa, smaa
    await tilbage(); await sted("lab/model/lag"); await klar(); assert await page.evaluate("!window.__cam.spiller")
    assert not fejl, fejl; await b.close(); print("OK", name)


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        for n, vp, t in [("computer", {"width": 1440, "height": 900}, False), ("ipad", {"width": 820, "height": 1180}, True), ("telefon", {"width": 390, "height": 844}, True)]:
            if len(sys.argv) < 3 or sys.argv[2] == n: await run(p, n, vp, t)

asyncio.run(main())
