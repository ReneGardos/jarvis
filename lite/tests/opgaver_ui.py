"""Browsertest: siden Opgaver. Godkendelser står øverst uden kode, felterne overlapper ikke, og en notifikation åbner siden.

Kør:  python lite/tests/opgaver_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE, API = "http://jarvis.test/", "https://jarvis-backend-gilt-seven.vercel.app"
TXT = "Sekretær tjek-ind gennemført: Indbakke gennemgået (ingen nye vigtige mails), e-Boks/SMS utilgængelig"
APPR = [{"id": 7, "agent": "executive", "tool": "board_post", "args": {"tekst": TXT}, "status": "pending", "created_at": "2026-12-27T17:02:00Z",
         "summary": "board_post({'tekst': '" + TXT + "'})"},
        {"id": 8, "agent": "sales", "tool": "mail_send", "args": {}, "status": "pending", "summary": "Send mail til Hansen: Tilbud på rengøring"}]


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})


async def run(p, name, viewport):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport=viewport, service_workers="block", device_scale_factor=2)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors, calls, st = [], [], {"a": list(APPR)}
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def api(route):
        u, h = urlsplit(route.request.url), {"content-type": "application/json", "access-control-allow-origin": "*"}
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.path == "/api/approvals":
            return await route.fulfill(status=200, headers=h, body=json.dumps(st["a"]))
        if u.path.startswith("/api/approvals/"):
            calls.append(u.path); st["a"] = [a for a in st["a"] if str(a["id"]) != u.path.split("/")[3]]
            return await route.fulfill(status=200, headers=h, body='{"ok":true}')
        await route.fulfill(status=200, headers=h, body="{}")

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.wait_for_timeout(1500)
    await page.evaluate("location.hash = '#tasks'")                      # sådan kommer en notifikation ind, når appen er åben
    await page.wait_for_selector(".op-ja", timeout=30000)
    assert await page.evaluate("location.hash") == ""
    t = await page.inner_text("#opVenter")
    assert "Skriv på tavlen: Sekretær tjek-ind" in t and "board_post" not in t and "{" not in t, t
    if SHOTS: await page.screenshot(path=str(SHOTS / f"opgaver-{name}-1.png"))
    await page.click("[data-appr='7'] [data-svar='ja']")
    await page.wait_for_function("document.querySelectorAll('.op-ja').length === 1")
    await page.click("[data-appr='8'] [data-svar='nej']")
    await page.wait_for_function("document.querySelectorAll('.op-ja').length === 0")
    assert calls == ["/api/approvals/7/approve", "/api/approvals/8/reject"], calls
    assert "Du har ingen åbne opgaver" in await page.inner_text(".opg")
    # Opret: teksten overlever, at man vælger frist og prioritet
    await page.fill("#tTitle", "Ring til Hansen om tilbuddet")
    await page.click("[data-frist='egen']"); await page.click("[data-prio='1']")
    assert await page.input_value("#tTitle") == "Ring til Hansen om tilbuddet" and await page.input_value("#tDue")
    bad = await page.evaluate("""() => { const w = document.querySelector('#opNy').getBoundingClientRect(); const r = [...document.querySelectorAll('#opNy input, #opNy button')].map(e => e.getBoundingClientRect());
      const ude = r.some(a => a.left < w.left || a.right > w.right + .5), over = r.some((a, i) => r.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      return [ude, over, document.documentElement.scrollWidth > innerWidth]; }""")
    assert bad == [False, False, False], bad
    await page.click("#tAdd")
    await page.fill("#tTitle", "Bestil rengøringsmidler"); await page.click("[data-frist='imorgen']"); await page.press("#tTitle", "Enter")
    rows = await page.locator(".op-l").all_inner_texts()
    assert len(rows) == 2 and "Ring til Hansen" in rows[0] and "Høj prioritet" in rows[0] and "I morgen kl. 9.00" in rows[1], rows
    if SHOTS:
        await page.evaluate("document.querySelector('.op-liste').scrollIntoView({block:'center'})"); await page.wait_for_timeout(200)
        await page.screenshot(path=str(SHOTS / f"opgaver-{name}-2.png"))
    await page.locator(".op-l input").first.click()
    await page.wait_for_selector(".op-faerdige"); assert "Udført (1)" in await page.inner_text(".op-faerdige summary")
    assert not errors, errors
    await b.close(); print("ok", name)


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 860})

asyncio.run(main())
