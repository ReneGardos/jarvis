"""Browsertest af artefakter og svarversioner (Playwright). Appen serveres fra disken, AI-serveren er falsk.

Kør:  python lite/tests/artifacts_ui.py [mappe-til-skærmbilleder]
Tjekker: "lav et spil" → artefakt-reglen sendes med → svaret vises som kort (ikke en kæmpe kodeblok) → panelet åbner
(automatisk på computer, ved tryk på telefon) → siden kører i en sandbox-iframe uden adgang til appen → "Kode"-fanen →
rettelse giver version 2 (‹ v2 / 2 ›) og den nyeste kode sendes med → fejl i siden giver "Bed Jarvis rette fejlen" →
"Nyt svar" gemmer det gamle svar som version (‹ 1/2 ›) → ingen JavaScript-fejl.
"""
import asyncio, json, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"

def page_html(color, broken=False):
    return ("<!doctype html>\n<html><head><title>Klikspil</title><style>body{font-family:sans-serif;background:" + color + ";color:#fff;display:grid;place-items:center;height:100vh;margin:0}"
            "button{font-size:28px;padding:16px 28px;border-radius:14px;border:0}</style></head>\n<body>\n<h1 id=t>Point: 0</h1>\n<button id=b>Klik!</button>\n"
            "<script>let n=0;document.getElementById('b').onclick=()=>{n++;document.getElementById('t').textContent='Point: '+n};"
            "window.leak=localStorage.getItem('jarvis_backend_token');localStorage.setItem('hs','5');document.title='leak:'+window.leak+':'+localStorage.getItem('hs');"
            + ("undefinedFunction();" if broken else "") + "</script>\n</body></html>")

