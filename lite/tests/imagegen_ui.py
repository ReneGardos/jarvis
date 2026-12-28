"""Browsertest: gratis billeder i chatten og på Billeder-siden (Playwright). Appen serveres fra disken, chat-AI'en,
Cloudflare-endpointet, AI Horde, Pollinations og Puter er falske – testen bruger intet netværk.

Kør:  python lite/tests/imagegen_ui.py [mappe-til-skærmbilleder]
Tjekker: "lav et billede af …" → chatten laver billedet selv (ingen Udfør-knap, Cloudflare) og viser det med Gem/Redigér,
Cloudflare ikke sat op → AI Horde, Redigér åbner billedet i Billeder, Billeder-siden laver og redigerer gratis (Horde img2img),
og "Forbind Puter" → Nano Banana laver og redigerer.
"""
import asyncio, base64, io, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
CORS = {"access-control-allow-origin": "*"}


def jpeg():
    try:
        from PIL import Image, ImageDraw
        im = Image.new("RGB", (1024, 576), (96, 120, 150)); d = ImageDraw.Draw(im)
        d.rectangle([0, 380, 1024, 576], fill=(70, 90, 60)); d.ellipse([420, 120, 600, 300], fill=(240, 200, 90))
        b = io.BytesIO(); im.save(b, "JPEG", quality=90); return b.getvalue()
    except ImportError:   # lille gyldig JPEG (CI har ikke Pillow)
        return base64.b64decode("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==") + b"\0" * 4000   # fyld, så den ikke ligner et tomt svar


