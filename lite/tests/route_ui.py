"""Browsertest: fordeleren i chatten (telefon + computer).

Almindelig besked → almindeligt svar (ingen plan) · tydelig flertrinsopgave → Jarvis Manager laver en plan, med en linje
om hvorfor · /chat foran → almindeligt svar · slået fra i indstillingerne → almindeligt svar.

Kør:  python lite/tests/route_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
# Kode + forretning → planen kører i appen (kræver appens udviklerværktøjer). Planer på serveren – også blandede med
# tegning, billeder, kunder og fakturaer som app-trin: serverplan_ui.py
BIG = "Byg en landingsside til mit tømrerfirma, skriv teksterne og opret derefter kunden Hansen"
SMALL = "Hvad er forskellen på en ApS og et A/S, og hvad passer bedst til en lille virksomhed?"


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport, auto_plan=True):
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors, kinds = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        sys_ = (body.get("messages") or [{}])[0].get("content", "")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if sys_.startswith("Du er JARVIS-manageren"):
            kinds.append("plan")
            out = json.dumps({"goal": "Priser og ny kunde", "steps": [{"id": "s1", "agent": "writer", "task": "Saml priserne og opret kunden", "depends": []}]})
        elif "kvalitetskontrol-agent" in sys_:
            kinds.append("qa"); out = json.dumps({"ok": True, "issues": [], "retry": []})
        elif sys_.startswith("Du er Jarvis. Skriv det endelige svar"):
            kinds.append("final"); out = "Planen er udført: priserne er samlet."
        elif "Afgør om brugerens besked" in sys_:
            kinds.append("decide"); out = '{"plan": false}'
        elif body.get("json") and "memories" in json.dumps(body.get("messages"))[:4000].lower():
            out = '{"memories":[]}'
        elif body.get("json"):
            kinds.append("agent"); out = json.dumps({"done": True, "result": "Priserne ligger på 350–425 kr."})
        elif body.get("tier") == "fast":
            out = "Titel"
        else:
            kinds.append("chat"); out = "Her er et almindeligt svar."
        await route.fulfill(status=200, headers=h, body=sse([{"text": out}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]", timeout=90000)
    await page.wait_for_selector("#view > *")
    await page.wait_for_timeout(800)
    if not auto_plan:
        await page.evaluate("import('./core.js').then(({ state, save }) => { state.settings.autoPlan = false; save('settings'); })")
    for attempt in range(6):
        await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
        try:
            await page.wait_for_selector("#composer #fnBtn", timeout=5000); break
        except Exception:
            if attempt == 5: raise

    async def send(text):
        await page.fill("#input", text)
        await page.click("#sendBtn")

    # 1) almindelig besked → almindeligt svar
    await send(SMALL)
    await page.wait_for_function("document.querySelector('#view').innerText.includes('Her er et almindeligt svar.')", timeout=30000)
    await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)
    assert await page.locator(".run-card").count() == 0
    assert "plan" not in kinds and "decide" not in kinds, kinds            # reglerne afgjorde det – intet ekstra modelkald

    # 2) tydelig flertrinsopgave
    kinds.clear()
    await send(BIG)
    if auto_plan:
        await page.wait_for_selector(".run-card", timeout=30000)
        await page.wait_for_function("document.querySelector('#view').innerText.includes('Planen er udført')", timeout=60000)
        card = await page.inner_text(".run-card")
        assert "Jarvis lavede en plan, fordi" in card and "/chat" in card, card
        assert kinds[0] == "plan" and "chat" not in kinds, kinds
        if SHOTS: await page.screenshot(path=str(SHOTS / f"route-{name}.png"))
    else:
        await page.wait_for_function("document.querySelectorAll('.msg.bot').length >= 2 && !document.querySelector('.msg.bot.live')", timeout=30000)
        assert await page.locator(".run-card").count() == 0 and "plan" not in kinds, kinds
    await page.wait_for_selector("#sendBtn:not(.stop)", timeout=60000)

    # 3) /chat foran → almindeligt svar, og præfikset vises ikke i beskeden
    if auto_plan:
        kinds.clear(); cards = await page.locator(".run-card").count()
        await send("/chat " + BIG)
        await page.wait_for_function("document.querySelectorAll('.msg.user').length >= 3", timeout=30000)
        await page.wait_for_selector("#sendBtn:not(.stop)", timeout=30000)
        assert await page.locator(".run-card").count() == cards and "plan" not in kinds and "chat" in kinds, kinds
        last = await page.evaluate("[...document.querySelectorAll('.msg.user')].pop().innerText")
        assert "/chat" not in last and "Byg en landingsside" in last, last
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=15000)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await ctx.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        await run(browser, "telefon", {"width": 390, "height": 844})
        await run(browser, "computer", {"width": 1280, "height": 860})
        await run(browser, "telefon-slaaet-fra", {"width": 390, "height": 844}, auto_plan=False)
        await browser.close()


asyncio.run(main())
