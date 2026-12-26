"""Browsertest: feedback. Alle kan melde noget fra den side, de står på; ejeren får én liste samlet efter side.

Kør:  python lite/tests/meld_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, os, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from sync_chat_ui import serve, BASE, API, IPAD_UA  # noqa: E402

SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""


def it(i, text, **o):
    return {"id": f"x{i}", "text": text, "kind": "ide", "page": "chat", "page_name": "Chat", "status": "ny", "reply": "", "note": "", "title": "", "name": "Anna", "contact": "", "device": "iPhone Safari 26.2, 390×844",
            "version": "451", "errors": "", "image": False, "outside": False, "ts": f"2026-12-26T1{i}:00:00+00:00", "updated": "", **o}


async def run(b, name, vp, touch, owner):
    ctx = await b.new_context(viewport=vp, has_touch=touch, user_agent=IPAD_UA, service_workers="block")
    role = "super_admin" if owner else "user"
    await ctx.add_init_script(f"localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({{id:1,role:'{role}',email:'r@x'}}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page(); errors, sent = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    h = {"content-type": "application/json", "access-control-allow-origin": "*"}
    items = [it(0, "Knapperne nederst er for små"), it(1, "Chatten starter helt blankt på iPad", kind="fejl", errors="chat: TypeError x", image=True), it(2, "Chatten er blank når den starter på min iPad", kind="fejl", name="Bo"),
             it(3, "Kortet er langsomt <img src=x onerror=window.hacket=1>", page="bolig", page_name="Bolig", outside=True, contact="nabo@x.dk", name="Nabo"), it(4, "Flot tegneside", kind="ros"), it(5, "Gammel fejl", status="loest", reply="Rettet i dag")] if owner else [it(5, "Gammel fejl", status="loest", reply="Rettet i dag")]
    st = {"link": None, "fail": True}

    async def api(route):
        req = route.request; u = urlsplit(req.url).path; body = json.loads(req.post_data) if req.post_data else {}; code, out = 200, {"items": []}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.startswith("/api/sync/"):
            out = {"rev": 1, "data": []}
        elif u in ("/api/auth/me", "/api/me"):
            out = {"id": 1, "email": "r@x", "role": role, "prefs": {"onboarded": True}, "preferences": {"onboarded": True}}
        elif u == "/api/feedback/link":
            if req.method == "POST":
                st["link"] = "kode123" if body["on"] else None
            out = {"code": st["link"]}
        elif u.startswith("/api/feedback"):
            sent.append((req.method, u, body)); fid = u.split("/")[3] if u.count("/") > 2 else ""; x = next((i for i in items if i["id"] == fid), None)
            if req.method == "POST" and not fid:
                if st["fail"]:
                    st["fail"] = False; code, out = 500, {"detail": "Serverfejl"}
                else:
                    out = it(9, body["text"], kind=body["kind"], page=body["page"], page_name=body["page_name"]); items.append(out)
            elif req.method == "PATCH":
                x.update(body); out = x
            elif u.endswith("/build"):
                x.update(status="igang", built=True); out = x
            elif u.endswith("/image"):
                out = {"data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="}
            elif req.method == "GET":
                out = {"owner": owner, "items": items}
        await route.fulfill(status=code, headers=h, body=json.dumps(out))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve); await page.route(API + "/**", api)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("#view > *", timeout=20000); await page.wait_for_timeout(700)
    go = lambda t: page.evaluate("(t) => import('./app.js').then((m) => m.go(t))", t)  # noqa: E731

    async def shot(n):
        if SHOTS:
            await page.wait_for_timeout(300); await page.screenshot(path=f"{SHOTS}/meld-{name}-{n}.png")

    async def fits():
        bad = await page.evaluate("[...document.querySelectorAll('#fbPage, #fbPage *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className + ' ' + Math.round(e.getBoundingClientRect().right))")
        assert not bad, f"bredere end skærmen: {bad[:8]}, side {await page.evaluate('document.documentElement.scrollWidth')}"

    # fra chatten: siden følger selv med, og teksten bevares, hvis det går galt
    await go("chat"); await page.wait_for_timeout(300); await go("feedback"); await page.wait_for_selector("#fbNew"); await page.wait_for_selector(".fb-list, .fb-empty"); await page.click("#fbNew")
    await page.wait_for_selector("#meld[open]"); assert await page.eval_on_selector("#mdPage", "e => e.value") == "chat"
    await page.click("#mdSend"); assert await page.is_visible("#mdErr"); await page.fill("#mdText", "Teksten er for lille på iPad"); await shot("ark")
    await page.click("#mdSend"); await page.wait_for_function("document.querySelector('#mdErr')?.textContent.includes('ikke sendt')"); assert await page.input_value("#mdText") == "Teksten er for lille på iPad"
    await page.click("#mdSend"); await page.wait_for_selector("#meld", state="detached")
    post = [s for s in sent if s[0] == "POST"][-1][2]; assert post["page"] == "chat" and post["page_name"] == "Chat" and "×" in post["device"], post
    # fra chatfeltet, uden AI
    await go("chat"); await page.wait_for_selector("#input"); await page.fill("#input", "Feedback: menuen er svær at finde"); await page.click("#sendBtn")
    await page.wait_for_function("document.querySelector('#chat')?.innerText.includes('Din feedback er sendt')"); assert [s for s in sent if s[0] == "POST"][-1][2]["text"] == "menuen er svær at finde"
    await go("feedback"); await page.wait_for_selector(".fb-list"); await fits()
    if not owner:
        t = await page.inner_text("#fbPage"); assert "Rettet i dag" in t and "Skal laves" not in t and not await page.query_selector("#fbLink"); await shot("mine")
        assert not errors, errors; await ctx.close(); return print(f"ok {name} (bruger)")
    # ejerens liste: chat øverst, de to ens fejl er én linje, og indhold vises som ren tekst
    assert await page.eval_on_selector_all(".fb-area h2", "e => e.map(x => x.firstChild.textContent)") == ["Chat", "Bolig"]
    first = await page.inner_text(".fb-job"); assert "meldt 2 gange" in first and "blankt" in first, first
    assert not await page.evaluate("window.hacket"); await shot("liste")
    await page.click(".fb-line"); await page.click("[data-img]"); await page.wait_for_selector(".fb-pic img"); await page.fill("[data-note]", "Kig på Safari"); await fits(); await shot("aaben")
    await page.click("[data-build]"); await page.wait_for_selector(".fb-box textarea"); assert (await page.input_value(".fb-box textarea")).startswith("Ret fejlen på siden \"Chat\"")
    await page.click(".fb-box [data-ok]"); await page.wait_for_function("document.querySelector('.fb-job.open .fb-st')?.textContent === 'I gang'")
    assert any(s[0] == "PATCH" and s[2].get("note") == "Kig på Safari" for s in sent)
    await page.click("[data-reply]"); await page.fill(".fb-box textarea", "Det retter jeg"); await page.click(".fb-box [data-ok]"); await page.wait_for_timeout(300); assert any(s[2].get("reply") == "Det retter jeg" for s in sent)
    # løst: begge ens meldinger lukkes på én gang
    await page.click(".fb-job.open [data-st=loest]"); await page.wait_for_function("!document.querySelector('.fb-job.open')"); assert {i["id"] for i in items if i["status"] == "loest"} == {"x1", "x2", "x5"}
    await page.click("[data-t=faerdig]"); assert "Chatten starter helt blankt" in await page.inner_text("#fbPage"); await page.click("[data-t=liste]")
    # link til folk uden login
    await page.click("[data-l=on]"); await page.wait_for_selector(".fb-url"); assert (await page.inner_text(".fb-url")).endswith("feedback.html#kode123")
    await page.evaluate("document.querySelector('#fbLink').scrollIntoView()"); await shot("link")
    # Mere-menuen har punktet
    assert await page.query_selector('.sheet-grid [data-tool="feedback"]')
    assert not errors, errors
    # den åbne side
    g = await ctx.new_page(); got = []
    async def fb(route): got.append(json.loads(route.request.post_data)); await route.fulfill(status=200, headers=h, body='{"ok":true,"text":"Tak"}')
    await g.route(BASE + "**", serve); await g.route("**/api/fb/kode123", fb)
    await g.goto(BASE + "feedback.html#kode123"); await g.wait_for_timeout(400); await g.fill("#text", "Siden går ned på min telefon"); await g.fill("#name", "Nabo")
    if SHOTS:
        await g.screenshot(path=f"{SHOTS}/meld-{name}-gaest.png")
    await g.click("#send"); await g.wait_for_selector("#done:not(.hidden)"); assert got[0]["kind"] == "fejl" and got[0]["name"] == "Nabo" and got[0]["hjemmeside"] == ""
    await ctx.close(); print(f"ok {name} (ejer)")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(b, "telefon", {"width": 390, "height": 844}, True, True)
        await run(b, "ipad", {"width": 820, "height": 1180}, True, True)
        await run(b, "computer", {"width": 1366, "height": 860}, False, True)
        await run(b, "telefon-bruger", {"width": 390, "height": 844}, True, False)
        await b.close()

asyncio.run(main())