IMG = jpeg()


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, service_workers="block", accept_downloads=True,
                                        user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile")
        await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
        page = await ctx.new_page()
        errors, seen = [], {"poll": 0, "horde": [], "fail_poll": False, "chat_help": "", "cf": 0, "cf_on": True}
        page.on("pageerror", lambda e: errors.append(str(e)))
        logs = []
        page.on("console", lambda m: logs.append(m.type + ": " + m.text))

        async def chat(route):
            body = json.loads(route.request.post_data or "{}")
            h = {"content-type": "text/event-stream", **CORS}
            if body.get("json"):
                return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
            txt = json.dumps(body, ensure_ascii=False)
            if body.get("tier") == "fast" and body.get("max_tokens", 0) <= 60:
                return await route.fulfill(status=200, headers=h, body=sse([{"text": "Billede"}]))
            if "photorealistic image model" in txt:          # fotoprompt fra Billeder-siden
                return await route.fulfill(status=200, headers=h, body=sse([{"text": "A photorealistic photo of a red Danish barn at sunset, 35mm"}]))
            if body.get("tier") == "fast":
                return await route.fulfill(status=200, headers=h, body=sse([{"text": "- ok"}]))
            seen["chat_help"] = txt
            ans = ('Jeg laver billedet nu.\n\n```json\n{"tool":"image_make","prompt":"Photorealistic photo of a golden retriever on a Danish beach at sunset, 35mm, f/2.8","format":"16:9"}\n```')
            await route.fulfill(status=200, headers=h, body=sse([{"text": ans}, {"done": {"finish": "stop"}}]))

        async def poll(route):
            seen["poll"] += 1
            if seen["fail_poll"]:
                return await route.fulfill(status=402, headers=CORS, body="")
            await route.fulfill(status=200, headers={"content-type": "image/jpeg", **CORS}, body=IMG)

        async def horde(route):
            u = route.request.url
            if u.endswith("/generate/async"):
                seen["horde"].append(json.loads(route.request.post_data)); b = {"id": "h1"}
            elif "/generate/check/" in u:
                b = {"done": True}
            else:
                b = {"done": True, "generations": [{"img": "https://r2.horde.test/h1.webp", "model": "Juggernaut XL"}]}
            await route.fulfill(status=200, headers={"content-type": "application/json", **CORS}, body=json.dumps(b))

        async def cf(route):
            seen["cf"] += 1
            if not seen["cf_on"]:
                return await route.fulfill(status=501, headers={"content-type": "application/json", **CORS}, body='{"error":"not_configured"}')
            b = {"images": ["data:image/jpeg;base64," + base64.b64encode(IMG).decode()], "model": "flux-1-schnell"}
            await route.fulfill(status=200, headers={"content-type": "application/json", **CORS}, body=json.dumps(b))

        async def r2(route):
            await route.fulfill(status=200, headers={"content-type": "image/jpeg", **CORS}, body=IMG)

        ok_hosts = (BASE, "/api/chat", "/api/image-free", "image.pollinations.ai", "aihorde.net", "r2.horde.test")
        await page.route("**/*", lambda r: r.fallback() if any(h in r.request.url for h in ok_hosts) else r.abort())
        await page.route(BASE + "**", serve)
        await page.route("**/api/chat", chat)
        await page.route("https://image.pollinations.ai/**", poll)
        await page.route("**/api/image-free", cf)
        await page.route("https://aihorde.net/**", horde)
        await page.route("https://r2.horde.test/**", r2)
        await page.goto(BASE + "index.html")
        await page.wait_for_selector("[data-tab=chat]")
        await page.wait_for_selector("#view > *")
        await page.wait_for_timeout(800)
        for attempt in range(6):
            await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
            try:
                await page.wait_for_selector("#composer #fnBtn", timeout=5000); break
            except Exception:
                if attempt == 5: raise

        # 1) Chatten laver selv et billede – uden Udfør-knap – og viser det
        await page.fill("#input", "Lav et realistisk billede af en golden retriever på stranden ved solnedgang")
        await page.evaluate("document.querySelector('#composer').requestSubmit()")
        await page.wait_for_selector("#chat img.gen-img", timeout=20000)
        assert 'image_make' in seen["chat_help"] and 'prompt' in seen["chat_help"], "værktøjet image_make blev ikke vist for AI'en"
        assert seen["cf"] == 1 and seen["poll"] == 0, seen
        assert await page.query_selector("#chat [data-gal-save]") and await page.query_selector("#chat [data-gal-edit]")
        res = await page.inner_text("#chat .ctl-res")
        assert "Cloudflare" in res and "Færdigt" in res and "Puter" in res, res
        if SHOTS: await page.screenshot(path=str(SHOTS / "1-chat-billede.png"))

        # 2) Cloudflare ikke sat op (501) → AI Horde overtager (Pollinations kun som sidste udvej)
        seen["cf_on"] = False
        await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)
        await page.fill("#input", "Lav et foto af en anden hund")
        await page.evaluate("document.querySelector('#composer').requestSubmit()")
        await page.wait_for_function("document.querySelectorAll('#chat img.gen-img').length >= 2", timeout=40000)
        assert seen["horde"] and seen["horde"][0]["models"][0] == "Juggernaut XL", seen["horde"]
        assert "AI Horde" in (await page.inner_text("#chat")), "kilden AI Horde vises ikke"
        assert seen["poll"] == 0, "Pollinations må kun bruges som sidste udvej"

        # 3) Redigér åbner billedet i Billeder
        await page.locator("#chat [data-gal-edit]").last.click()
        try:
            await page.wait_for_selector("#ieCanvas", timeout=10000)
        except Exception:
            if SHOTS: await page.screenshot(path=str(SHOTS / "fejl-redigér.png"))
            print("URL/hash:", page.url, "errors:", errors, "toast:", await page.evaluate("[...document.querySelectorAll('.toast,#toast')].map(t=>t.textContent).join('|')"))
            print("\n".join(l for l in logs if "error" in l.lower())[:2000])
            raise
        info = await page.inner_text("#ieInfo")
        assert "×" in info, info
        if SHOTS: await page.screenshot(path=str(SHOTS / "2-billeder.png"))

        # 4) Billeder-siden: nyt billede (fotoprompt fra AI'en) og gratis AI-redigering (img2img hos Horde)
        n_h, n_cf = len(seen["horde"]), seen["cf"]
        await page.evaluate("document.querySelector('.ie-ai').open = true")
        assert await page.query_selector("#iePuterOn"), "knappen Forbind Puter mangler"
        await page.fill("#ieGenIn", "rød lade ved solnedgang")
        await page.evaluate("document.querySelector('#ieAIOut').textContent = ''")
        await page.click("#ieAINew")
        await page.wait_for_function("document.querySelector('#ieAIOut')?.textContent.includes('✓')", timeout=30000)
        assert len(seen["horde"]) == n_h + 1 and seen["cf"] == n_cf, ("Cloudflare skal huskes som 'ikke sat op'", seen["cf"], n_cf)
        n_h = len(seen["horde"])
        await page.fill("#ieGenIn", "gør himlen mere orange")
        await page.evaluate("document.querySelector('#ieAIOut').textContent = ''")
        await page.click("#ieAIEdit")
        await page.wait_for_function("document.querySelector('#ieAIOut')?.textContent.includes('Horde') && document.querySelector('#ieAIOut')?.textContent.includes('✓')", timeout=40000)
        assert len(seen["horde"]) == n_h + 1, "redigeringen gik ikke til AI Horde"
        last = seen["horde"][-1]
        assert last.get("source_processing") == "img2img" and len(last.get("source_image", "")) > 100, {k: (v if k != "source_image" else len(v)) for k, v in last.items()}
        assert await page.query_selector("#ieAIBack"), "Forrige version mangler"
        if SHOTS: await page.screenshot(path=str(SHOTS / "3-redigeret.png"), full_page=True)

        # 5) Forbind Puter → Nano Banana laver og redigerer (falsk Puter i siden)
        await page.evaluate("""() => { let signed = false; window.puter = {
            auth: { isSignedIn: async () => signed, signIn: async () => { signed = true; }, signOut: async () => { signed = false; } },
            ai: { txt2img: async (p, o) => { (window.__puter ||= []).push(o); const c = document.createElement('canvas'); c.width = 64; c.height = 64;
                  const g = c.getContext('2d'); g.fillStyle = '#d4af37'; g.fillRect(0, 0, 64, 64); const i = new Image(); i.src = c.toDataURL('image/png'); return i; } } }; }""")
        await page.evaluate("document.querySelector('.ie-ai').open = true")
        await page.click("#iePuterOn")
        await page.wait_for_selector("#iePuterOff", timeout=10000)
        n_h, n_cf = len(seen["horde"]), seen["cf"]
        await page.evaluate("document.querySelector('.ie-ai').open = true")
        await page.fill("#ieGenIn", "hvidt hus ved havet")
        await page.evaluate("document.querySelector('#ieAIOut').textContent = ''")
        await page.click("#ieAINew")
        await page.wait_for_function("document.querySelector('#ieAIOut')?.textContent.includes('✓') && document.querySelector('#ieAIOut')?.textContent.includes('Nano Banana')", timeout=20000)
        await page.evaluate("document.querySelector('.ie-ai').open = true")
        await page.fill("#ieGenIn", "gør himlen lilla")
        await page.evaluate("document.querySelector('#ieAIOut').textContent = ''")
        await page.click("#ieAIEdit")
        try:
            await page.wait_for_function("(window.__puter || []).length >= 2 && document.querySelector('#ieAIOut')?.textContent.includes('✓')", timeout=20000)
        except Exception:
            print("AIOut:", await page.inner_text("#ieAIOut"), "puter:", await page.evaluate("(window.__puter||[]).length"), errors)
            raise
        opts = await page.evaluate("window.__puter")
        assert opts[0]["model"] and "input_image" not in opts[0] and len(opts[1].get("input_image", "")) > 100, opts
        assert len(seen["horde"]) == n_h and seen["cf"] == n_cf, "med Puter forbundet må de andre ikke kaldes"
        assert await page.evaluate("localStorage.getItem('jarvis_puter')") == "1"
        if SHOTS: await page.screenshot(path=str(SHOTS / "4-nano-banana.png"), full_page=True)

        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print("OK: gratis billeder i chat og Billeder (Cloudflare, Horde-reserve, redigering, Nano Banana via Puter)")
        await browser.close()

asyncio.run(main())
