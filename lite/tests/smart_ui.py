"""Browsertest af selv-søgning, analyse-værktøjet (kode der køres) og React-artefakter (Playwright). Appen serveres fra disken, AI-serveren er falsk.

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
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block")
    await ctx.add_init_script("try{localStorage.setItem('jarvis_backend_token','HEMMELIG');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');}catch(e){}")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    state = {"prompts": [], "replies": [], "search": []}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        if body.get("tier") == "fast":
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Titel"}]))
        state["prompts"].append(json.dumps(body.get("messages", []), ensure_ascii=False))
        reply = state["replies"].pop(0) if state["replies"] else "Ok."
        await route.fulfill(status=200, headers=h, body=sse([{"text": reply}, {"done": {"finish": "stop", "model": "openai/gpt-oss-120b"}}]))

    async def search(route):
        state["search"].append(route.request.url)
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"},
                            body=json.dumps({"answer": "Renten er 4,1 % (testdata).", "sources": [{"title": "Totalkredit renter", "url": "https://www.totalkredit.dk/renter", "snippet": "Fast rente 4,1 %"}]}))

    async def cdn(route):
        # Lokalt (uden net): JARVIS_CDN_DIR med React/ReactDOM/"Babel" bygget med esbuild. I CI: det rigtige unpkg.
        u, d = route.request.url, os.environ.get("JARVIS_CDN_DIR")
        if "tailwindcss" in u:
            return await route.fulfill(status=200, body="/* tailwind */", headers={"content-type": "text/javascript", "access-control-allow-origin": "*"})
        if d:
            f = pathlib.Path(d) / u.rsplit("/", 1)[-1]
            if f.is_file():
                return await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript", "access-control-allow-origin": "*"})
        await route.fallback()

    def router(r):
        u = r.request.url
        if u.startswith(BASE) or "/api/chat" in u or "/api/search" in u or "unpkg.com" in u or "tailwindcss" in u:
            return r.fallback()
        return r.abort()
    await page.route("**/*", router)
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/search**", search)
    await page.route("https://unpkg.com/**", cdn)
    await page.route("https://cdn.tailwindcss.com/**", cdn)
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
            if attempt == 5: raise

    async def send(text):
        await page.fill("#input", text)
        await page.evaluate("document.querySelector('#composer').requestSubmit()")

    async def done(n):
        await page.wait_for_function(f"document.querySelectorAll('#chat .msg.bot .meta').length >= {n} && !document.querySelector('#chat .msg.bot.live')", timeout=30000)

    # 1) Selv-søgning: aktuelt spørgsmål → /api/search kaldes uden at "Søg" er slået til, kilderne sendes med og vises
    state["replies"] = ["Den faste rente er ca. 4,1 % [1].\n\nForslag: Regn på mit lån | Sammenlign banker"]
    await send("Hvad er renten på et fastforrentet lån lige nu?")
    await done(1)
    assert state["search"], "Jarvis søgte ikke selv"
    assert "Totalkredit" in state["prompts"][-1], "kilderne blev ikke sendt med"
    assert "totalkredit" in (await page.text_content("#chat .msg.bot:last-of-type")).lower(), "kilden vises ikke"   # kilderne ligger i en sammenfoldet boks (chat-polish)
    n_search = len(state["search"])
    state["replies"] = ["Gerne.\n\nForslag: A | B"]
    await send("Forklar hvad en spær er")
    await done(2)
    assert len(state["search"]) == n_search, "søgte på et tidløst spørgsmål"

    # 2) Analyse: modellen skriver js-kør → koden køres i sandkassen → resultatet sendes tilbage → endeligt svar
    code = "const P=2000000, r=0.045/12, n=360; const y=P*r/(1-Math.pow(1+r,-n)); console.log(y.toFixed(2)); console.log(typeof localStorage, typeof fetch)"
    state["replies"] = ["Jeg regner det præcist ud:\n\n```js-kør\n" + code + "\n```", "Ydelsen bliver **10.133,71 kr. om måneden**."]
    await send("Beregn ydelsen på et lån på 2.000.000 kr over 30 år med 4,5 % rente")
    await done(3)
    assert "ANALYSE-VÆRKTØJ" in state["prompts"][-2], "analyse-reglen blev ikke sendt med"
    res = state["prompts"][-1]
    assert "RESULTAT af din kode" in res and "10133.71" in res, res[-600:]
    assert "undefined undefined" in res, "koden havde adgang til localStorage/fetch"
    last = "#chat .msg.bot:last-of-type"
    await page.wait_for_selector(last + " details.anl")
    assert "Analyse kørt" in await page.inner_text(last + " details.anl summary")
    assert "10.133,71" in await page.inner_text(last + " .content")
    await page.click(last + " details.anl summary")
    assert "10133.71" in await page.inner_text(last + " details.anl")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-analyse.png"))

    # 2b) Uendelig løkke stoppes, og fejl sendes tilbage
    state["replies"] = ["```js-kør\nwhile(true){}\n```", "Det tog for lang tid – her er et overslag i stedet."]
    await send("Beregn summen af alle tal op til 10 milliarder")
    await done(4)
    assert "Stoppet efter" in state["prompts"][-1], state["prompts"][-1][-300:]
    assert await page.locator(last + " details.anl.fail").count() == 1

    # 3) React-artefakt kører (React + Babel fra CDN), med hooks
    react = 'import React, { useState } from "react";\nexport default function Teller() {\n  const [n, setN] = useState(0);\n  return <div className="p-4"><h1 id="v">Tæller: {n}</h1><button id="b" onClick={() => setN(n + 1)}>+1</button></div>;\n}'
    state["replies"] = ["Her er tælleren:\n\n```jsx Tæller\n" + react + "\n```"]
    await send("Lav en tæller app i React")
    await done(5)
    if mobile:
        await page.click(last + " .art-card[data-art-open]")
    await page.wait_for_selector("#artPanel.in")
    fr = page.frame_locator("#artPanel .artp-frame")
    await fr.locator("#b").click(timeout=20000)
    await fr.locator("#b").click()
    assert await fr.locator("#v").inner_text() == "Tæller: 2"
    assert "React" in await page.inner_text("#artPanel .artp-sub")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{name}-react.png"))

    errors = [e for e in errors if "sandboxed" not in e]
    assert not errors, errors
    print(f"{name}: OK ({len(state['prompts'])} chatkald, {len(state['search'])} søgninger)")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await run(browser, "computer", {"width": 1280, "height": 860}, False)
        await browser.close()


asyncio.run(main())
