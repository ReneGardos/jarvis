"""Browsertest: siden "System" (telefon + computer).

Alt virker → "Alt virker" · hjerteslaget er gået i stå og chat-serveren er nede → ærlige fejl på de rigtige rækker,
resten vises stadig · "Tjek igen" spørger serverne igen.

Kør:  python lite/tests/system_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
AI = "https://jarvis-ai-steel-delta.vercel.app"

HEALTHY = {"version": "3.0.0-dev", "database": {"tone": "ok", "text": "Svarer"},
           "heartbeat": {"tone": "ok", "text": "Kørte for 6 min. siden", "at": "2026-12-11T15:54:00+00:00"},
           "jobs": {"tone": "ok", "text": "1 arbejder · 0 i kø · 4 færdige det seneste døgn", "working": 1, "queued": 0, "waiting": 1, "stale": 0, "failed_24h": 0, "done_24h": 4},
           "devices": {"tone": "ok", "text": "1 af 1 online (MacBook)", "online": 1, "total": 1}, "cloud_spent_month_dkk": 0}
SICK = {**HEALTHY, "heartbeat": {"tone": "bad", "text": "Sidste hjerteslag for 95 min. siden – baggrundsopgaver står stille", "at": "x"}}
PROV = lambda i: {"id": i, "name": i, "enabled": True, "pausedSeconds": 0, "cooling": [], "tiers": {"reasoning": ["m"]}}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"sys": HEALTHY, "ai_up": True, "asked": 0}
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}

    async def api(route):
        u = urlsplit(route.request.url)
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.path == "/api/health":
            return await route.fulfill(status=200, headers=h, body=json.dumps({"version": "3.0.0-dev", "database": True, "ollama": False, "qdrant": False}))
        if u.path == "/api/system/health":
            st["asked"] += 1
            return await route.fulfill(status=200, headers=h, body=json.dumps(st["sys"]))
        if u.path == "/api/jobs/live":
            return await route.fulfill(status=200, headers=h, body=json.dumps({"unchanged": True}))
        if u.path == "/api/bench" and route.request.method == "GET":
            return await route.fulfill(status=200, headers=h, body=json.dumps({"tasks": [], "runs": []}))
        if u.path == "/api/bench/run":
            st["bench"] = json.loads(route.request.post_data or "{}")
            run = {"at": "2026-12-12T19:30:00+00:00", "label": "", "summary": {"tasks": 2, "passed": 1, "success_rate": 0.5, "avg_seconds": 6.2,
                   "recovery_rate": None, "model_calls": 4, "cost_dkk": 0},
                   "results": [{"id": "code-read", "category": "kode", "ok": True, "seconds": 3.1, "attempts": 1, "status": "succeeded"},
                               {"id": "tool-time", "category": "værktøjsbrug", "ok": False, "note": "brugte ikke current_time", "status": "succeeded"}]}
            return await route.fulfill(status=200, headers=h, body=json.dumps(run))
        return await route.abort()

    async def ai(route):
        if not st["ai_up"]:
            return await route.abort()
        if urlsplit(route.request.url).path == "/api/models":
            return await route.fulfill(status=200, headers=h, body=json.dumps({"providers": [PROV("groq"), PROV("gemini")]}))
        return await route.abort()

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, AI)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.route(AI + "/**", ai)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    for _ in range(3):
        await page.evaluate("import('./app.js').then(m => m.go('system'))")
        try:
            await page.wait_for_selector("#sysCard", timeout=15000); break
        except Exception:
            pass
    await page.wait_for_function("document.querySelector('#sysHead')?.textContent === 'Alt virker'", timeout=20000)
    rows = await page.evaluate("[...document.querySelectorAll('.sys-row')].map(r => r.dataset.sys)")
    assert rows == ["app", "server", "db", "heartbeat", "jobs", "devices", "ai"], rows
    assert "Kørte for 6 min. siden" in await page.inner_text("[data-sys='heartbeat']")
    assert "1 venter på dit ja" in await page.inner_text("[data-sys='jobs']")
    assert "MacBook" in await page.inner_text("[data-sys='devices']")
    assert "2 af 2 udbydere klar" in await page.inner_text("[data-sys='ai']")
    # Benchmark (ejeren): kør en hurtig runde og se resultatet
    await page.wait_for_selector("#benchRun")
    assert "Ikke kørt endnu" in await page.inner_text("#benchCard")
    await page.click("#benchRun")
    await page.wait_for_function("document.querySelector('#benchSum')?.textContent.includes('1/2 bestået')", timeout=15000)
    bc = await page.inner_text("#benchCard")
    assert "50 %" in bc and "brugte ikke current_time" in bc and "0 kr." in bc, bc
    assert st.get("bench") == {}, st.get("bench")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"system-{name}.png"), full_page=True)
    # noget går galt → Tjek igen viser det på de rigtige rækker
    st["sys"], st["ai_up"] = SICK, False
    before = st["asked"]   # forsiden kan nå at have spurgt under opstarten – her tælles kun "Tjek igen"
    await page.click("#sysAgain")
    await page.wait_for_function("document.querySelector('#sysHead')?.textContent === 'Noget virker ikke'", timeout=20000)
    assert st["asked"] == before + 1, (before, st["asked"])
    hb = await page.inner_text("[data-sys='heartbeat']")
    assert "Virker ikke" in hb and "95 min." in hb and "hvert 15. minut" in hb, hb
    assert "Chat-serveren kan ikke nås" in await page.inner_text("[data-sys='ai']")
    assert "Virker" in await page.inner_text("[data-sys='db']")                     # resten vises stadig
    if SHOTS: await page.screenshot(path=str(SHOTS / f"system-{name}-fejl.png"), full_page=True)
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=15000)
    await page.wait_for_timeout(400)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await browser.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 860})


asyncio.run(main())
