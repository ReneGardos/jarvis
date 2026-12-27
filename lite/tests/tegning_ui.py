"""Tegning (CAD) på telefon, iPad (stående, liggende, delt skærm) og computer – med rigtig 3D (WebGL i software).

- Tegning ligger inde i appen (topbjælke, menu og dok er synlige); ⤢ slår fuld skærm til og fra. Ingen øer af knapper dækker hinanden eller målene på planen.
- Værktøjsgrupperne virker: gruppe → menu → tegn en væg med to tryk → fortryd.
- Design: huset i 3D er synligt, mens man vælger; valget bliver stående, og kameraet springer ikke.
- Skyder: 3D følger med, men der gemmes først, når man slipper.
- 3D: samme WebGL-flade genbruges, til/fra-valg huskes, visninger og "Gå ind" virker.
- Alle dele: ingen vandret scroll, ingen fejl, trykflader mindst 40 px. Drejning tilpasser planen. Fuld skærm kan slås til og fra.

Kør:  python lite/tests/tegning_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
SIZES = {"telefon": (390, 844, True), "lille-telefon": (360, 640, True), "delt": (507, 1133, True), "ipad-staaende": (834, 1194, True), "mini-staaende": (744, 1133, True), "ipad-liggende": (1194, 834, True), "computer": (1440, 900, False)}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


SMALL = """() => [...document.querySelectorAll('.cad-app button, .cad-app summary, .cad-app select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && r.height < 39.5 && !e.matches('.ws-grip'); })
  .map(e => (e.id || e.className || e.textContent).toString().slice(0, 30) + ' ' + Math.round(e.getBoundingClientRect().height))"""
# Øer, der er synlige samtidig, må ikke ligge oven i hinanden eller uden for skærmen
OVERLAP = """() => { const els = ['.ws-top', '.ws-modes', '.ws-sub', '.pe-toolbar', '.pe-float', '.pe-laybtn', '.lvl-sw', '.pe-tip', '.v3d-bar', '.v3d-views', '.cad-ask', '.ws-end', '.cad-proj', '.ws-design', '.top', '.dock', '.rail'].map(s => [s, document.querySelector(s)]).filter(([, e]) => e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none');
  const bad = [], R = els.map(([s, e]) => [s, e.getBoundingClientRect()]);
  for (const [s, r] of R) if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) bad.push('uden for: ' + s);
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { const [a, p] = R[i], [b, q] = R[j]; if (['.top', '.dock', '.rail'].includes(b) && document.body.classList.contains('cad-max')) continue; if (b === '.rail' && a === '.top' || a === '.top' && b === '.rail') continue; if ((a === '.ws-top') && ['.ws-modes', '.ws-end', '.cad-proj'].includes(b)) continue;
    if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2) bad.push(a + ' × ' + b); } return bad; }"""


async def run(browser, name, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(120000); errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    page.on("console", lambda m: errors.append(m.text[:200]) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("import('./app.js').then(async m => { m.go('chat'); await new Promise(r => setTimeout(r, 300)); m.go('tegning'); })")
    await page.wait_for_selector(".pe-toolbar", timeout=60000)
    await page.wait_for_timeout(900)
    press = lambda sel: page.locator(sel).first.tap() if touch else page.locator(sel).first.click()
    mode = lambda k: press(f".ws-modes [data-mode='{k}']")
    walls = lambda: page.evaluate("import('./core.js').then(m => m.state.settings.cadModel.walls.length)")

    for _ in range(20):  # appen kan stadig være ved at starte op på en langsom maskine
        if not await page.evaluate(OVERLAP): break
        await page.wait_for_timeout(300)
    # Plan: hele huset med målkæder fri af øerne
    assert not (o := await page.evaluate(OVERLAP)), (name, "plan", o)
    hid = await page.evaluate("""() => { const c = document.querySelector('.pe-svg').getBoundingClientRect(), hits = [...document.querySelectorAll('.pe-svg .pe-wall, .pe-svg .pe-hit')].map(e => e.getBoundingClientRect()), isl = ['.pe-toolbar', '.pe-float', '.pe-laybtn'].map(s => document.querySelector(s).getBoundingClientRect());
      return { n: hits.length, out: hits.filter(r => r.left < c.left || r.right > c.right || r.top < c.top || r.bottom > c.bottom).length, under: hits.filter(r => isl.some(i => Math.min(i.right, r.right) - Math.max(i.left, r.left) > 0 && Math.min(i.bottom, r.bottom) - Math.max(i.top, r.top) > 0)).length }; }""")
    assert hid["n"] and not hid["out"] and not hid["under"], (name, "vægge skjult", hid)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-plan.png"))

    # Etagevælgeren er fri af de andre øer (to og tre etager), også når vejledningen vises
    for n in (2, 3, 1):
        await page.evaluate("document.querySelector('#cadFloors').click()"); await page.wait_for_timeout(300)
        assert await page.locator(".lvl-sw button").count() == (n if n > 1 else 0), (name, "etager", n)
        assert not (o := await page.evaluate(OVERLAP)), (name, "etager", n, o)

    # Fuld skærm er slået fra som standard; ⤢ slår den til, og ‹ slår den fra
    frame = "(() => { const r = document.querySelector('.ws-host').getBoundingClientRect(), v = (s) => { const e = document.querySelector(s); return !!e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none'; }; return { full: Math.abs(r.width - innerWidth) < 2 && Math.abs(r.height - innerHeight) < 2, top: r.top, menu: v('.dock') || v('.rail') }; })()"
    f = await page.evaluate(frame); assert not f["full"] and f["top"] > 40 and f["menu"], (name, "skal ligge inde i appen", f)
    await press("#wsFull"); await page.wait_for_timeout(500)
    f = await page.evaluate(frame); assert f["full"], (name, "fuld skærm", f)
    assert not (o := await page.evaluate(OVERLAP)), (name, "fuld skærm", o)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-fuld.png"))
    await press("#wsBack"); await page.wait_for_timeout(500)
    f = await page.evaluate(frame); assert not f["full"] and f["menu"], (name, "fuld skærm kunne ikke slås fra", f)

    # Tegn en indervæg: gruppe → menu → to tryk → færdig → fortryd
    n0 = await walls()
    await press(".pe-gb[data-g='1']")
    assert await page.locator(".pe-fly:not([hidden])").count() == 1
    await press("[data-tool='int'].pe-tb")
    assert await page.locator(".pe-fly:not([hidden])").count() == 0 and await page.locator(".pe-tip").is_visible(), (name, "vejledning mangler")
    b = await page.locator(".pe-svg").bounding_box()
    for fx, fy in [(0.44, 0.42), (0.56, 0.42)]:
        x, y = b["x"] + b["width"] * fx, b["y"] + b["height"] * fy
        await (page.touchscreen.tap(x, y) if touch else page.mouse.click(x, y)); await page.wait_for_timeout(250)
    assert await walls() == n0 + 1, (name, "væggen blev ikke tegnet", n0, await walls())
    await press("[data-done]"); await press("[data-act=undo]"); await page.wait_for_timeout(200)
    assert await walls() == n0, (name, "fortryd virkede ikke")

    # Safari på iPhone/iPad ignorerer touch-action på SVG (WebKit 200610) og taber et træk, når det berørte element tegnes om (164875):
    # overalt på planen skal fingeren derfor ramme en fast HTML-flade, og trækket skal være spærret for rulning.
    fl = await page.evaluate("""() => { const s = document.querySelector('.pe-svg'), seen = new Set(), bad = []; for (const h of s.querySelectorAll('.pe-hit, .pe-item, .pe-ophit')) { const r = h.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!e || e.closest('button, .pe-toolbar, .pe-float, .pe-props, .cd-menu')) continue; if (s.contains(e)) bad.push(h.getAttribute('class')); else seen.add(e); }
      const t = document.querySelector('.pe-touch'), ev = new Event('touchmove', { cancelable: true, bubbles: true }); t.dispatchEvent(ev); return { bad: bad.slice(0, 3), ramt: seen.has(t), ta: getComputedStyle(t).touchAction, spaerret: ev.defaultPrevented, html: t instanceof HTMLElement }; }""")
    assert not fl["bad"] and fl["ramt"] and fl["ta"] == "none" and fl["spaerret"] and fl["html"], (name, "berøring rammer SVG'en direkte", fl)

    # 3D: tegnes, øerne er fri af hinanden, visning skifter blødt, og fladen er ikke tom
    await mode("3d"); await page.wait_for_selector("#view3d canvas", timeout=30000); await page.wait_for_timeout(1200)
    assert not (o := await page.evaluate(OVERLAP)), (name, "3d", o)
    look = """() => { const c = document.querySelector('#view3d canvas'), t = document.createElement('canvas'); t.width = t.height = 24; const x = t.getContext('2d'); x.drawImage(c, 0, 0, 24, 24); return [...x.getImageData(0, 0, 24, 24).data]; }"""
    a = await page.evaluate(look); assert len({tuple(a[i:i + 3]) for i in range(0, len(a), 4)}) > 60, (name, "3D er tom")
    await page.evaluate("window.__cv = document.querySelector('#view3d canvas')")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-3d.png"))
    await press("[data-v=top]"); await page.wait_for_timeout(1200)
    assert await page.evaluate(look) != a, (name, "visningen skiftede ikke")
    await press("[data-v=walk]"); await page.wait_for_timeout(500)
    assert await page.locator(".v3d-pad").is_visible()
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-inde.png"))
    await press("[data-v=walk]"); await press("[data-v=iso]"); await page.wait_for_timeout(1200)
    await page.evaluate("document.querySelector('.v3d-lay').open = true"); await press("[data-v=roof]"); await page.evaluate("document.querySelector('.v3d-lay').open = false")

    # Design: huset synligt ved siden af valgene; valget bliver stående; taget er stadig skjult og kameraet uændret bagefter
    await mode("build"); await page.wait_for_selector("[data-jump]"); await page.wait_for_timeout(900)
    assert not (o := await page.evaluate(OVERLAP)), (name, "design", o)
    await press("[data-jump^=Facade]"); await page.wait_for_timeout(500)
    box = await page.locator(".ws-host").bounding_box(); cv = await page.locator("#view3d").bounding_box(); assert cv["height"] > box["height"] * 0.28 and cv["width"] > box["width"] * 0.5, (name, "huset er for lille", cv)
    btn = page.locator("[data-facade]:visible:not(.on)").nth(3); await btn.evaluate("e => e.scrollIntoView({ block: 'center' })"); await page.wait_for_timeout(300); key = await btn.get_attribute("data-facade")
    RECTS = "k => { const o = []; for (let e = document.querySelector(`[data-facade='${k}']`); e; e = e.parentElement) { const r = e.getBoundingClientRect(); o.push([e.className || e.tagName, r.top, r.height, e.scrollTop]); } return o; }"
    y0 = -1
    for _ in range(40):  # vent, til siden står stille (3D bliver tegnet i software på GitHub)
        y = (await btn.bounding_box())["y"]
        if y == y0: break
        y0 = y; await page.wait_for_timeout(300)
    before, r0 = await page.evaluate(look), await page.evaluate(RECTS, key)
    await (btn.tap() if touch else btn.click())
    # GitHubs maskiner tegner 3D i software – vent på resultatet i stedet for en fast tid
    await page.wait_for_function("k => document.querySelector(`[data-facade='${k}']`)?.getAttribute('aria-pressed') === 'true'", arg=key, timeout=20000)
    on = page.locator(f"[data-facade='{key}']")
    y1 = (await on.bounding_box())["y"]; assert abs(y1 - y0) < 3, (name, "valget flyttede sig", y0, y1, r0, await page.evaluate(RECTS, key))
    for _ in range(40):
        if await page.evaluate(look) != before: break
        await page.wait_for_timeout(500)
    else: raise AssertionError((name, "huset skiftede ikke"))
    assert abs((await on.bounding_box())["y"] - y0) < 3, (name, "valget flyttede sig, da 3D var tegnet")
    assert await page.evaluate("document.querySelector('#view3d canvas') === window.__cv"), (name, "WebGL-fladen blev ikke genbrugt")
    assert await page.get_attribute("[data-v=roof]", "aria-pressed") == "false", (name, "til/fra-valg blev glemt")
    await page.evaluate("document.querySelector('[data-v=roof]').click()")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-design.png"))
    await press("[data-jump=Tag]"); await page.wait_for_timeout(500); before = await page.evaluate(look)
    same = await page.evaluate("""async () => { const r = document.querySelector('[data-pitch]'), { state } = await import('./core.js'), m = state.settings.cadModel;
      r.value = +r.value + 14; r.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(f => setTimeout(f, 700)); return state.settings.cadModel === m; }""")
    for _ in range(40):
        if await page.evaluate(look) != before: break
        await page.wait_for_timeout(500)
    else: raise AssertionError((name, "skyderen vises ikke i 3D"))
    assert same, (name, "gemt, før skyderen blev sluppet")

    # Alle tegninger og projektdele
    for md in ("docs", "proj"):
        await mode(md)
        for p in await page.evaluate("[...document.querySelectorAll('.ws-sub [data-pane]:not([hidden])')].map(b => b.dataset.pane)"):
            await page.evaluate("p => document.querySelector(`[data-pane=\"${p}\"]`).click()", p); await page.wait_for_timeout(450)
            over = await page.evaluate("Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.cad-pane:not([hidden])')].map(e => e.scrollWidth - e.clientWidth))")
            assert over <= 1, (name, p, "vandret scroll", over)
            assert not (sm := await page.evaluate(SMALL)), (name, p, "små trykflader", sm[:5])
            for _ in range(20):   # nogle ark laves først, når man åbner dem: vent på indholdet i stedet for at gætte på tiden
                if len(await page.locator(f"[data-p='{p}']").inner_text()) > 10: break
                await page.wait_for_timeout(500)
            assert len(await page.locator(f"[data-p='{p}']").inner_text()) > 10, (name, p, "tom")

    # Drej skærmen: planen tilpasses, og intet overlapper
    await mode("plan"); await page.set_viewport_size({"width": h, "height": w}); await page.wait_for_timeout(800)
    for _ in range(150):  # vent på omtegningen: 3D-billedet ved siden af planen tegnes også om, og uden grafikkort tager det mange sekunder
        fit = await page.evaluate("(() => { const s = document.querySelector('.pe-svg'), r = s.getBoundingClientRect(), v = s.viewBox.baseVal; return Math.abs(r.width / r.height - v.width / v.height); })()")
        if fit < 0.05: break
        await page.wait_for_timeout(200)
    assert fit < 0.05, (name, "planen blev ikke tilpasset", fit)
    for _ in range(150):  # menu, dok og fladen flytter sig efter drejningen; på en travl maskine kan det tage mere end 5 sekunder
        if not await page.evaluate(OVERLAP): break
        await page.wait_for_timeout(200)
    assert not (o := await page.evaluate(OVERLAP)), (name, "drejet", o)
    # Fuld skærm hænger ikke ved, når man går til en anden side og kommer igen
    await press("#wsFull"); await page.evaluate("import('./app.js').then(m => m.go('chat'))"); await page.wait_for_timeout(500)
    assert await page.evaluate("[...document.querySelectorAll('.dock, .rail')].some(e => e.getBoundingClientRect().height > 0)"), (name, "menuen kom ikke tilbage")
    await page.evaluate("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar"); await page.wait_for_timeout(500)
    assert not (await page.evaluate(frame))["full"], (name, "startede i fuld skærm")
    assert not errors, (name, errors[:4])
    await ctx.close(); print("OK", name)


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for name, (w, h, t) in SIZES.items():
            await run(browser, name, w, h, t)
        await browser.close()


if __name__ == "__main__": asyncio.run(main())
