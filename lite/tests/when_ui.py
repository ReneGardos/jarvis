"""Rutiner → "Kør kun, hvis …": betingelser på en rutine, der startes udefra, sendes rigtigt til serveren og vises i listen.

Kør:  python lite/tests/when_ui.py
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


CREATED = []
ITEMS = []


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        await ctx.add_init_script("""localStorage.setItem('jarvis_backend_token','t');
          localStorage.setItem('jarvis_backend_user', JSON.stringify({id:1, role:'super_admin', email:'r@x', name:'René'}));
          localStorage.setItem('jarvis_device_account','1'); localStorage.setItem('jarvis_onboarded','1');
          const s = JSON.parse(localStorage.getItem('jarvis_settings')||'{}'); s.onboarded = true; s.name = 'René'; localStorage.setItem('jarvis_settings', JSON.stringify(s));""")
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}

        async def api(route):
            req = route.request
            if req.method == "OPTIONS":
                return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
            u = urlsplit(req.url).path
            if u in ("/api/auth/me", "/api/me"):
                return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "r@x", "name": "René", "role": "super_admin"}))
            if u.startswith("/api/sync"):
                return await route.abort()
            if u == "/api/automations" and req.method == "POST":
                body = json.loads(req.post_data or "{}")
                CREATED.append(body)
                item = {**body, "id": 7, "when_text": "ordre.total er større end 1000", "last_status": "", "last_output": ""}
                ITEMS.append(item)
                return await route.fulfill(status=200, headers=h, body=json.dumps(item))
            if u == "/api/automations":
                return await route.fulfill(status=200, headers=h, body=json.dumps({"kinds": [], "items": ITEMS}))
            if u in ("/api/jobs", "/api/agent-registry", "/api/custom-agents") or "registry" in u or "custom-agents" in u:
                return await route.fulfill(status=200, headers=h, body="[]")
            return await route.fulfill(status=200, headers=h, body=json.dumps({"items": []}))
        await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
        await page.route(BASE + "**", serve)
        await page.route(API + "/**", api)
        await page.goto(BASE + "index.html")
        await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
        await page.evaluate("import('./app.js').then(m => m.go('routines'))")
        await page.wait_for_selector("#rtForm", state="attached", timeout=20000)
        await page.evaluate("document.querySelector('#rtForm').closest('details').open = true")
        assert await page.is_hidden("#rtWhen")                                           # kun for rutiner, der startes udefra
        await page.select_option("#rtKind", "notify")
        await page.fill("#rtName", "Stor ordre")
        await page.fill("#rtMsg", "Stor ordre kom ind")
        await page.select_option("#rtFreq", "webhook")
        assert await page.is_visible("#rtWhen")
        await page.click("#rtAddRule"); await page.click("#rtAddRule")
        rows = page.locator(".rt-rule")
        await rows.nth(0).locator("[data-w=field]").fill("ordre.total")
        await rows.nth(0).locator("[data-w=op]").select_option(">")
        await rows.nth(0).locator("[data-w=value]").fill("1000")
        await rows.nth(1).locator("[data-w=field]").fill("kunde.email")
        await rows.nth(1).locator("[data-w=op]").select_option("exists")
        assert await rows.nth(1).locator("[data-w=value]").is_hidden()                   # "findes" har ingen værdi
        await page.click("#rtForm button[type=submit]")
        await page.wait_for_function("document.body.innerText.includes('kun hvis ordre.total')", timeout=15000)
        assert CREATED and CREATED[0]["cron"] == "webhook", CREATED
        assert CREATED[0]["config"]["when"] == {"match": "all", "rules": [{"field": "ordre.total", "op": ">", "value": "1000"},
                                                                          {"field": "kunde.email", "op": "exists", "value": ""}]}, CREATED
        await b.close()
        assert not errors, errors
        print("OK betingede rutiner")

asyncio.run(main())