def answer(color, broken=False, extra=""):
    return f"Her er spillet{extra}:\n\n```html Klikspil\n{page_html(color, broken)}\n```\n\nForslag: Gør det sværere | Tilføj lyd | Tilføj highscore"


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
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','HEMMELIG');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors = []
    # (init-scriptet kører også i artefaktets sandbox-iframe, hvor localStorage er spærret – det er forventet)
    page.on("pageerror", lambda e: None if ("sandboxed" in str(e) or "undefinedFunction" in str(e)) else errors.append(str(e)))
    state = {"calls": 0, "prompts": [], "reply": answer("#1d4ed8")}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        if body.get("tier") == "fast":
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Klikspil"}]))
        state["calls"] += 1
        state["prompts"].append(json.dumps(body.get("messages", []), ensure_ascii=False))
        state["max_tokens"] = body.get("max_tokens")
        await route.fulfill(status=200, headers=h, body=sse([{"text": state["reply"]}, {"done": {"finish": "stop", "model": "openai/gpt-oss-120b"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]")
    await page.wait_for_selector("#view > *", timeout=60000)
    await page.wait_for_timeout(800)
    for attempt in range(6):
        await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
        try:
            await page.wait_for_selector("#composer #fnBtn", timeout=5000)
            break
        except Exception:
            if attempt == 5:
                if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-fejl-start.png"))
                raise

    async def send(text):
        await page.fill("#input", text)
        await page.evaluate("document.querySelector('#composer').requestSubmit()")

    async def done(n):
        try:
            await page.wait_for_function(f"document.querySelectorAll('#chat .msg.bot .meta').length >= {n} && !document.querySelector('#chat .msg.bot.live')", timeout=30000)
        except Exception:
            if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-fejl-svar{n}.png"))
            print("DEBUG:", n, state["calls"], errors, await page.evaluate("[...document.querySelectorAll('#chat .msg')].map(m => m.className + ':' + m.textContent.slice(0, 80))"))
            raise

    # 1) Byg et spil → reglen sendes med, svaret bliver et kort
    await send("Lav et lille klikspil")
    await done(1)
    assert "ARTEFAKTER" in state["prompts"][-1], "artefakt-reglen blev ikke sendt med"
    assert state["max_tokens"] >= 4096, state["max_tokens"]
    await page.wait_for_selector("#chat .art-card[data-art-open]")
    assert await page.locator("#chat .msg.bot .codeblock").count() == 0, "koden blev vist som kodeblok i stedet for kort"
    card = await page.inner_text("#chat .art-card")
    assert "Klikspil" in card and "HTML" in card, card

    # 2) Panelet: åbner selv på computer, ved tryk på telefon
    if mobile:
        await page.wait_for_timeout(400)
        assert not await page.evaluate("document.body.classList.contains('art-open')"), "panelet åbnede af sig selv på telefonen"
        await page.click("#chat .art-card[data-art-open]")
    await page.wait_for_selector("#artPanel.in")
    frame = page.frame_locator("#artPanel .artp-frame")
    await frame.locator("#b").click()
    await frame.locator("#b").click()
    assert await frame.locator("#t").inner_text() == "Point: 2"
    leak = await page.evaluate("document.querySelector('#artPanel .artp-frame').contentDocument")   # opaque origin → null
    assert leak is None, "iframen deler origin med appen"
    title = await frame.locator("title").evaluate("t => document.title")
    assert "HEMMELIG" not in title, f"siden kunne læse appens login: {title}"
    assert title == "leak:null:5", f"localStorage i forhåndsvisningen virker ikke: {title}"
    box = await page.evaluate("(() => { const r = document.querySelector('#artPanel').getBoundingClientRect(); return [r.left, r.width, innerWidth]; })()")
    if mobile:
        assert box[0] == 0 and box[1] == box[2], f"ikke fuld skærm på telefon: {box}"
    else:
        assert box[0] > 400 and box[1] < box[2], f"ikke sidepanel på computer: {box}"
        over = await page.evaluate("Math.max(...[...document.querySelectorAll('#chat .art-card, #chat .msg.bot')].map(e => e.getBoundingClientRect().right))")
        assert over <= box[0] + 2, f"chatten ligger under panelet ({over} > {box[0]})"
        comp = await page.evaluate("document.querySelector('#composer').getBoundingClientRect().right")
        assert comp <= box[0] + 2, f"skrivefeltet ligger under panelet ({comp} > {box[0]})"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-1-panel.png"))

    assert await page.evaluate("getComputedStyle(document.querySelector('#artPanel .artp-ver')).display") == "none", "versionsvælger vist med kun én version"
    # 3) Kode-fanen viser hele koden
    await page.click("#artPanel [data-art-tab=code]")
    code = await page.inner_text("#artPanel .artp-code")
    assert "<title>Klikspil</title>" in code and "onclick" in code
    await page.click("#artPanel [data-art-tab=view]")

    # 4) Rettelse → version 2, og den nyeste kode sendes med til AI'en
    if mobile:
        await page.click("#artPanel [data-a=close]")
        await page.wait_for_function("!document.body.classList.contains('art-open')")
    state["reply"] = answer("#15803d", broken=True, extra=" med grøn baggrund")
    await send("gør baggrunden grøn")
    await done(2)
    p = state["prompts"][-1]
    assert "NUVÆRENDE VERSION" in p and "#1d4ed8" in p, "den nyeste version blev ikke sendt med"
    assert p.count("onclick") == 1, "gammel kode blev sendt dobbelt (historikken skulle forkortes)"
    if mobile:
        await page.click("#chat .msg.bot:last-of-type .art-card[data-art-open]")
    await page.wait_for_selector("#artPanel.in")
    await page.wait_for_function("document.querySelector('#artPanel .artp-ver span').textContent === 'v2 / 2'")
    assert "version 2 af 2" in await page.inner_text("#chat .msg.bot:last-of-type .art-card")
    # Fejl i siden → "Bed Jarvis rette fejlen"
    await page.wait_for_selector("#artPanel .artp-err:not([hidden])", timeout=8000)
    err = await page.inner_text("#artPanel .artp-err")
    assert "undefinedFunction" in err, err
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-2-fejl.png"))
    # Tilbage til version 1 (blå) – og fejlen forsvinder
    await page.click("#artPanel [data-a=prev]")
    await page.wait_for_function("document.querySelector('#artPanel .artp-ver span').textContent === 'v1 / 2'")
    await page.wait_for_function("document.querySelector('#artPanel .artp-err').hidden")
    bg = await frame.locator("body").evaluate("b => getComputedStyle(b).backgroundColor")
    assert bg == "rgb(29, 78, 216)", bg
    await page.click("#artPanel [data-a=next]")
    state["reply"] = answer("#15803d", extra=" – rettet")
    await page.click("#artPanel [data-a=fix]")
    await done(3)
    assert "giver en fejl" in state["prompts"][-1] and "undefinedFunction" in state["prompts"][-1]
    await page.wait_for_function("document.querySelector('#artPanel .artp-ver span')?.textContent === 'v3 / 3'", timeout=10000) if not mobile else None

    # 5) "Nyt svar" gemmer det gamle som version ‹ 1/2 ›
    if mobile and await page.evaluate("document.body.classList.contains('art-open')"):
        await page.click("#artPanel [data-a=close]")
    state["reply"] = "Et helt andet svar.\n\nForslag: A | B"
    await page.click("#chat .msg.bot:last-of-type [data-regen]")
    await page.wait_for_function("document.querySelector('#chat .msg.bot:last-of-type .vnav span')?.textContent === '2/2'", timeout=30000)
    assert "Et helt andet svar" in await page.inner_text("#chat .msg.bot:last-of-type .content")
    await page.click("#chat .msg.bot:last-of-type .vnav [data-vk='0']")
    await page.wait_for_function("document.querySelector('#chat .msg.bot:last-of-type .vnav span')?.textContent === '1/2'")
    assert await page.locator("#chat .msg.bot:last-of-type .art-card").count() == 1, "den gamle version (med artefakt) kom ikke tilbage"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-3-versioner.png"))
    saved = await page.evaluate("(() => { const k = Object.keys(localStorage).find(k => /conversations/.test(k)); return k ? localStorage.getItem(k).includes('\"versions\"') : null; })()")
    assert saved in (True, None), "versionerne blev ikke gemt"

    # 6) Skift side → panelet lukker
    await page.evaluate("document.querySelector('[data-tab=home]').click()")
    await page.wait_for_function("!document.body.classList.contains('art-open')")

    assert not errors, errors
    print(f"{name}: OK ({state['calls']} chatkald)")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await run(browser, "computer", {"width": 1280, "height": 860}, False)
        await browser.close()


asyncio.run(main())
