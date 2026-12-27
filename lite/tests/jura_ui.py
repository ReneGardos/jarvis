"""Browsertest af jura i chatten (Playwright). Appen serveres fra disken, AI-serveren og /api/legal er falske.

Kør:  python lite/tests/jura_ui.py [mappe-til-skærmbilleder]
Tjekker: "min udlejer vil ikke betale depositum" → chatten foreslår case_analyze → kortet viser konklusion, frister,
paragraf med link til Retsinformation, en opfundet paragraf som "ikke verificeret" – og fristen ligger i Opgaver.
Svindeltjek viser risikoen. Ingen JavaScript-fejl.
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
LOOKUP = {"q": "", "omraade": "Leje", "problemer": [], "sources": [{"title": "Huslejenævn", "url": "https://example.dk/n", "snippet": "…"}],
          "laws": [{"key": "lejeloven", "navn": "Lejeloven", "url": "https://www.retsinformation.dk/eli/lta/2024/927",
                    "paragraffer": [{"nr": "§ 34", "text": "Udlejeren kan kræve et depositum på højst 3 måneders leje."}]}]}
ANALYSE = {"omraade": "Leje", "kort": "Udlejer skal betale depositum tilbage, når opgørelsen er lavet.", "styrke": "stærk",
           "regler": [{"ref": "Lejeloven § 34", "forklaring": "Højst 3 måneders depositum.", "kilde": 1}, {"ref": "Lejeloven § 999", "forklaring": "Opdigtet"}],
           "frister": [{"hvad": "Send skriftligt krav til udlejer", "dato": "2099-01-15"}],
           "muligheder": [{"titel": "Skriv til udlejer", "plus": "Gratis", "minus": "Kan trække ud"}, {"titel": "Huslejenævnet", "plus": "Billigt", "minus": "Tager måneder"}],
           "naeste": ["Find indflytningsrapporten"], "advokat": {"anbefales": False}, "breve": ["juridisk_brev"]}
SCAM = {"risiko": "høj", "kort": "Klassisk falsk pakke-SMS.", "tegn": ["Ukendt link", "Hastværk"], "goer": ["Klik ikke på linket"]}


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = mimetypes.guess_type(str(f))[0] or "application/octet-stream"
    if f.suffix in (".js", ".mjs"):
        ctype = "text/javascript"
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport, mobile):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block",
                                    user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile" if mobile else None)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors, seen = [], {"lookup": 0, "prompts": []}
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        msgs = body.get("messages") or []
        sys_txt = " ".join(str(m.get("content", "")) for m in msgs if m.get("role") == "system")
        last = str((msgs[-1] if msgs else {}).get("content", ""))
        if "juridisk rådgiver" in sys_txt and "omraade" in sys_txt:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps(ANALYSE)}]))
        if sys_txt.startswith("Du er Jarvis og hjælper brugeren med at vurdere") and "risiko" in sys_txt:   # kun svindeltjekkets egen instruks; chattens nævner også svindel og risiko
            return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps(SCAM)}]))
        if body.get("json"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        seen["prompts"].append(sys_txt)
        if "pakke" in last.lower():
            txt = 'Det tjekker jeg.\n```json\n{"tool":"scam_check","tekst":"Din pakke venter – betal 12 kr: post-dk.info"}\n```'
        else:
            txt = 'Jeg vurderer din sag.\n```json\n{"tool":"case_analyze","situation":"Jeg flyttede 1. november, og udlejer vil ikke betale mit depositum på 30.000 kr tilbage.","maal":"Få pengene"}\n```'
        await route.fulfill(status=200, headers=h, body=sse([{"text": txt}, {"done": {"finish": "stop"}}]))

    async def legal(route):
        seen["lookup"] += 1
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps(LOOKUP))

    async def search(route):
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"answer": "", "sources": []}))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and not any(x in r.request.url for x in ("/api/chat", "/api/legal/", "/api/search")) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/legal/lookup**", legal)
    await page.route("**/api/search**", search)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]")
    for attempt in range(6):                     # chatten kan blive tegnet om lige efter opstart – prøv igen, til den står
        await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
        try:
            await page.wait_for_selector("#composer #input", timeout=5000)
            break
        except Exception:
            if attempt == 5:
                raise

    async def send(text):
        for attempt in range(5):                 # skrivefeltet kan blive udskiftet, mens vi skriver – send kun igen, hvis beskeden ikke er i samtalen
            try:
                await page.fill("#input", text, timeout=5000)
                await page.evaluate("document.querySelector('#composer').requestSubmit()")
                await page.wait_for_function("(t) => document.querySelector('#chat')?.innerText.includes(t)", arg=text, timeout=4000)
                return
            except Exception:
                if attempt == 4:
                    raise
                await page.wait_for_timeout(500)

    await send("Min udlejer vil ikke betale mit depositum tilbage. Hvad kan jeg gøre?")
    try:
        await page.wait_for_selector("#chat .jura-card .jura-frister", timeout=20000)
    except Exception:
        print("CHAT:", (await page.evaluate("document.querySelector('#chat')?.innerText || '(ingen chat)'"))[-600:]); print("PROMPTS:", len(seen["prompts"])); raise
    assert any("case_analyze" in p for p in seen["prompts"]), "jura-værktøjerne blev ikke sendt med i prompten"
    html = await page.inner_html("#chat .jura-card")
    for need in ["Udlejer skal betale depositum tilbage", "retsinformation.dk/eli/lta/2024/927", "ikke verificeret", "Send skriftligt krav", "Huslejenævnet", "ikke advokat"]:
        assert need in html, f"mangler {need}"
    assert seen["lookup"] >= 1
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-jura-sag.png"), full_page=True)
    tasks = await page.evaluate("import('./core.js').then(m => m.state.tasks.map(t => t.title))")
    assert "Frist: Send skriftligt krav til udlejer" in tasks, tasks
    cases = await page.evaluate("import('./core.js').then(m => m.state.cases.length)")
    assert cases == 1, cases

    await send("Jeg har fået en sms om en pakke, er det svindel?")
    await page.wait_for_function("[...document.querySelectorAll('#chat .jura-card')].some(e => e.textContent.includes('Høj risiko'))", timeout=20000)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-jura-svindel.png"), full_page=True)
    assert not errors, errors
    await ctx.close()
    print(f"{name}: OK")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await run(browser, "computer", {"width": 1280, "height": 860}, False)
        await browser.close()


asyncio.run(main())
