"""Browsertest: Indstillinger → AI-hjerne → kortet "AI-modeller" (telefon og computer).

Ny gateway (GET /api/models): udbydere med status, hvilende modeller, 0 kr.-politik, ingen vandret scroll.
Gammel server uden /api/models (404): venlig besked, ingen fejl i appen.

Kør:  python lite/tests/aicenter_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
AI = "https://jarvis-ai-steel-delta.vercel.app"
API = "https://jarvis-backend-gilt-seven.vercel.app"
GROQ, GEM = "https://api.groq.com/openai/v1", "https://generativelanguage.googleapis.com/v1beta/openai"
BACK_MODELS = [{"provider": "openai_compatible", "model": "openai/gpt-oss-20b", "base_url": GROQ, "secret_name": "groq_api_key", "enabled": True, "available": True},
               {"provider": "openai_compatible", "model": "gemini-flash-latest", "base_url": GEM, "secret_name": "gemini_api_key", "enabled": False, "available": False},
               {"provider": "openai_compatible", "model": "mistral-small-latest", "base_url": "https://api.mistral.ai/v1", "secret_name": "mistral_api_key", "enabled": False, "available": False}]
BACK_USAGE = [{"provider": "openai_compatible", "model": "openai/gpt-oss-20b", "calls": 12, "tokens_in": 9000, "tokens_out": 3400, "cost_dkk": 0}]
TIERS = {"reasoning": ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"], "fast": ["openai/gpt-oss-20b"], "code": ["openai/gpt-oss-120b"], "vision": ["meta-llama/llama-4-scout-17b-16e-instruct"]}
STATE = {"checked": "2026-12-11", "policy": {"budgetDkk": 0, "allowPaid": False, "allowUnverified": False, "privateOnly": False},
         "order": ["groq", "gemini", "mistral", "cerebras"], "providers": [
    {"id": "groq", "label": "Groq", "class": "free", "configured": True, "enabled": True, "reason": "", "trains": False, "json": True, "vision": True,
     "tiers": TIERS, "cooling": [{"model": "openai/gpt-oss-120b", "seconds": 5400}], "pausedSeconds": 0},
    {"id": "gemini", "label": "Google Gemini", "class": "free", "configured": True, "enabled": True, "reason": "", "trains": True, "json": True, "vision": True,
     "tiers": {"reasoning": ["gemini-flash-latest"], "fast": ["gemini-flash-lite-latest"], "code": ["gemini-flash-latest"], "vision": ["gemini-flash-latest"]}, "cooling": [], "pausedSeconds": 0},
    {"id": "mistral", "label": "Mistral", "class": "free", "configured": False, "enabled": False, "reason": "ingen nøgle", "trains": True, "json": True, "vision": False,
     "tiers": {"reasoning": ["mistral-medium-latest"], "fast": ["mistral-small-latest"], "code": ["codestral-latest"], "vision": []}, "cooling": [], "pausedSeconds": 0},
    {"id": "cerebras", "label": "Cerebras", "class": "unverified", "configured": True, "enabled": False, "reason": "gratis-status er ikke bekræftet", "trains": False, "json": True, "vision": False,
     "tiers": {"reasoning": ["gpt-oss-120b"], "fast": ["gpt-oss-120b"], "code": ["gpt-oss-120b"], "vision": []}, "cooling": [], "pausedSeconds": 0}]}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport, old=False):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors, asked = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def ai(route):
        asked.append(route.request.url)
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        if old:
            return await route.fulfill(status=404, headers=h, body="{}")
        await route.fulfill(status=200, headers=h, body=json.dumps(STATE))

    async def back(route):
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        u = route.request.url.split("?")[0]
        if u == API + "/api/models":
            return await route.fulfill(status=200, headers=h, body=json.dumps({"models": BACK_MODELS}))
        if u == API + "/api/models/usage":
            return await route.fulfill(status=200, headers=h, body=json.dumps(BACK_USAGE))
        if u.startswith(API + "/api/sync"):
            return await route.abort()
        return await route.fulfill(status=200, headers=h, body="{}")

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, AI, API)) else r.fallback())
    await page.route(API + "/**", back)
    await page.route(BASE + "**", serve)
    await page.route(AI + "/**", lambda r: ai(r) if r.request.url == AI + "/api/models" else r.abort())   # aldrig den rigtige server
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    for i in range(3):                                   # forsiden kan blive tegnet færdig lige efter start – så åbn igen
        await page.evaluate("import('./app.js').then(m => m.go('more'))")
        await page.wait_for_selector(".set-row[data-set=ai]", timeout=30000)
        await page.wait_for_timeout(1000)
        if await page.locator(".set-row[data-set=ai]").count(): break
    await page.click(".set-row[data-set=ai]")
    await page.wait_for_selector(".set-sec[data-sec=ai]:not([hidden]) #aiCenter")
    if old:
        await page.wait_for_selector("#aiCenter .own-state.bad")
        assert "ikke opdateret" in await page.inner_text("#aiCenter")
        assert await page.locator("#aiCenterReload").count() == 1
    else:
        await page.wait_for_selector("#aiCenter .ai-row[data-provider=groq]")
        assert asked and asked[0] == AI + "/api/models"
        txt = await page.inner_text("#aiCenter")
        assert "2 udbydere klar" in txt and "Jarvis skifter selv" in txt, txt
        assert "0 kr.-politik" in txt and "2026-12-11" in txt
        assert await page.get_attribute(".ai-row[data-provider=groq]", "data-tone") == "ok"
        assert "1 model hviler" in await page.inner_text(".ai-row[data-provider=groq]")
        assert "træning" in await page.inner_text(".ai-row[data-provider=gemini]")
        assert "Ikke sat op" in await page.inner_text(".ai-row[data-provider=mistral]")
        assert "ikke bekræftet" in await page.inner_text(".ai-row[data-provider=cerebras]")
        # Agenterne på serveren: hvem har nøgle, og hvad er brugt – uden at nøglen selv vises
        await page.wait_for_selector("#aiAgents")
        assert await page.get_attribute("#aiAgents .ai-row[data-key=groq_api_key]", "data-tone") == "ok"
        assert "Ikke sat op" in await page.inner_text("#aiAgents .ai-row[data-key=gemini_api_key]")
        assert "GEMINI_API_KEY" in await page.inner_text("#aiAgents .ai-row[data-key=gemini_api_key]")
        assert "12 kald" in await page.inner_text("#aiAgents") and "12.400 tokens" in await page.inner_text("#aiAgents")
        await page.click("#aiCenter .ai-route summary")
        route_txt = await page.inner_text("#aiCenter .ai-route")
        assert "Groq · qwen/qwen3.8-27b" in route_txt, route_txt          # 120b hviler → næste model står forrest
        assert "Google Gemini · gemini-flash-latest" in route_txt         # kode: Groqs kodemodel hviler → næste udbyder
        n = len(asked)
        await page.click("#aiCenterReload")
        await page.wait_for_selector("#aiCenter .ai-row[data-provider=groq]")
        assert len(asked) == n + 1
        h = await page.evaluate("Math.min(...[...document.querySelectorAll('#aiCenter .ai-row')].map(e => e.getBoundingClientRect().height))")
        assert h >= 44, h                                                  # store nok til en finger
    if SHOTS: await page.locator("#aiCenter").screenshot(path=str(SHOTS / f"aicenter-{name}.png"))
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
        await run(p, "telefon-gammel-server", {"width": 390, "height": 844}, old=True)


asyncio.run(main())
