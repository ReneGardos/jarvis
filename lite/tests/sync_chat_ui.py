"""Browsertest: samtaler fra en anden enhed dukker op i chatten med det samme (iPad).

1) Du står i en samtale på iPad'en. Telefonen har skrevet videre i samme samtale og startet en ny.
   Efter synkroniseringen står telefonens beskeder i chatten (nederst, ved sidste svar), og den nye samtale
   står i samtalemenuen – uden at man skal gå ud og ind af chatten.
2) Du åbner appen igen i en tom "Ny samtale": så åbner den samtale, du sidst skrev i (også på telefonen), ved sidste svar.
3) Trykker du selv på "Ny samtale", bliver du der – synkroniseringen hopper ikke væk fra den.

Kør:  python lite/tests/sync_chat_ui.py
"""
import asyncio, json, mimetypes, os, pathlib, time
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
IPAD_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15"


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
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx = await b.new_context(viewport={"width": 1024, "height": 1366}, has_touch=True, user_agent=IPAD_UA, service_workers="block")
        await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        server = {}            # samling -> {"rev": n, "data": [...]}
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}

        async def chat(route):
            body = json.loads(route.request.post_data or "{}")
            hh = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
            if body.get("json"):
                return await route.fulfill(status=200, headers=hh, body=sse([{"text": '{"memories":[]}'}]))
            if body.get("tier") == "fast":
                return await route.fulfill(status=200, headers=hh, body=sse([{"text": "Tagrenovering"}]))
            await route.fulfill(status=200, headers=hh, body=sse([{"text": "Svar på iPad'en om taget."}, {"done": {"finish": "stop"}}]))

        async def api(route):
            req = route.request
            if req.method == "OPTIONS":
                return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
            u = urlsplit(req.url).path
            if u in ("/api/auth/me", "/api/me"):
                return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "r@x", "role": "super_admin"}))
            if u.startswith("/api/sync/"):
                name = u.rsplit("/", 1)[1]
                doc = server.setdefault(name, {"rev": 0, "data": []})
                if req.method == "PUT":
                    bd = json.loads(req.post_data or "{}")
                    if bd.get("base_rev") != doc["rev"]:
                        return await route.fulfill(status=409, headers=h, body=json.dumps(doc))
                    doc["rev"] += 1; doc["data"] = bd.get("data") or []
                    return await route.fulfill(status=200, headers=h, body=json.dumps({"rev": doc["rev"]}))
                return await route.fulfill(status=200, headers=h, body=json.dumps(doc))
            if u.startswith("/api/chat/turns"):
                return await route.abort()
            if u in ("/api/jobs", "/api/agent-registry", "/api/custom-agents") or "registry" in u:
                return await route.fulfill(status=200, headers=h, body="[]")
            return await route.fulfill(status=200, headers=h, body=json.dumps({"items": []}))

        await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) and "/api/chat" not in r.request.url else r.fallback())
        await page.route(BASE + "**", serve)
        await page.route(API + "/**", api)
        await page.route("**/api/chat", chat)

        async def to_chat():
            await page.wait_for_selector("#view > *", timeout=20000)
            await page.wait_for_timeout(800)
            await page.evaluate("import('./app.js').then((m) => m.go('chat'))")
            await page.wait_for_selector("#input", timeout=10000)

        async def sync(opened=False):
            await page.evaluate(f"import('./app.js').then((m) => m.syncNow({{ opened: {'true' if opened else 'false'} }}))")
            await page.wait_for_timeout(1200)

        async def at_bottom():
            return await page.evaluate("""(() => { const se = document.scrollingElement; const box = document.querySelector('#composer .composer-box').getBoundingClientRect();
                const msgs = [...document.querySelectorAll('#chat .msg')]; const last = msgs[msgs.length - 1]?.getBoundingClientRect();
                return { gap: Math.round(se.scrollHeight - (se.scrollTop + innerHeight)), lastBottom: last ? Math.round(last.bottom) : null, boxTop: Math.round(box.top) }; })()""")

        await page.goto(BASE + "index.html")
        await to_chat()
        await sync()

        # --- iPad'en starter en samtale ---
        await page.fill("#input", "Hvad koster et nyt tag?")
        await page.click("#sendBtn")
        await page.wait_for_function("document.querySelector('#chat')?.innerText.includes('Svar på iPad')", timeout=15000)
        await page.wait_for_selector("#sendBtn:not(.stop)", timeout=15000)
        await page.wait_for_timeout(1500)
        await sync()                                           # (ellers sker det af sig selv få sekunder efter)
        convs = server.get("conversations", {}).get("data", [])
        assert len(convs) == 1 and len(convs[0]["messages"]) == 2, convs
        cid = convs[0]["id"]

        # --- telefonen skriver videre i samme samtale og starter en ny ---
        now = int(time.time() * 1000)
        lang = "\n\n".join(f"Afsnit {i}: tagpap, undertag, lægter og afslutning ved tagfoden." for i in range(14))
        a = dict(convs[0]); a["messages"] = convs[0]["messages"] + [
            {"role": "user", "content": "Og med tagpap? (skrevet på telefonen)", "ts": now - 20000},
            {"role": "assistant", "content": lang + "\n\nSIDSTE SVAR FRA TELEFONEN", "ts": now - 19000}]
        nyB = {"id": "phoneconvb", "title": "Carport fra telefonen", "messages": [
            {"role": "user", "content": "Hvor bred skal en carport være?", "ts": now - 60000},
            {"role": "assistant", "content": "Mindst 3 meter.", "ts": now - 59000}], "createdAt": now - 61000}
        server["conversations"] = {"rev": server["conversations"]["rev"] + 1, "data": [nyB, a]}
        await sync()
        txt = await page.inner_text("#chat")
        assert "SIDSTE SVAR FRA TELEFONEN" in txt and "Svar på iPad" in txt, "telefonens beskeder skal stå i chatten med det samme"
        await page.wait_for_timeout(600)
        g = await at_bottom()
        print("efter synkronisering:", g)
        assert g["gap"] <= 4 and g["lastBottom"] <= g["boxTop"] + 2, f"chatten skal stå ved sidste svar: {g}"
        await page.evaluate("document.getElementById('histBtn')?.click()")
        await page.wait_for_selector("#drawer:not(.hidden)", timeout=5000)
        assert "Carport fra telefonen" in await page.inner_text("#drawer"), "telefonens nye samtale skal stå i menuen"
        assert "Delt med dine enheder" in await page.inner_text("#drawer"), "menuen skal vise, at samtalerne deles"
        await page.keyboard.press("Escape")
        await page.evaluate("document.getElementById('scrim')?.click()")

        # sender man fra iPad'en bagefter, kommer beskeden i den rigtige (synkroniserede) samtale
        await page.fill("#input", "Tak!")
        await page.click("#sendBtn")
        await page.wait_for_selector("#sendBtn:not(.stop)", timeout=15000)
        await page.wait_for_timeout(1500)
        await sync()
        srv = {c["id"]: c for c in server["conversations"]["data"]}
        assert len(srv[cid]["messages"]) == 6, [m["content"][:30] for m in srv[cid]["messages"]]
        assert "Carport fra telefonen" in [c.get("title") for c in srv.values()]

        # --- 3) selv trykket "Ny samtale": synkroniseringen hopper ikke væk ---
        await page.evaluate("document.getElementById('histBtn')?.click()")
        await page.wait_for_selector("#drawer:not(.hidden)", timeout=5000)
        await page.click("#drawer >> text=Ny samtale")
        await page.wait_for_timeout(800)
        await sync(opened=True)
        assert "Tak!" not in await page.inner_text("#chat"), "du skal blive i den nye samtale, du selv åbnede"

        # --- 2) appen åbnes igen i den tomme samtale, telefonen har skrevet senest ---
        now = int(time.time() * 1000)
        nyC = {"id": "phoneconvc", "title": "Terrasse", "createdAt": now - 5000, "messages": [
            {"role": "user", "content": "Hvor mange brædder til 20 m² terrasse?", "ts": now - 4000},
            {"role": "assistant", "content": lang + "\n\nSENESTE PÅ TELEFONEN", "ts": now - 3000}]}
        server["conversations"] = {"rev": server["conversations"]["rev"] + 1, "data": [nyC] + server["conversations"]["data"]}
        await page.reload()
        await to_chat()
        await page.wait_for_function("document.querySelector('#chat')?.innerText.includes('SENESTE PÅ TELEFONEN')", timeout=10000)
        await page.wait_for_timeout(2600)
        g = await at_bottom()
        print("åbnet igen:", g)
        assert g["gap"] <= 4 and g["lastBottom"] <= g["boxTop"] + 2, f"skal åbne ved sidste svar: {g}"

        # --- 4) Bordet og tegningerne fra telefonen følger også med ---
        server["bord"] = {"rev": 1, "data": [{"id": "p1", "kind": "graf", "title": "Omsætning fra telefonen", "mode": "2d", "x": 0, "y": 0, "w": 0.4, "h": 0.5,
                                             "chart": {"type": "bar", "title": "Omsætning fra telefonen", "items": [{"label": "Jan", "value": 10}]}}]}
        server["cadDrawings"] = {"rev": 1, "data": [{"id": "hus1", "name": "Hus fra telefonen", "model": {"walls": []}, "updatedAt": now}]}
        await sync()
        got = await page.evaluate("({ bord: JSON.parse(localStorage.getItem('jarvis_bord') || '{}').panels?.map((p) => p.title), n: JSON.parse(localStorage.getItem('jarvis_bord') || '{}').n })")
        assert got["bord"] == ["Omsætning fra telefonen"] and got["n"] >= 1, got
        names = await page.evaluate("import('./core.js').then((c) => (c.state.settings.cadProjects || []).map((p) => p.name))")
        assert names == ["Hus fra telefonen"], names
        await page.evaluate("import('./app.js').then((m) => m.go('bord'))")
        await page.wait_for_function("document.querySelector('#view')?.innerText.includes('Omsætning fra telefonen')", timeout=10000)

        assert not errors, errors
        print("sync_chat_ui: OK")
        await b.close()


if __name__ == "__main__":
    asyncio.run(main())
