"""Browsertest: Navigatoren (tilbage, frem, brødkrummer, "Gå til") i ingeniørafdelingen og universerne. Telefon, iPad og computer.

  1. Jarvis Labs: hjem → projekt → del → anden del → beregninger. Tilbage går samme vej, og frem går den igen. Kameraet i 3D huskes.
  2. Browserens egen tilbage (telefonens knap og strøg fra kanten) gør det samme som knappen.
  3. "Gå til": søg en side og en del frem, åbn dem, og luk med Esc.
  4. Universer: skift, åbn en beregner, tilbage lukker vinduet først. Fra et univers til Labs og tilbage. Luk giver siden bagved.
  5. Et kort på forsiden, der lukker sig selv, og en genindlæsning ødelægger ikke rækkefølgen.
Kør:  python lite/tests/navigator_ui.py [mappe-til-skærmbilleder] [computer|ipad|telefon]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5239/"


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


async def run(p, name, vp, touch):
    b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
    ctx = await b.new_context(viewport=vp, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); fejl = []; page.on("pageerror", lambda e: fejl.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback()); await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    await page.route("**/api/sync/**", lambda r: r.fulfill(status=503, headers={"access-control-allow-origin": "*"}, body=""))
    async def start():
        await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000); await page.wait_for_function("!!document.body.dataset.tab", timeout=60000)
        await page.evaluate("Promise.all([import('./app.js'), import('./lab-ui.js'), import('./nav-ui.js')]).then(([a, l, n]) => { window.__go = a.go; window.__lab = l._lab; window.__nav = n._nav; })"); await page.wait_for_timeout(1500)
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

    # 1 – Labs
    await page.evaluate("window.__go('home')"); await sted("side/home/"); await page.evaluate("window.__go('lab')"); await sted("lab/oversigt/"); await page.evaluate("document.querySelector('[data-g=skabelon][data-v=gearkasse]').click()"); await sted("lab/ny/")
    await page.fill("[data-form='mangler'] [data-p='P']", "2.2"); await press("[data-form='mangler'] .prim"); await klar(); await sted("lab/model/")
    await page.evaluate("window.__lab.view.V.yaw = 1.2; window.__lab.view.tegn()")
    await page.evaluate("window.__lab.view.vaelg(0)"); await sted("lab/model/lag"); await page.wait_for_selector(".lb-delnav"); t1 = await page.inner_text(".lb-delnav span"); await press("[data-g='delhop'][data-v='1']"); await page.wait_for_function("(t) => document.querySelector('.lb-delnav span').textContent !== t", arg=t1); await shot("1-del")
    if name == "computer": assert await page.locator("#lbSti li").count() == 2
    v = await page.evaluate("window.__lab.view.V.valgt"); await page.evaluate("document.querySelector('.lb-nav [data-sek=beregning]').click()"); await sted("lab/beregning/"); await page.evaluate("scrollTo(0, 500)"); await page.wait_for_timeout(300); assert (await page.locator(".lb-top").bounding_box())["y"] >= -1, "toppen skal blive stående"; await shot("2-beregning")
    y = await page.evaluate("scrollY"); await page.evaluate("document.querySelector('.lb-flow .n').click()"); await sted("lab/styrke/"); await tilbage(); await sted("lab/beregning/"); await page.wait_for_timeout(500); assert abs(await page.evaluate("scrollY") - y) < 5, (y, await page.evaluate("scrollY"))
    await tilbage(); await sted("lab/model/lag"); await klar(); await page.wait_for_timeout(300); assert await page.evaluate("window.__lab.view.V.valgt") == v and abs(await page.evaluate("window.__lab.view.V.yaw") - 1.2) < 0.01, "delen og kameraet skal være, som man forlod dem"
    await tilbage(); await sted("lab/model/"); assert await page.evaluate("window.__lab.view.V.valgt") == -1 and await page.locator("#lb3d canvas").count() == 1
    await frem(); await sted("lab/model/lag"); assert await page.evaluate("window.__lab.view.V.valgt") == v; await press(".lb-delnav [data-g='delop']"); await page.wait_for_function("window.__lab.view.V.valgt === -1"); await sted("lab/model/")
    # 2 – browserens egen tilbage
    n = await page.evaluate("window.__nav.H.pos"); await page.evaluate("history.back()"); await sted("lab/ny/"); assert await page.evaluate("window.__nav.H.pos") < n
    # 3 – Gå til
    await page.evaluate("history.forward()"); await sted("lab/model/"); await klar()
    if touch: await press(".lb-skift")
    else: await page.keyboard.press("Control+k")
    await page.wait_for_selector("#navHop [data-i]"); await shot("3-gaa-til"); assert await page.evaluate("document.activeElement.tagName") == ("BUTTON" if touch else "INPUT")
    await page.fill("#navHop input", "stykli"); await page.press("#navHop input", "Enter"); await sted("lab/dele/")
    await page.evaluate("import('./nav-ui.js').then((n) => n.hop())"); await page.wait_for_selector("#navHop [data-i]"); await page.fill("#navHop input", await page.evaluate("window.__lab.B.s.komp[3].navn")); await page.press("#navHop input", "Enter"); await sted("lab/model/lag"); await klar(); await page.wait_for_function("window.__lab.view.V.valgt >= 0")
    await page.evaluate("import('./nav-ui.js').then((n) => n.hop())"); await page.wait_for_selector("#navHop [data-i]"); await page.press("#navHop input", "Escape"); assert await page.locator("#navHop").count() == 0; await sted("lab/model/lag")
    # 4 – universer
    await page.evaluate("import('./nav-ui.js').then((n) => n.hop())"); await page.wait_for_selector("#navHop [data-i]"); await page.fill("#navHop input", "beregnere"); await page.press("#navHop input", "Enter"); await page.wait_for_selector("#univ .ut"); await sted("univ/beregn/"); await shot("4-univers")
    await press("#univ [data-open=beton]"); await page.wait_for_selector("#univ .uw"); await sted("univ/beregn/lag"); await tilbage(); await sted("univ/beregn/"); assert await page.locator("#univ .uw").count() == 0 and await page.locator("#univ").count() == 1
    await press("#univ [data-univ=raad]"); await sted("univ/raad/"); await tilbage(); await sted("univ/beregn/"); assert await page.inner_text("#univ .univ-title b") == "Beregnere"; await frem(); await sted("univ/raad/")
    await page.evaluate("document.querySelector('#univ').scrollTop = 300"); await page.wait_for_function("(() => { const u = document.querySelector('#univ'); return u.scrollTop <= 64 || u.classList.contains('rullet'); })()");   # en høj skærm kan vise det hele uden at rulle
    await shot("5-univers-rullet"); assert (await page.locator(".univ-nav").bounding_box())["y"] <= 1; kb = await page.evaluate("(() => { const r = document.querySelector('#univChat').getBoundingClientRect(); return innerHeight - r.bottom; })()"); assert abs(kb) < 2, ("kommandolinjen skal blive i bunden", kb); uy = await page.evaluate("document.querySelector('#univ').scrollTop")
    await page.evaluate("document.querySelector('#univ [data-u=labs]').click()"); await sted("lab/model/"); assert await page.locator("#univ").count() == 0
    await tilbage(); await sted("univ/raad/"); await page.wait_for_timeout(500); assert abs(await page.evaluate("document.querySelector('#univ').scrollTop") - uy) < 5, uy
    await press("#univ .univ-nav > [data-u=close]"); await page.wait_for_selector("#univ", state="detached"); assert await page.evaluate("document.body.dataset.tab") in ("lab", "chat")
    # fra Labs til Tegning: pillen fører tilbage til projektet
    await page.evaluate("window.__go('lab')"); await page.wait_for_selector("#labRod"); await page.evaluate("document.querySelector('[data-dock=Alt]').click()"); await sted("lab/alt/"); await page.evaluate("document.querySelector('[data-g=jarvis][data-v=teknik]').click()"); await sted("side/teknik/"); await page.wait_for_selector("#univBack"); await press("#univBack"); await sted("lab/alt/"); assert await page.locator("#univBack").count() == 0
    # 5 – et kort, der lukker sig selv og straks åbner en side, må ikke trække siden med tilbage
    await page.evaluate("window.__go('home')"); await sted("side/home/")
    await page.evaluate("import('./card-page.js').then((C) => { const n = Object.values(C).find((f) => typeof f === 'function' && /cardPage/.test(f)); if (!n) throw new Error('kortsiden mangler'); })")
    await page.evaluate("(() => { history.pushState({ ...history.state, cardPage: 'x' }, ''); history.back(); window.__go('mail'); })()"); await page.wait_for_timeout(900); await sted("side/mail/"); assert await page.evaluate("document.body.dataset.tab") == "mail"
    await page.evaluate("history.back()"); await sted("side/home/"); assert await page.evaluate("document.body.dataset.tab") == "home"
    await start(); n = await page.evaluate("window.__nav.H.l.length"); assert n > 3, n
    assert not fejl, fejl; await b.close(); print("OK", name)


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        for n, vp, t in [("computer", {"width": 1440, "height": 900}, False), ("ipad", {"width": 820, "height": 1180}, True), ("telefon", {"width": 390, "height": 844}, True)]:
            if len(sys.argv) < 3 or sys.argv[2] == n: await run(p, n, vp, t)

asyncio.run(main())
