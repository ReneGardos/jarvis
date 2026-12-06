"""Browsertest af preview-motoren i service workeren (Playwright + rigtig service worker på localhost).

Kør:  python lite/tests/preview_sw.py
Appen serveres fra disken på en lokal server. Anmodninger til raw.githubusercontent.com (grenens filer) besvares
af testen med en ændret version af appen. Tjekker: preview-iframen får grenens filer (også moduler), flaget
__JARVIS_PREVIEW__ sættes, preview'et har sin egen kopi af dataene, server-handlinger er spærret, og den rigtige
app er urørt.
"""
import asyncio, functools, http.server, os, pathlib, threading

os.environ.setdefault("PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS", "1")
from playwright.async_api import async_playwright  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHA = "abcdef1234567"


class Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript"}

    def log_message(self, *a):
        pass


def start_server():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT.parent)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


async def main():
    srv = start_server()
    base = f"http://localhost:{srv.server_port}/lite/"
    raw_hits = []

    async def raw(route):
        url = route.request.url
        prefix = f"https://raw.githubusercontent.com/ReneGardos/jarvis/{SHA}/lite/"
        if not url.startswith(prefix):
            return await route.fulfill(status=404, body="nej")
        rel = url[len(prefix):]
        raw_hits.append(rel)
        f = ROOT / rel
        if not f.is_file():
            return await route.fulfill(status=404, body="")
        body = f.read_bytes()
        if rel == "dashboard.js":     # grenens "ændring": en markør på forsiden
            body = body.replace(b"export function renderDashboard(mount, { go }) {",
                                b"export function renderDashboard(mount, { go }) { setTimeout(() => document.body.insertAdjacentHTML('beforeend', '<div id=grenmarkoer>GREN</div>'), 0);", 1)
            assert b"grenmarkoer" in body, "markøren blev ikke sat ind – renderDashboard har skiftet signatur"
        await route.fulfill(status=200, body=body, headers={"content-type": "text/plain", "access-control-allow-origin": "*"})

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(viewport={"width": 1280, "height": 900})
        await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({role:'super_admin',email:'r@x'}));")
        await ctx.route("https://raw.githubusercontent.com/**", raw)
        await ctx.route("https://jarvis-backend-gilt-seven.vercel.app/**", lambda r: r.fulfill(status=200, body="{}", headers={"content-type": "application/json", "access-control-allow-origin": "*"}))
        await ctx.route(lambda u: not u.startswith(("http://localhost", "https://raw.githubusercontent.com", "https://jarvis-backend")), lambda r: r.abort())
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        await page.goto(base + "index.html")
        # første besøg: service workeren installeres; genindlæs, så den styrer siden (som når appen opdateres)
        await page.evaluate("navigator.serviceWorker.ready")
        await page.reload()
        await page.wait_for_function("!!navigator.serviceWorker.controller", timeout=20000)
        # rigtige data i hoveddatabasen
        await page.evaluate("""new Promise((res) => { const r = indexedDB.open('jarvis-lite', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('kv');
          r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put([{id:'t1', title:'Rigtig opgave'}], 'tasks'); t.oncomplete = () => res(); }; })""")

        await page.goto(base + "index.html?v=dev#dev")
        await page.wait_for_selector("#dvFrame", state="attached", timeout=20000)
        # åbn grenens preview direkte (som når en session har en ændring)
        await page.evaluate(f"document.querySelector('#dvFrame').src = './__preview__/ReneGardos/jarvis/{SHA}/index.html#home'")
        fr = page.frame_locator("#dvFrame")
        await fr.locator("#grenmarkoer").wait_for(timeout=30000)
        frame = next(f for f in page.frames if "__preview__" in f.url)
        assert await frame.evaluate("self.__JARVIS_PREVIEW__") == SHA
        assert "index.html" in raw_hits and "app.js" in raw_hits and "core.js" in raw_hits, raw_hits[:10]
        assert await frame.evaluate("document.documentElement.dataset.preview") == SHA
        # preview'et har en kopi af de rigtige data – og ændringer dér rører ikke originalen
        tasks = await frame.evaluate("""new Promise((res) => { const r = indexedDB.open('jarvis-lite-preview', 1);
          r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('tasks'); g.onsuccess = () => res(g.result); }; })""")
        assert tasks and tasks[0]["title"] == "Rigtig opgave", tasks
        await frame.evaluate("""new Promise((res) => { const r = indexedDB.open('jarvis-lite-preview', 1);
          r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put([], 'tasks'); t.oncomplete = () => res(); }; })""")
        orig = await page.evaluate("""new Promise((res) => { const r = indexedDB.open('jarvis-lite', 1);
          r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('tasks'); g.onsuccess = () => res(g.result); }; })""")
        assert orig[0]["title"] == "Rigtig opgave", orig
        # server-handlinger er spærret i preview'et
        blocked = await frame.evaluate("import('./account.js').then((A) => A.api('/api/mail/send', { method: 'POST', body: {} }).then(() => 'sendt', (e) => e.message))")
        assert "Preview" in blocked, blocked
        # alle appens moduler kom fra grenen (ikke fra browserens hukommelse af den rigtige app)
        names = await frame.evaluate("performance.getEntriesByType('resource').filter(e => e.name.includes('/__preview__/') && e.name.endsWith('.js')).map(e => e.name.split('/').pop())")
        got = {h.split("/")[-1] for h in raw_hits}
        assert "dashboard.js" in got and len(names) > 30 and set(names) <= got, (names, raw_hits)
        # den rigtige app har ingen markør
        assert await page.locator("#grenmarkoer").count() == 0
        assert not [e for e in errors if "grenmarkoer" not in e], errors
        await browser.close()
    srv.shutdown()
    print(f"preview: OK ({len(raw_hits)} filer hentet fra grenen)")


asyncio.run(main())
