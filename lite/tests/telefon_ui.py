"""Browsertest: Samtaler uden brugervælger, Bordet, Lærred, Animationer og Intelligence Center på telefon og computer.

Kør:  python lite/tests/telefon_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE, API = "http://jarvis.test/", "https://jarvis-backend-gilt-seven.vercel.app"


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})


async def run(p, name, viewport):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport=viewport, service_workers="block", device_scale_factor=2)
    scene = {"scene": {"title": "Raket - video", "shapes": [{"id": "a", "kind": "circle", "cx": 500, "cy": 350, "r": 160, "fill": "#ff5533", "stroke": "none", "width": 0}], "objects": {}, "motion": [], "seconds": 4}, "mode": "video"}
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));"
                              f"localStorage.getItem('jarvis_sketch')||localStorage.setItem('jarvis_sketch',{json.dumps(json.dumps(scene))});")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def api(route):
        await route.fulfill(status=204 if route.request.method == "OPTIONS" else 200, body="" if route.request.method == "OPTIONS" else "{}",
                            headers={"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.wait_for_timeout(1500)

    async def go(t, sel):
        for _ in range(3):
            await page.evaluate(f"import('./app.js').then(m => {{ m.go('{t}') }})")
            try:
                await page.wait_for_selector(sel, timeout=15000); break
            except Exception:
                pass
        await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=10000)
        await page.wait_for_timeout(500)
        w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert w <= 1, f"{t}: vandret scroll {w}px"

    async def shot(n):
        if SHOTS: await page.screenshot(path=str(SHOTS / f"{n}-{name}.png"))

    # En gammel lokal profil er valgt: kontoen vinder, og vælgeren er væk
    r = await page.evaluate("""import('./core.js').then(({ state, activeUser, save }) => { state.users = [{ id: 'c', name: 'Cecilie', tools: [], agents: [] }]; state.settings.activeUser = 'c'; save('settings');
      state.conversations.unshift({ id: 'k', title: 'Med kode', createdAt: Date.now(), messages: [{ role: 'user', content: 'Hjælp mig med sagen' }, { role: 'assistant', content: '```json\\n{"a":1}\\n```' }] }); return activeUser(); })""")
    assert r is None, r
    await go("bord", ".bd-tips button")
    over = await page.evaluate("(() => { const s = document.querySelector('.bd-stage').getBoundingClientRect(); return [...document.querySelectorAll('.bd-empty > *, .bd-tips button')].every(e => { const a = e.getBoundingClientRect(); return a.top >= s.top - 1 && a.bottom <= s.bottom + 1; }); })()")
    assert over, "forslagene stikker ud af Bordet"
    await shot("bord")
    menu = page.locator("#histBtn").first
    await menu.click(); await page.wait_for_selector(".dw-list", timeout=10000); await page.wait_for_timeout(500)
    t = await page.evaluate("(document.querySelector('.dw-list').closest('aside, .drawer, #drawer') || document.body).innerText")
    assert "Cecilie" not in t and "[kode]" not in t and "anden bruger" not in t, t
    assert "Hjælp mig med sagen" in t, t
    await shot("samtaler"); await page.keyboard.press("Escape")

    await go("laerred", "#skCanvas")
    red = "(() => { const c = document.querySelector('#skCanvas'); return c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[0]; })()"
    await page.wait_for_function(f"{red} > 150", timeout=8000)          # videoen spiller af sig selv
    await shot("laerred")
    await go("animationer", "#animCv"); await page.wait_for_timeout(2500)
    assert not await page.locator('[name="tal"]').is_visible()
    if name == "telefon":
        y = await page.evaluate("document.querySelector('#animRec').getBoundingClientRect().bottom"); assert y < 720, y
    await shot("anim")
    await page.click("#animAlle"); assert await page.locator(".anim-valg.alle [data-anim]").count() == 30
    await page.click('[data-anim="graf"]'); assert await page.locator('[name="tal"]').is_visible()
    await go("intel", "#iq")
    await shot("intel")
    await page.fill("#iq", "Varmepumper i gamle huse"); await page.click('[data-preset="academic"]')
    assert await page.input_value("#iq") == "Varmepumper i gamle huse"
    await page.click("#imere summary"); await page.click('[data-cat="github"]')
    assert await page.locator("#isave").is_visible() and await page.input_value("#iq") == "Varmepumper i gamle huse"
    await shot("intel-mere")
    assert not errors, errors
    await b.close(); print("ok", name)


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 860})

asyncio.run(main())
