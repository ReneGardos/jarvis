"""Layout-tjek af hovedskærmene på telefon, iPad og computer.

For hver side og skærmstørrelse: ingen vandret scroll, ingen fejl i appen, og knapper/links, man trykker på, er store nok
(mindst 36 px høje eller brede nok til en finger). Skriver en rapport og fejler, hvis der er vandret scroll eller fejl.
Små trykflader rapporteres (de fleste er bevidste, fx ikoner i tekst) – en ny side, der falder under grænsen, ses i rapporten.

Kør:  python lite/tests/layout_audit.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
PAGES = ["home", "chat", "agents", "live", "more", "forbindelser", "tasks", "know", "docs", "firma", "bolig", "tegning", "lab", "account", "enheder", "marketing"]
SIZES = {"telefon": (390, 844), "ipad": (820, 1180), "computer": (1440, 900)}
MIN_TAP = 36


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


SMALL = """() => [...document.querySelectorAll('#view button, #view a[href], #view [role=button], #view input[type=checkbox], #view select')]
  .filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    const pad = e.classList.contains('x') && matchMedia('(pointer: coarse)').matches ? 40 : 0;   // .x har en usynlig trykflade på 40 px
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !e.closest('.content, .md, p, li > a') && Math.max(r.height, pad) < %d && Math.max(r.width, pad) < 44; })
  .map(e => (e.id ? '#' + e.id : e.className ? '.' + String(e.className).split(' ')[0] : e.tagName.toLowerCase()) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))
  .slice(0, 8)""" % MIN_TAP


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    report, bad = {}, []
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for size, (w, h) in SIZES.items():
            ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=size != "computer")
            await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)[:200]))
            await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
            await page.route(BASE + "**", serve)
            await page.goto(BASE + "index.html")
            await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
            await page.wait_for_timeout(1200)
            for name in PAGES:
                errors.clear()
                await page.evaluate(f"import('./app.js').then(m => m.go({json.dumps(name)}))")
                await page.wait_for_timeout(1500)
                try:
                    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=8000)
                except Exception:
                    pass
                over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                wide = await page.evaluate("""() => [...document.querySelectorAll('#view *')].filter(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[style*=overflow], .table-wrap, pre, .scroll-x, .ac-switch, .chips, .seg, .segment'))
                   .slice(0, 4).map(e => (e.id ? '#' + e.id : '.' + String(e.className).split(' ')[0]) + ' →' + Math.round(e.getBoundingClientRect().right))""")
                small = await page.evaluate(SMALL)
                report[f"{size}/{name}"] = {"overflow": over, "wide": wide, "small": small, "errors": list(errors)}
                if over > 1 or errors:
                    bad.append(f"{size}/{name}: vandret scroll {over}px {wide} fejl {errors}")
                if SHOTS: await page.screenshot(path=str(SHOTS / f"{size}-{name}.png"))
            await ctx.close()
        await browser.close()
    for k, v in report.items():
        flag = "!!" if v["overflow"] > 1 or v["errors"] else ("· " if v["small"] else "  ")
        print(f"{flag} {k:24s} scroll={v['overflow']:>3} små={len(v['small'])} {('; '.join(v['small'][:4])) if v['small'] else ''} {v['errors'] or ''}")
    assert not bad, "\n".join(bad)
    print("OK")


asyncio.run(main())
