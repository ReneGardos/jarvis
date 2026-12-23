"""Browsertest: synkroniseringens sikkerhedsnet mod en efterlignet server, der husker det, den får.
Tømmes telefonens lager, må intet slettes på serveren, og det gemte hentes ned igen. Under Konto kan en sikkerhedskopi gendannes og slettes.

Kør:  python lite/tests/sync_ui.py
"""
import asyncio, json, mimetypes, pathlib, urllib.parse
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
USER = {"id": 1, "email": "test@example.dk", "name": "Test", "role": "super_admin", "preferences": {"onboarded": True}}


async def vent(page, js, hvad, sek=30):
    """Vent, til udtrykket er sandt. page.wait_for_function duer ikke her: et løfte (import(...).then) tæller som sandt, før det er færdigt."""
    for _ in range(sek * 5):
        if await page.evaluate(js):
            return
        await page.wait_for_timeout(200)
    raise AssertionError(f"skete ikke inden {sek} s: {hvad}")


async def main():
    docs = {"memories": {"rev": 1, "data": [{"id": f"m{i}", "text": f"Minde {i}", "createdAt": i} for i in range(6)]},
            "bak.tasks": {"rev": 1, "data": [{"id": "gl1", "title": "Ring til tømmerhandlen", "done": False}, {"id": "gl2", "title": "Bestil gips", "done": False}]}}
    slettet = []

    async def serve(route):
        p = ROOT / (urllib.parse.urlparse(route.request.url).path.lstrip("/") or "index.html")
        if not p.is_file():
            return await route.fulfill(status=404)
        await route.fulfill(status=200, headers={"content-type": mimetypes.guess_type(p.name)[0] or "text/plain"}, body=p.read_bytes())

    async def api(route):
        req = route.request
        path = urllib.parse.urlparse(req.url).path
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        code, out = 404, {}
        if path == "/api/auth/me":
            code, out = 200, USER
        elif path == "/api/sync":
            code, out = 200, {"collections": {k: {"rev": v["rev"], "bytes": 1, "updated_at": "2026-12-23T10:00:00Z"} for k, v in docs.items()}}
        elif path == "/api/sync/backups" and req.method == "DELETE":
            slettet.append(1)
            for k in [k for k in docs if k.startswith("bak.")]:
                del docs[k]
            code, out = 200, {"slettet": 1}
        elif path.startswith("/api/sync/"):
            d = docs.setdefault(path.rsplit("/", 1)[1], {"rev": 0, "data": []})
            if req.method == "PUT":
                d["data"] = json.loads(req.post_data)["data"]
                d["rev"] += 1
            code, out = 200, d
        await route.fulfill(status=code, headers=h, body=json.dumps(out))

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await ctx.add_init_script(f"localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',{json.dumps(json.dumps(USER))});")
        await ctx.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
        await ctx.route(BASE + "**", serve)
        await ctx.route(API + "/**", api)
        minder = "import('./core.js').then((m) => m.state.memories.filter((x) => /^m\\d$/.test(x.id)).length === 6)"

        await page.goto(BASE + "index.html")
        await vent(page, minder, "minderne hentes", 60)                       # de gemte minder er hentet ned
        await vent(page, "!!JSON.parse(localStorage.getItem('jarvis_sync_meta') || '{}').last", "synkronisering færdig")
        await page.wait_for_timeout(1500)                                          # telefonens lager skrives
        # Lageret med data forsvinder, men synkroniseringens hukommelse (localStorage) bliver
        await page.goto(BASE + "manifest.webmanifest")
        assert await page.evaluate("!!localStorage.getItem('jarvis_sync_meta')")
        await page.evaluate("new Promise((r, x) => { const d = indexedDB.deleteDatabase('jarvis-lite'); d.onsuccess = r; d.onerror = x; d.onblocked = x; })")
        await page.goto(BASE + "index.html")
        await vent(page, "import('./sync.js').then((m) => !m.status.running && m.status.last > performance.timeOrigin)", "ny synkronisering færdig", 60)
        await vent(page, minder, "minderne hentes igen", 15)
        assert len(docs["memories"]["data"]) >= 6, docs["memories"]                  # intet er slettet på serveren
        print("OK tomt lager sletter intet")

        # Konto: gendan opgaverne fra kopien
        await page.evaluate("import('./account-ui.js').then((m) => { document.querySelector('main').innerHTML = '<div id=\"kt\"></div>'; return m.renderAccount(document.querySelector('#kt'), { go() {} }); })")
        await page.wait_for_selector("[data-bak=tasks]", timeout=20000)
        assert "Opgaver: 2" in await page.inner_text("#accBak")
        await page.evaluate("document.querySelector('[data-bak=tasks]').click()")
        await vent(page, "import('./core.js').then((m) => m.state.tasks.some((t) => t.id === 'gl2'))", "opgaverne gendannes")
        await page.wait_for_function("!document.querySelector('[data-bak=tasks]')", timeout=15000)
        # Slet kopierne helt (en ny, der mangler noget)
        docs["bak.bills"] = {"rev": 1, "data": [{"id": "b1"}]}
        await page.evaluate("import('./account-ui.js').then((m) => m.renderAccount(document.querySelector('#kt'), { go() {} }))")
        await page.wait_for_selector("[data-bakdel]", timeout=20000)
        page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
        await page.evaluate("document.querySelector('[data-bakdel]').click()")
        await page.wait_for_function("!document.querySelector('[data-bakdel]')", timeout=15000)
        assert slettet and not [k for k in docs if k.startswith("bak.")]
        assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        assert not errors, errors
        await browser.close()
    print("OK gendan og slet kopi")


asyncio.run(main())
