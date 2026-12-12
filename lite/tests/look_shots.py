"""Skærmbilleder af hovedskærmene (forside, chat, menu, firma, tegning) på telefon og iPad – til designgennemgang.

Kør:  python lite/tests/look_shots.py <mappe> [tema]
Tjekker også, at ingen side kan scrolles vandret, og at der ikke er JavaScript-fejl.
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/look")
LOOK = sys.argv[2] if len(sys.argv) > 2 else ""
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
PAGES = (sys.argv[3].split(",") if len(sys.argv) > 3 else ["home", "chat", "more", "firma", "tegning"])
DEVICES = {"telefon": {"width": 390, "height": 844}, "ipad": {"width": 820, "height": 1180}}
CONV = [{"id": "c1", "title": "Carport til Hansen", "created": 1, "updated": 2, "messages": [
    {"role": "user", "content": "Tegn en carport på 6 × 4 m og lav et tilbud til Hansen"},
    {"role": "assistant", "content": "Her er et forslag:\n\n- **Carport** 6 × 4 m med ensidet tag\n- Materialer ca. 18.500 kr.\n- Arbejde 2 dage\n\nSkal jeg lave tilbuddet som PDF?"}]}]


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def shoot(p, dev, vp, report):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport=vp, service_workers="block", device_scale_factor=2 if dev == "telefon" else 1)
    look = f"s.look='{LOOK}';" if LOOK else ""
    await ctx.add_init_script(f"""localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({{id:1,role:'super_admin',email:'r@x',name:'René'}}));
      localStorage.setItem('jarvis_device_account','1');localStorage.setItem('jarvis_onboarded','1');
      try {{ const s = JSON.parse(localStorage.getItem('jarvis_settings')||'{{}}'); s.onboarded=true; s.name='René'; {look} localStorage.setItem('jarvis_settings', JSON.stringify(s)); }} catch(e) {{}}
      localStorage.setItem('jarvis_conversations', {json.dumps(json.dumps(CONV))});""")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}

    async def api(route):
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        u = urlsplit(route.request.url).path
        if u in ("/api/auth/me", "/api/me"):
            return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "rene@eksempel.dk", "name": "René", "role": "super_admin"}))
        if u == "/api/health":
            return await route.fulfill(status=200, headers=h, body=json.dumps({"version": "3.0", "database": True}))
        if u.startswith("/api/sync"):
            return await route.abort()
        if u in ("/api/jobs", "/api/agent-registry", "/api/custom-agents") or "registry" in u:
            return await route.fulfill(status=200, headers=h, body="[]")
        return await route.fulfill(status=200, headers=h, body=json.dumps({"items": []}))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    await page.wait_for_timeout(800)
    for pg in PAGES:
        await page.evaluate("document.querySelectorAll('.sheet-wrap:not(.hidden) [data-close], #sheetClose').forEach(b => b.click())")
        if pg == "chat":
            await page.evaluate("document.querySelector('[data-tab=chat]')?.click()")
        elif ":" in pg:  # underside, fx firma:invoices
            top, sub = pg.split(":", 1)
            await page.evaluate(f"import('./app.js').then(m => m.go('{top}'))")
            await page.wait_for_selector(f"[data-sub='{sub}']", state="attached", timeout=15000)
            await page.evaluate(f"document.querySelector(\"[data-sub='{sub}']\").click()")
        else:
            await page.evaluate(f"import('./app.js').then(m => m.go('{pg}'))")
        await page.wait_for_timeout(1400)
        try:
            await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=5000)
        except Exception:
            pass
        over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        report.append((dev, pg, over))
        await page.screenshot(path=str(OUT / f"{dev}-{pg.replace(':', '-')}.png"))
    await b.close()
    return errors


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    report, errs = [], []
    async with async_playwright() as p:
        for dev, vp in DEVICES.items():
            errs += await shoot(p, dev, vp, report)
    bad = [r for r in report if r[2] > 1]
    for r in report:
        print(*r)
    assert not bad, f"vandret scroll: {bad}"
    assert not errs, errs
    print("OK")


asyncio.run(main())
