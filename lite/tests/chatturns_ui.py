"""Browsertest: chat på serveren ("server først").

1) En besked får et request-id og meldes til serveren, FØR AI'en kaldes; det færdige svar meldes bagefter (status done).
2) Et svar, der blev afbrudt på en anden enhed (serveren har mere tekst), dukker op ved næste start med "Fortsæt".
3) Er serveren nede, virker chatten som før.

Kør:  python lite/tests/chatturns_ui.py
"""
import asyncio, json, mimetypes, pathlib
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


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
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        log, turns, st = [], {}, {"down": False, "open": []}
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}

        async def chat(route):
            body = json.loads(route.request.post_data or "{}")
            hh = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
            if body.get("json"):
                return await route.fulfill(status=200, headers=hh, body=sse([{"text": '{"memories":[]}'}]))
            if body.get("tier") == "fast":
                return await route.fulfill(status=200, headers=hh, body=sse([{"text": "Tilbud"}]))
            log.append("ai")
            await route.fulfill(status=200, headers=hh, body=sse([{"text": "Her er tilbuddet på 12.500 kr."}, {"done": {"finish": "stop"}}]))

        async def api(route):
            req = route.request
            if req.method == "OPTIONS":
                return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
            u = urlsplit(req.url).path
            if u.startswith("/api/chat/turns"):
                if st["down"]:
                    return await route.abort()
                if u == "/api/chat/turns/open":
                    return await route.fulfill(status=200, headers=h, body=json.dumps(st["open"]))
                if req.method == "POST":
                    bd = json.loads(req.post_data or "{}")
                    log.append("turn:start"); turns[bd["request_id"]] = {**bd, "status": "pending", "answer": ""}
                    return await route.fulfill(status=200, headers=h, body=json.dumps(turns[bd["request_id"]]))
                if req.method == "PATCH":
                    rid = u.rsplit("/", 1)[1]; bd = json.loads(req.post_data or "{}")
                    log.append("turn:" + bd.get("status", "progress")); turns[rid].update(bd)
                    return await route.fulfill(status=200, headers=h, body=json.dumps(turns[rid]))
            if u in ("/api/auth/me", "/api/me"):
                return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "r@x", "role": "super_admin"}))
            if u.startswith("/api/sync"):
                return await route.abort()
            if u in ("/api/jobs", "/api/agent-registry", "/api/custom-agents") or "registry" in u:
                return await route.fulfill(status=200, headers=h, body="[]")
            return await route.fulfill(status=200, headers=h, body=json.dumps({"items": []}))

        await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) and "/api/chat" not in r.request.url else r.fallback())
        await page.route(BASE + "**", serve)
        await page.route(API + "/**", api)
        await page.route("**/api/chat", chat)

        async def open_chat():
            await page.wait_for_selector("[data-tab=chat]")
            await page.wait_for_selector("#view > *")
            await page.wait_for_timeout(800)
            for attempt in range(6):
                await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
                try:
                    await page.wait_for_selector("#composer #fnBtn", timeout=5000)
                    return
                except Exception:
                    if attempt == 5:
                        raise

        await page.goto(BASE + "index.html")
        await open_chat()

        # 1) besked → serveren før AI'en → færdigt svar meldt
        await page.fill("#input", "Lav et tilbud på badeværelset")
        await page.click("#sendBtn")
        await page.wait_for_function("document.querySelector('#chat').innerText.includes('12.500 kr.')", timeout=20000)
        for _ in range(40):
            if "turn:done" in log:
                break
            await page.wait_for_timeout(100)
        assert "turn:start" in log and "ai" in log and log.index("turn:start") < log.index("ai"), log
        assert "turn:done" in log, log
        (rid, t), = [(k, v) for k, v in turns.items()]
        assert t["text"] == "Lav et tilbud på badeværelset" and t["answer"] == "Her er tilbuddet på 12.500 kr." and t["status"] == "done", t
        conv = await page.evaluate("import('./core.js').then(c => { const cv = c.state.conversations.find(x => x.id === c.state.settings.currentConv); return cv })")
        assert any(m.get("rid") == rid for m in conv["messages"] if m["role"] == "user"), conv["messages"]

        # 2) samme besked blev afbrudt på en anden enhed – serveren har mere tekst end denne enhed
        cid = conv["id"]
        await page.evaluate(f"""import('./core.js').then(c => {{ const cv = c.state.conversations.find(x => x.id === '{cid}');
            cv.messages.push({{role:'user', content:'Og en tidsplan?', ts: Date.now(), rid:'r-anden-enhed-0001'}},
                             {{role:'assistant', content:'', ts: Date.now(), done:true, error:{{msg:'Svaret blev afbrudt, før det nåede frem.', code:'interrupted'}}}});
            c.save('conversations'); }})""")
        await page.wait_for_timeout(600)
        st["open"] = [{"request_id": "r-anden-enhed-0001", "conv_id": cid, "status": "streaming", "answer": "Uge 1: nedrivning. Uge 2: rør og",
                       "updated_at": "2026-01-01T10:00:00Z"}]
        await page.reload()
        await open_chat()
        await page.wait_for_function("document.querySelector('#chat').innerText.includes('Uge 2: rør og')", timeout=20000)
        assert await page.locator(".msg.bot [data-continue]").count() >= 1

        # 3) serveren nede → chatten svarer stadig
        st["down"] = True
        await page.fill("#input", "Tak")
        await page.click("#sendBtn")
        await page.wait_for_function("document.querySelectorAll('#chat .msg.bot').length >= 3 && !document.querySelector('.msg.bot.live')", timeout=20000)
        await b.close()
        assert not errors, errors
        print("OK chat på serveren")

asyncio.run(main())
