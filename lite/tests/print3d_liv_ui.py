"""Browsertest: liv i 3D-værkstedet. Falsk AI. Telefon og computer:
  1. En hund bygges, hilser kort, løber på ordre, kan fryses midt i løbet og fortrydes. Et tryk på modellen stopper den og vælger delen.
  2. Fuglen slår vingerne ud og flyver. Bilen kører. Det, en model ikke kan, siges ærligt.
  3. Gør den leddelt: adskilte led, støtte-råd, STL med hvert led for sig, og fjern leddene igen.
  4. Video optages. Reduceret bevægelse respekteres.
Kør:  python lite/tests/print3d_liv_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5236/"
CORS = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*"}


def sse(t): return "".join("data: " + json.dumps(p, ensure_ascii=False) + "\n\n" for p in [{"text": t}, {"done": {"finish": "stop"}}])


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


async def run(p, name, viewport, touch):
    browser = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"])
    ctx = await browser.new_context(viewport=viewport, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));delete Navigator.prototype.share;delete Navigator.prototype.canShare;")
    page = await ctx.new_page(); errors = []; page.on("pageerror", lambda e: errors.append(str(e) + str(e.stack)[:300]))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback()); await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers=CORS, body="{}"))
    P = lambda js: page.evaluate("async (js) => { const s = (await import('./core.js')).state.settings.print3d; return new Function('s', 'return ' + js)(s); }", js)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000); await page.wait_for_timeout(500)
    await page.evaluate("Promise.all([import('./app.js'), import('./core.js')]).then(([a, c]) => { window.__c = c; a.go('print3d'); })"); await page.wait_for_selector(".p3-gl", timeout=30000)
    klar = lambda n: page.wait_for_function("(n) => window.__c.state.settings.print3d.chat.filter((m) => m.r === 'j' && !m.live).length > n && !document.querySelector('.p3-m.vent')", arg=n, timeout=120000)
    antal = lambda: P("s.chat?.filter((m) => m.r === 'j' && !m.live).length || 0")
    async def say(t): n = await antal(); await page.fill("#p3Words", t); await page.press("#p3Words", "Enter"); await klar(n); return await P("s.chat.filter((m) => m.r === 'j').at(-1)?.t")
    fin = lambda: page.wait_for_selector("#p3View[data-fine]", timeout=120000)
    paa = lambda: page.evaluate("document.querySelector('#p3Liv:not([hidden]) [data-liv][aria-pressed=true]')?.dataset.liv || ''")
    async def shot(n):
        if SHOTS: await page.wait_for_timeout(900); await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))
    async def piksler():   # ændrer billedet sig af sig selv?
        a = await page.evaluate("document.querySelector('.p3-gl').toDataURL('image/jpeg', .5)"); await page.wait_for_timeout(500); return a != await page.evaluate("document.querySelector('.p3-gl').toDataURL('image/jpeg', .5)")

    # 1 – hunden
    t = await say("lav en hund, der løber"); assert "frys" in t, t; await fin(); await page.wait_for_function("document.querySelector('#p3Liv:not([hidden]) [data-liv=\"løb\"][aria-pressed=true]')", timeout=60000); assert await piksler(); await shot("1-loeb")
    r = await page.evaluate("(() => { const L = ['.p3-frys', '#p3Liv [data-liv=luk]', '[data-a=liv]', '[data-vis=plade]']; return L.map((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [q, r.left >= 0 && r.right <= innerWidth && !!x && (x === e || e.contains(x))]; }); })()"); assert all(q[1] for q in r), r
    assert "logrer" in await say("få den til at logre") and await paa() == "logre"; h = await P("s.hi"); t = await say("frys"); assert "Frosset" in t and await P("s.doc.spec.parts[0].type") == "net" and "i bevægelse" in await P("s.doc.navn") and await paa() == "", t; await fin(); await shot("2-frosset")
    assert "Hul" in await say("lav et hul på 5 mm oppefra"); await fin(); await say("fortryd"); await say("fortryd"); assert await P("s.doc.navn") == "Hund" and await P("s.hi") == h; await fin()
    await say("gør den levende"); assert await paa() == "liv"; b = await page.evaluate("(() => { const r = document.querySelector('.p3-gl').getBoundingClientRect(); const L = document.querySelector('#p3Liv').getBoundingClientRect(); return [r.x + r.width / 2, (r.y + 48 + L.top) / 2 - 2]; })()"); await page.mouse.click(*b); await page.wait_for_selector("#p3Valgt:not([hidden])", timeout=10000); assert await paa() == ""; 
    for _ in range(25):   # kameraet falder til ro, og så må intet bevæge sig mere
        if not await piksler(): break
    else: raise AssertionError("modellen står ikke stille")
    await page.click('#p3Valgt [data-delvaek]')
    # 2 – fuglen og bilen
    await say("lav en ørn"); await fin(); await page.click('[data-liv="flyv"]') if await page.locator('[data-liv="flyv"]').count() else await say("lad den flyve"); await page.wait_for_function("document.querySelector('[data-liv=flyv][aria-pressed=true]')", timeout=60000); await page.wait_for_timeout(700); assert await piksler(); await shot("3-flyv"); t = await say("få den til at svømme"); assert "kan den her model ikke" in t, t; t = await say("frys"); assert "flyver" in await P("s.doc.navn"), t; assert (await page.evaluate("document.querySelector('#p3Stats').textContent")).count("×") == 2
    await say("lav en bil"); await fin(); assert "kører" in await say("lad den køre"); await shot("4-koer"); await say("stop")
    # 3 – leddelt
    await say("lav en haj på 12 cm"); await fin(); t = await say("gør den leddelt"); assert "kugleled" in t, t; await fin(); assert await P("!!s.doc.spec.led"); assert await paa() == "vrik"; await shot("5-led"); await page.click('.p3-faner [data-fane="print"]'); p1 = await page.inner_text("#p3Rude"); assert "uden støtte i leddene" in p1 and "løse stykker" not in p1, p1[:500]
    async with page.expect_download(timeout=120000) as dl: await page.click('[data-fil="stl"]')
    data = pathlib.Path(await (await dl.value).path()).read_bytes(); n = await page.evaluate("async (b) => { const Pro = await import('./print3d-pro.js'), F = await import('./form3d.js'), m = Pro.laesSTL(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer); return F.checkForm({ ...m, size: [1, 1, 1], h: .4 }).pieces; }", __import__("base64").b64encode(data).decode()); assert n >= 3, n
    await page.click('.p3-faner [data-fane="chat"]'); assert "ét stykke" in await say("fjern leddene") and not await P("s.doc.spec.led"); await fin(); await say("lav en æske på 8 x 6 x 1 cm"); await fin(); t = await say("gør den leddelt"); assert "tynd" in t or "kugleled" in t, t
    # 4 – video
    await say("lav en kat"); await fin(); await page.click('[data-a="liv"]') if not await page.is_visible("#p3Liv") else None; await page.wait_for_selector('#p3Liv:not([hidden]) [data-liv="film"]')
    async with page.expect_download(timeout=60000) as dl: await page.click('[data-liv="film"]')
    f = await dl.value; assert f.suggested_filename.split(".")[-1] in ("mp4", "webm") and pathlib.Path(await f.path()).stat().st_size > 4000; await page.click('[data-liv="luk"]'); assert not await page.is_visible("#p3Liv")
    over = await page.evaluate("document.documentElement.scrollWidth - innerWidth"); assert over <= 0, over; assert not errors, errors
    print(name, "ok"); await browser.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}, True); await run(p, "computer", {"width": 1366, "height": 860}, False)

asyncio.run(main())
