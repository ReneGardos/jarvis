"""Browsertest af Webstudiet (Playwright). Appen serveres fra disken; AI, GitHub-ruterne og CDN'er er falske.

Kør:  python lite/tests/web_ui.py [mappe-til-skærmbilleder]
(Lokalt uden net: JARVIS_CDN_DIR med esbuild-byggede esm-react.mjs, esm-react-dom-client.mjs og babel.min.js. I CI: rigtige CDN'er.)

Dækker: forside (skabeloner, GitHub-status) → "Byg det" → AI planlægger og skriver 3 filer → selvtest finder en fejl og retter den →
forhåndsvisning virker (klik, localStorage) → editor ændrer siden live → flere sider (klik på link skifter side) → mobil-størrelse →
"Fortryd denne ændring" → udgiv (opret repo, vent på Live) → ret → "Udgiv ændringer" sender kun ændrede filer → React-skabelon
(JSX + npm-pakker) kører → telefonens faner (Chat/Kode/Vis) → ingen JavaScript-fejl i appen.
"""
import asyncio, json, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"

PLAN1 = {"summary": "Jeg bygger en klikker-side med tæller og mørkt design.", "files": [
    {"path": "index.html", "action": "edit", "why": "struktur"}, {"path": "style.css", "action": "edit", "why": "design"},
    {"path": "script.js", "action": "edit", "why": "tæller"}]}
HTML1 = """```html
<!doctype html>
<html lang="da"><head><meta charset="utf-8"><title>Klikker</title><link rel="stylesheet" href="style.css"></head>
<body><h1 id="t">Klik: 0</h1><button id="b">+1</button><a href="om.html">Om</a><script src="script.js"></script></body></html>
```"""
CSS1 = "```css\nbody { background: rgb(17, 24, 39); color: white; font-family: sans-serif; }\n```"
JS_BROKEN = "```javascript\nlet n = Number(localStorage.getItem('n') || 0);\ndocument.getElementById('b').onclick = () => { n++; localStorage.setItem('n', n); visTal(n); };\nopdater();\n```"
PLAN_FIX = {"summary": "Retter funktionsnavnet.", "files": [{"path": "script.js", "action": "edit", "why": "opdater findes ikke"}]}
JS_OK = "```javascript\nlet n = Number(localStorage.getItem('n') || 0);\nconst vis = () => { document.getElementById('t').textContent = 'Klik: ' + n; };\ndocument.getElementById('b').onclick = () => { n++; localStorage.setItem('n', n); vis(); };\nvis();\n```"
PLAN_OM = {"summary": "Tilføjer en om-side.", "files": [{"path": "om.html", "action": "create", "why": "ny side"}]}
OM = "```html\n<!doctype html><html><head><title>Om</title></head><body><h1 id='om'>Om os</h1><a href='index.html'>Forside</a></body></html>\n```"


def sse(text):
    return "data: " + json.dumps({"text": text}) + "\n\ndata: " + json.dumps({"done": {"finish": "stop", "model": "openai/gpt-oss-120b"}}) + "\n\ndata: [DONE]\n\n"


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
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=1, service_workers="block")
    await ctx.add_init_script("try{localStorage.setItem('jarvis_backend_token','T');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');}catch(e){}")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"replies": [], "prompts": [], "created": None, "pushed": None, "status_calls": 0}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("tier") == "fast" or (body.get("json") and "memories" in json.dumps(body.get("messages", [])[:1])):
            return await route.fulfill(status=200, headers=h, body=sse('{"memories":[]}'))
        st["prompts"].append(body)
        reply = st["replies"].pop(0) if st["replies"] else "```\n\n```"
        await route.fulfill(status=200, headers=h, body=sse(reply))

    async def api(route):
        u, m = route.request.url, route.request.method
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        if "/api/siteforms" in u:
            fid = "abcdefghijkmnpqrstuv"
            if m == "POST" and u.endswith("/siteforms"):
                st["form"] = json.loads(route.request.post_data)["name"]
                return await route.fulfill(status=200, headers=h, body=json.dumps({"id": fid, "name": st["form"], "messages": [], "unread": 0}))
            msgs = [{"id": "m1", "ts": "2026-12-25T18:00:00+00:00", "read": False, "fields": {"navn": "Anna <b>", "svar": "anna@firma.dk", "besked": "Ring på 12 34 56 78"}}]
            return await route.fulfill(status=200, headers=h, body=json.dumps({"forms": [{"id": fid, "name": st["form"], "messages": msgs, "unread": 1}] if st.get("form") else []}))
        if "/api/apps/setup" in u:
            return await route.fulfill(status=200, headers=h, body=json.dumps({"github": {"ok": True, "login": "ReneGardos", "error": None}, "vercel": {"ok": False, "error": None}}))
        if u.endswith("/api/apps") and m == "POST":
            b = json.loads(route.request.post_data)
            st["created"] = b
            return await route.fulfill(status=200, headers=h, body=json.dumps({"repo": "ReneGardos/klikker", "url": "https://github.com/ReneGardos/klikker", "live": "https://renegardos.github.io/klikker/", "target": "pages", "files": sorted(b["files"]), "summary": "", "note": ""}))
        if u.endswith("/api/apps") and m == "GET":
            return await route.fulfill(status=200, headers=h, body=json.dumps({"apps": [], "vercel": False}))
        if "/push" in u:
            st["pushed"] = json.loads(route.request.post_data)
            return await route.fulfill(status=200, headers=h, body=json.dumps({"repo": "ReneGardos/klikker", "unchanged": False, "commit": {"sha": "abc", "url": "https://github.com/ReneGardos/klikker/commit/abc"}, "files": 1, "deleted": []}))
        if "/api/apps/ReneGardos/klikker" in u:
            st["status_calls"] += 1
            state = "building" if st["status_calls"] < 2 else "built"
            return await route.fulfill(status=200, headers=h, body=json.dumps({"repo": "ReneGardos/klikker", "deploy": {"url": "https://renegardos.github.io/klikker/", "state": state}, "commits": []}))
        return await route.fulfill(status=200, headers=h, body="{}")

    async def cdn(route):
        u, d = route.request.url, os.environ.get("JARVIS_CDN_DIR")
        if d:
            name = {"https://esm.sh/react": "esm-react.mjs", "https://esm.sh/react-dom/client": "esm-react-dom-client.mjs"}.get(u.split("?")[0]) or u.rsplit("/", 1)[-1]
            f = pathlib.Path(d) / name
            if f.is_file():
                return await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript", "access-control-allow-origin": "*"})
            return await route.abort()
        await route.fallback()

    def router(r):
        u = r.request.url
        if u.startswith(BASE) or "/api/" in u or "esm.sh" in u or "unpkg.com" in u:
            return r.fallback()
        return r.abort()
    await page.route("**/*", router)
    await page.route(BASE + "**", serve)
    await page.route("**/api/**", api)
    await page.route("**/api/chat", chat)
    await page.route("https://esm.sh/**", cdn)
    await page.route("https://unpkg.com/**", cdn)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("#view > *", timeout=60000)
    await page.wait_for_timeout(600)
    await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click()")
    if mobile:      # Webstudiet skal kunne findes på telefonen: forsiden, Mere-menuen og søgning
        assert await page.locator(".dash-quick [data-go=code]").count() == 1
        await page.click("#tabs [data-tab=menu]")
        await page.wait_for_selector("#sheet:not(.hidden)")
        await page.wait_for_timeout(600)
        tile = page.locator("#sheet .wc-main")
        assert "Webstudie" in await tile.inner_text()
        if SHOTS: await page.screenshot(path=str(SHOTS / "web-menu.png"))
        for q in ("web", "hjemmeside", "kode", "app"):
            await page.fill("#sheetSearch", q)
            assert await tile.is_visible(), q
        await page.fill("#sheetSearch", "")
        await tile.click()
    else:
        await page.evaluate("import('./app.js').then(m => m.go('code'))")
    await page.wait_for_selector(".web-home", timeout=20000)
    await page.wait_for_selector(".web-conn .dot.ok", timeout=10000)
    assert "ReneGardos" in await page.inner_text("#wsSetup")
    assert await page.locator(".web-tpl").count() >= 8
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-0-forside.png"), full_page=True)

    async def tab(t):
        if mobile:
            cur = await page.evaluate("document.querySelector('.web').dataset.tab")
            if cur != t:
                await page.evaluate("(t) => { const c = document.querySelector('.web').dataset.tab; document.querySelector(`.web-acts [data-wtab=${t === 'view' ? c : t}]`).click(); }", t)
                await page.wait_for_timeout(480)
        elif t == "code" and await page.evaluate("document.querySelector('.web').dataset.code") != "true":
            await page.click(".web-acts [data-wtab=code]")

    async def settle():     # forhåndsvisningen skiftes ud, når siden opdateres: vent, til den nye er alene
        await page.wait_for_function("document.querySelectorAll('.web-stage iframe').length === 1", timeout=8000)
        await page.wait_for_timeout(500)

    async def act(a):       # på telefon ligger Animér og Tjek under Mere
        if mobile:
            await page.click("#wsMenu"); await page.click(f"[data-a={a}]")
        else:
            await page.click({"live": "#wsLive", "check": "#wsCheck"}[a])

    KIND = {"premium": "side", "tred": "side", "mobilapp": "app", "loeb3d": "spil", "murbryder": "spil", "tilbud": "program", "tavle": "program"}

    async def new(tpl, title=""):
        await page.click("#wsBack")
        await page.click(f"[data-kind={KIND.get(tpl, 'side')}]")
        await page.evaluate("document.querySelector('.web-more').open = true")
        await page.click(f".web-tpl[data-tpl={tpl}]")
        await page.wait_for_selector(".web")
        await settle()

    turns = {"n": 0}

    async def agent_done():
        turns["n"] += 1
        await page.wait_for_function(f"document.querySelectorAll('#wsMsgs .wm.user').length >= {turns['n']} && !document.querySelector('.wm.bot.live') && document.querySelector('#wsMsgs .wm:last-child')?.classList.contains('bot')", timeout=60000)

    # 1) Byg fra en idé: plan → 3 filer → selvtest finder fejl → ret → ok
    st["replies"] = [json.dumps(PLAN1), HTML1, CSS1, JS_BROKEN, json.dumps(PLAN_FIX), JS_OK]
    await page.click("[data-kind=program]")
    await page.fill("#wsIdea", "En klikker-side med tæller, mørk")
    await page.click("#wsStart button[type=submit]")
    await page.wait_for_selector(".web")
    await agent_done()
    msgs = await page.inner_text("#wsMsgs")
    assert "klikker-side" in msgs, msgs
    assert "Planlægger" not in msgs
    assert len(st["prompts"]) == 6, (msgs, [p.get("max_tokens") for p in st["prompts"]])
    assert st["prompts"][0]["json"] is True and st["prompts"][0]["tier"] == "code"
    fixp = json.dumps(st["prompts"][4]["messages"], ensure_ascii=False)
    assert "opdater is not defined" in fixp, fixp[-500:]
    assert await page.locator(".wm-steps li.st-ok").count() == 4
    chg = await page.inner_text(".wm-changes")
    assert "script.js" in chg and "index.html" in chg
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-1-chat.png"))

    # 2) Forhåndsvisningen kører: klik tæller op, localStorage virker
    await tab("view")
    fr = page.frame_locator("#wsFrame")
    await settle()
    await fr.locator("#b").click(timeout=15000)
    await fr.locator("#b").click()
    assert await fr.locator("#t").inner_text() == "Klik: 2"
    bg = await fr.locator("body").evaluate("b => getComputedStyle(b).backgroundColor")
    assert bg == "rgb(17, 24, 39)", bg
    assert await page.evaluate("document.querySelector('#wsFrame').contentDocument") is None, "iframen deler origin med appen"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-2-vis.png"))

    # 3) Editoren ændrer siden live
    await tab("code")
    await page.click(".web-file[data-f='style.css']")
    await page.fill("#wsEditor textarea", "body { background: rgb(1, 2, 3); color: white; }\n")
    assert "tk-" in await page.inner_html("#wsEditor .wed-hl")
    assert await page.locator("#wsEditor textarea").evaluate("e => getComputedStyle(e).backgroundColor") == "rgba(0, 0, 0, 0)", "feltet dækker for koden"
    await tab("view")
    await page.wait_for_function("(() => { try { return true } catch(e) { return false } })()")
    await page.wait_for_timeout(1200)
    if mobile: await page.click("#wsReload")
    await page.wait_for_timeout(500)
    bg = await page.frame_locator("#wsFrame").locator("body").evaluate("b => getComputedStyle(b).backgroundColor")
    assert bg == "rgb(1, 2, 3)", bg

    # 4) Ny side via chatten; link i forhåndsvisningen skifter side
    await tab("chat")
    st["replies"] = [json.dumps(PLAN_OM), OM]
    await page.fill("#wsIn", "Tilføj en om-side")
    await page.click("#wsSend")
    await agent_done()
    await tab("view")
    await settle()
    await page.frame_locator("#wsFrame").locator("a[href='om.html']").click(timeout=15000)
    await page.wait_for_function("document.querySelector('#wsPage').value === 'om.html'")
    assert await page.frame_locator("#wsFrame").locator("#om").inner_text(timeout=10000) == "Om os"

    # 5) Mobil-størrelse
    if not mobile: await page.click("[data-dev=mobil]")
    w = "390px" if mobile else await page.evaluate("document.querySelector('#wsFrame').style.width")
    assert w == "390px", w
    if not mobile: await page.click("[data-dev=fuld]")

    # 6) Fortryd om-siden
    await tab("chat")
    page.once("dialog", lambda d: asyncio.ensure_future(d.accept()))
    await page.locator("[data-restore]").last.click()
    await page.wait_for_function("!document.querySelector('.web-file[data-f=\"om.html\"]')")

    # 7) Udgiv: opret repo → Live
    await page.click("#wsPub")
    await page.click(".wlink-more > summary"); await page.wait_for_selector("#wsDoCreate")
    await page.fill("#wsRepo", "klikker")
    assert "renegardos.github.io/klikker" in await page.inner_text("#wsAddr")
    await page.click("#wsDoCreate")
    await page.wait_for_selector(".web-deploy a", timeout=30000)
    assert set(st["created"]["files"]) >= {"index.html", "style.css", "script.js"}
    assert "om.html" not in st["created"]["files"]
    await page.click(".web-sheet [data-close]")
    assert await page.locator(".web-top .web-live").count() == 1
    # 8) Ret og udgiv ændringer → kun den ændrede fil
    await tab("code")
    await page.click(".web-file[data-f='script.js']")
    await page.fill("#wsEditor textarea", "console.log('ny');\n")
    await page.click("#wsPub")
    await page.wait_for_selector("#wsDoPush:not([disabled])")
    await page.click("#wsDoPush")
    await page.wait_for_function("document.querySelector('.web-pubbox')?.textContent.includes('Udgivet')", timeout=20000)
    assert list(st["pushed"]["files"].keys()) == ["script.js"], st["pushed"]
    await page.click(".web-sheet [data-close]")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-3-kode.png"))

    # 9) React-skabelon: JSX + npm-pakker (kræver net eller JARVIS_CDN_DIR)
    if not os.environ.get("JARVIS_NO_CDN"):
        await new("react")
        await tab("view")
        fr = page.frame_locator("#wsFrame")
        await fr.locator("input[aria-label='Ny opgave']").fill("Køb skruer", timeout=30000)
        await fr.locator("form.add button").click()
        assert "Køb skruer" in await fr.locator(".list").inner_text()
        if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-4-react.png"))

    if SHOTS and mobile: await tab("code"); await page.screenshot(path=str(SHOTS / f"web-{name}-3-kode.png"))
    # 10) Peg og ret: tekst, farve, animation, flyt – uden AI
    n0 = len(st["prompts"])
    await new("premium")
    await tab("view")
    fr = page.frame_locator("#wsFrame")
    await fr.locator("h1.fx-in").wait_for(timeout=15000)
    await page.wait_for_timeout(1200)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-5-premium.png"))
    await page.click("#wsPick")
    await fr.locator(".lead").click()
    await page.wait_for_selector("#wpText")
    await page.fill("#wpText", "Ny tekst & <mere>")
    await page.dispatch_event("#wpText", "change")
    await page.wait_for_function("document.querySelector('#wpText')")
    assert await fr.locator(".lead").inner_text(timeout=10000) == "Ny tekst & <mere>"
    await page.wait_for_timeout(700)
    await page.locator("[data-css=color]").evaluate("e => { e.value = '#ff0000'; e.dispatchEvent(new Event('change', { bubbles: true })); }")
    await page.wait_for_timeout(700)
    assert await fr.locator(".lead").evaluate("b => getComputedStyle(b).color") == "rgb(255, 0, 0)"
    if not await page.locator(".wp-fx[open]").count(): await page.click(".wp-fx summary")
    await page.click("[data-fxid=typing]")
    await page.wait_for_selector("[data-fxid=typing][aria-pressed=true]")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-6-ret.png"))
    assert await fr.locator(".lead[data-fx~=typing]").count() == 1
    await page.click("[data-pa=del]")
    await page.wait_for_function("!document.querySelector('#wpText')")
    await page.wait_for_timeout(700)
    assert await fr.locator(".lead").count() == 0
    # Bed Jarvis ændre netop elementet
    await fr.locator("h1").click()
    await page.wait_for_selector("#wpAsk")
    st["replies"] = [json.dumps({"summary": "Ny overskrift.", "files": [{"path": "index.html", "action": "edit", "why": "h1"}]}),
                     "@@FIND\n<h1 data-fx=\"words\">Rum, der føles rigtige</h1>\n@@NY\n<h1 data-fx=\"zoom\">Bedre rum</h1>\n@@SLUT"]
    await page.fill("#wpIn", "gør den kortere")
    turns["n"] = 0
    await page.click("#wpAsk button")
    await agent_done()
    assert "@@FIND" in st["prompts"][n0 + 1]["messages"][0]["content"] and "Rum, der føles rigtige" in st["prompts"][n0]["messages"][1]["content"]
    assert "gør den kortere" in await page.inner_text("#wsMsgs .wm.user")
    await tab("view")
    assert await fr.locator("h1").inner_text(timeout=10000) == "Bedre rum"
    assert await fr.locator(".services").count() == 1, "resten af filen skal være urørt"
    # 11) Tjek og fuld skærm
    await act("check")
    await page.wait_for_selector(".wa-score b", timeout=20000)
    score = int(await page.inner_text(".wa-score b"))
    if SHOTS: await page.wait_for_timeout(900); await page.screenshot(path=str(SHOTS / f"web-{name}-7-tjek.png"))
    assert score >= 95, await page.inner_text("#wsAudit")
    await page.click(".web-sheet [data-close]")
    if not mobile:
        await page.click("#wsFull")
        box = await page.locator(".web-view").bounding_box()
        assert box["x"] == 0 and box["y"] == 0 and box["height"] >= viewport["height"] - 1, box
        await page.click("#wsFull"); await page.wait_for_timeout(400)
    else:           # telefonen: siden fylder mindst to tredjedele af skærmen
        box = await page.locator("#wsStage").bounding_box()
        assert box["width"] == viewport["width"] and box["height"] >= viewport["height"] * .66, box
    # 12) Animér en almindelig side med ét tryk, og fjern det igen
    await new("landing")
    await tab("view")
    await act("live"); await page.click("[data-l=vild]")
    await fr.locator("h1[data-fx=words].fx-in").wait_for(timeout=15000)
    assert await page.locator(".web-file[data-f='fx.js']").count() == 1
    if SHOTS: await page.wait_for_timeout(1200); await page.screenshot(path=str(SHOTS / f"web-{name}-8-vild.png"))
    await act("live"); await page.click("[data-l=off]")
    await page.wait_for_function("!document.querySelector(\".web-file[data-f='fx.js']\")")
    # 13) Mobilapp-skabelonen og browserens tilbage-knap
    await new("mobilapp")
    await tab("view")
    await fr.locator(".habit").first.click(timeout=15000)
    assert (await fr.locator(".ring b").inner_text()).startswith("1 af 3")
    if SHOTS: await page.wait_for_timeout(900); await page.screenshot(path=str(SHOTS / f"web-{name}-9-app.png"))
    await fr.locator("[data-tab=uge]").click()
    await fr.locator(".bars > div").nth(6).wait_for(timeout=10000)
    ov = await page.evaluate("document.documentElement.scrollWidth - innerWidth")
    assert ov <= 0, f"vandret rul {ov}"

    # 14) Sektion, stil, ny side, søg og erstat, fortryd og gentag
    await new("landing", "Rent")
    await page.click("#wsSec")
    if SHOTS: await page.wait_for_timeout(400); await page.screenshot(path=str(SHOTS / f"web-{name}-10-sektioner.png"))
    await page.click("[data-sec=priser]")
    await fr.locator(".jx-prices").wait_for(timeout=15000)
    await page.wait_for_selector("#wsPick[aria-pressed=true]")
    await page.wait_for_timeout(900)
    await fr.locator(".jx-prices .top h3").click()
    await page.wait_for_selector("#wpText"); assert await page.input_value("#wpText") == "Mellem"
    await page.click("[data-pa=close]")
    await page.click("#wsStyle")
    await page.click("[data-v=guld]"); await page.click("[data-v=klassisk]")
    await page.wait_for_timeout(1200)
    assert await fr.locator("body").evaluate("b => getComputedStyle(b).backgroundColor") == "rgb(15, 14, 11)"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-11-stil.png"))
    # læsbarhed: ingen tekst må have for lav kontrast mod sin egen ensfarvede baggrund i det mørke tema
    low = await fr.locator("body").evaluate("""b => { const L = c => { const v = c.match(/[\\d.]+/g).slice(0,3).map(x => (x/=255) <= .03928 ? x/12.92 : ((x+.055)/1.055)**2.4); return .2126*v[0]+.7152*v[1]+.0722*v[2]; };
      const out = []; for (const e of b.querySelectorAll('h1,h2,h3,p,a,button,label,summary,li,small')) { if (!e.innerText?.trim() || !e.offsetWidth) continue; let n = e, bg; while (n) { const s = getComputedStyle(n); if (s.backgroundImage !== 'none') { bg = null; break; } bg = s.backgroundColor; if (!/, 0\\)|transparent/.test(bg) && !/color\\(/.test(bg)) break; bg = null; n = n.parentElement; } if (!bg) continue; const c = getComputedStyle(e).color; if (/color\\(/.test(c)) continue; const a = L(c), d = L(bg), k = (Math.max(a,d)+.05)/(Math.min(a,d)+.05); if (k < 3) out.push(e.tagName + ':' + e.innerText.slice(0,30) + ':' + k.toFixed(1)); } return out; }""")
    assert not low, low
    await page.click(".web-sheet [data-close]")
    await page.click("#wsUndo")
    await page.wait_for_function("!document.querySelector(\".web-file[data-f='tema.css']\")")
    await page.click("#wsRedo")
    await page.wait_for_function("document.querySelector(\".web-file[data-f='tema.css']\")")
    await page.click("#wsMenu"); await page.click("[data-a=pages]")
    await page.fill("#pgName", "Om os"); await page.click("#pgNew button")
    await page.wait_for_function("document.querySelector('#wsPage').value === 'om-os.html'")
    assert await fr.locator("h1").inner_text(timeout=10000) == "Om os"
    if SHOTS: await page.wait_for_timeout(900); await page.screenshot(path=str(SHOTS / f"web-{name}-12-side.png"))
    if mobile: await page.select_option("#wsPage", "index.html")
    else: await page.click("#wsPrev")
    await page.wait_for_function("document.querySelector('#wsPage').value === 'index.html'")
    await page.click("#wsMenu"); await page.click("[data-a=find]")
    await page.fill("#sqQ", "Klar Rengøring"); await page.fill("#sqTo", "Success Cleaning"); await page.click("#sqDo")
    await page.wait_for_function("document.querySelector('#sqOut').textContent.includes('Ingen fundet')")
    await page.click(".web-sheet [data-close]")
    await page.click("#wsMenu"); await page.click("[data-a=cps]"); await page.locator("[data-df]").first.click()
    await page.wait_for_selector(".dif .da")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-13-forskel.png"))
    while await page.locator(".web-sheet [data-close]").count(): await page.locator(".web-sheet [data-close]").last.click()
    # 15) 3D-skabelonen tegner rigtigt (Three.js fra appens egen kopi)
    await page.route("https://esm.sh/three", lambda r: r.fulfill(status=200, body=(ROOT / "vendor/three.module.min.js").read_bytes(), headers={"content-type": "text/javascript", "access-control-allow-origin": "*"}))
    await new("tred", "Lampe")
    await page.wait_for_timeout(3500)
    assert "fejl" not in (await page.inner_text("#wsLogCount")), await page.inner_text("#wsLogs")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-14-3d.png"))
    # 16) Byg efter et billede: farverne måles, beskrivelsen sendes videre
    await page.click("#wsBack")
    st["replies"] = ["Mørk top med stor overskrift og en orange knap.", json.dumps(PLAN_OM), OM]
    n1 = len(st["prompts"])
    png = await page.evaluate("(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#f07818'; x.fillRect(0, 0, 200, 200); return c.toDataURL('image/png').split(',')[1]; })()")
    import base64
    await page.set_input_files("#wsShot", {"name": "skitse.png", "mimeType": "image/png", "buffer": base64.b64decode(png)})
    await page.wait_for_function("document.querySelector('#wsShotTxt').textContent.includes('klar')")
    await page.click("#wsStart button[type=submit]")
    await page.wait_for_function("document.querySelectorAll('#wsMsgs .wm.user').length === 1 && !document.querySelector('.wm.bot.live')", timeout=60000)
    assert "image_url" in json.dumps(st["prompts"][n1]) and "orange knap" in json.dumps(st["prompts"][n1 + 1], ensure_ascii=False) and "#f07818" in json.dumps(st["prompts"][n1 + 1])

    # 16b) Ny hjemmeside: fortæl → vælg udseende med eget navn → teksterne skrives → skift udseende → egne rettelser bevares
    await page.click("#wsBack")
    await page.click("[data-kind=side]")
    st["replies"] = [json.dumps({"loefte": "Rent hjem i Viborg", "under": "Vi gør rent i <b>Viborg</b>.", "ydelser": [{"t": "kun én", "b": "x"}]})]
    await page.fill("#wsIdea", "Rengøring for private og firmaer")
    await page.click("#wsStart button[type=submit]")
    await page.fill(".wiz [name=name]", "Success Cleaning"); await page.fill(".wiz [name=phone]", "12 34 56 78")
    await page.click(".wiz-form button[type=submit]")
    first = page.locator(".wiz-kits article").first
    assert "Frisk" in await first.inner_text()          # rengøring får det friske udseende først
    await page.frame_locator(".wiz-kits article:first-child iframe").locator(".logo").wait_for(state="attached", timeout=10000)
    assert await page.frame_locator(".wiz-kits article:first-child iframe").locator(".logo").inner_text() == "Success Cleaning"
    if SHOTS: await page.wait_for_timeout(700); await page.screenshot(path=str(SHOTS / f"web-{name}-18-udseende.png"))
    await first.locator(".btn").click()
    await page.wait_for_function("document.querySelector('#wsMsgs')?.textContent.includes('Teksterne er på plads')", timeout=20000)
    try:
        await fr.locator("h1", has_text="Rent hjem i Viborg").wait_for(timeout=15000)
    except Exception:
        print("DBG", await page.evaluate("import('./core.js').then(m => [m.state.projects[0].files['index.html'].match(/<h1.*h1>/)?.[0], document.querySelector('#wsFrame').srcdoc.match(/<h1.*h1>/)?.[0], document.querySelector('#wsMsgs').innerText])"), await fr.locator("h1").evaluate("e => [e.outerHTML, getComputedStyle(e).visibility, JSON.stringify(e.getBoundingClientRect())]")); raise
    assert "Vi gør rent i Viborg." in await fr.locator(".hero").inner_text() and await fr.locator(".bento li").count() == 4
    assert await page.locator("#wsPick[aria-pressed=true]").count() == 1
    await settle()
    await fr.locator("h1").click(); await page.wait_for_selector("#wpText")
    await page.click("[data-pa=close]")
    await page.click("#wsMenu"); await page.click("[data-a=kit]")
    await page.locator(".wiz-kits article", has_text="Solid").locator(".btn").click()
    await fr.locator(".table li").nth(3).wait_for(timeout=15000)
    await fr.locator("h1", has_text="Rent hjem i Viborg").wait_for(timeout=15000)
    await page.click("#wsUndo")
    await fr.locator(".bento").wait_for(timeout=15000)
    # 16c) Spil og programmer virker
    await new("murbryder"); await fr.locator("#spil").click(); await page.wait_for_timeout(600)
    assert not await fr.locator("#menu").is_visible()
    await new("loeb3d"); await fr.locator("#spil").click(timeout=15000); await page.wait_for_timeout(1500)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-19-spil.png"))
    assert "fejl" not in await page.evaluate("document.querySelector('#wsLogCount').textContent"), await page.evaluate("document.querySelector('#wsLogs').textContent")
    if mobile:      # studiet skal ligge præcis over skærmen, også når forsiden var rullet ned
        q = await page.locator(".web").bounding_box(); assert abs(q["y"]) < 1 and abs(q["height"] - viewport["height"]) < 2, q
    await new("tilbud"); await fr.locator("#ny").click()
    await fr.locator("[data-l=antal]").fill("3"); await fr.locator("[data-l=pris]").fill("1.250,50")
    assert "4.689,38" in await fr.locator("#sum .ialt").inner_text(), await fr.locator("#sum").inner_text()
    await new("tavle")
    a = await fr.locator("[data-kort]").first.bounding_box(); b = await fr.locator("[data-kol]").nth(1).bounding_box()
    if not mobile:
        await page.mouse.move(a["x"] + 30, a["y"] + 15); await page.mouse.down(); await page.mouse.move(b["x"] + 60, b["y"] + 80, steps=8); await page.mouse.up()
        await page.wait_for_timeout(400)
        assert await fr.locator("[data-kol]").nth(1).locator("[data-kort]").count() == 1
    # 17) Nye sektioner og beskeder til Jarvis
    await new("premium", "Firma")
    for sec in ("forside", "historie", "rulleband", "hold"):
        await page.click("#wsSec"); await page.click(f"[data-sec={sec}]"); await page.wait_for_timeout(300)
    await page.click("[data-pa=close]")
    await fr.locator(".jx-story article").nth(2).wait_for(timeout=15000)
    if SHOTS:
        await fr.locator(".jx-hero").scroll_into_view_if_needed(); await page.wait_for_timeout(1500); await page.screenshot(path=str(SHOTS / f"web-{name}-15-forside.png"))
        await fr.locator(".jx-story article").nth(1).scroll_into_view_if_needed(); await page.wait_for_timeout(700); await page.screenshot(path=str(SHOTS / f"web-{name}-16-historie.png"))
    await page.click("#wsMenu"); await page.click("[data-a=forms]"); await page.click("#fmOn")
    await page.wait_for_function("document.querySelector(\".web-file[data-f='form.js']\")")
    # i forhåndsvisningen sendes der ikke rigtigt
    await page.click("#wsTry"); await settle()
    await fr.locator("[name=navn]").fill("Test"); await fr.locator("[name=svar]").fill("x"); await fr.locator("[name=besked]").fill("y")
    await fr.locator("form .btn").click()
    await fr.locator("[data-jarvis-svar]").wait_for(timeout=8000)
    assert "Prøve" in await fr.locator("[data-jarvis-svar]").inner_text()
    # på den udgivne side sendes beskeden
    files = await page.evaluate("import('./core.js').then(m => m.state.projects[0].files)")
    site = await ctx.new_page(); sent = []
    async def sitefile(r):
        f = r.request.url[len("http://site.test/"):] or "index.html"
        await r.fulfill(status=200 if f in files else 404, body=files.get(f, ""), headers={"content-type": mimetypes.guess_type(f)[0] or "text/plain"})
    async def formpost(r):
        sent.append((r.request.method, r.request.headers.get("content-type", ""), r.request.post_data)); await r.fulfill(status=200, body=json.dumps({"ok": True, "text": "Tak for din besked."}), headers={"content-type": "application/json", "access-control-allow-origin": "*"})
    await site.route("http://site.test/**", sitefile); await site.route("**/api/form/**", formpost)
    await site.goto("http://site.test/index.html")
    await site.fill("[name=navn]", "Anna"); await site.fill("[name=svar]", "a@b.dk"); await site.fill("[name=besked]", "Hej æøå"); await site.click("form .btn")
    await site.wait_for_function("document.querySelector('[data-jarvis-svar]')?.textContent.includes('Tak')")
    from urllib.parse import parse_qs
    assert len(sent) == 1 and sent[0][0] == "POST" and "urlencoded" in sent[0][1] and parse_qs(sent[0][2])["besked"] == ["Hej æøå"], sent
    assert site.url == "http://site.test/index.html" and await site.input_value("[name=navn]") == ""
    await site.close()
    await page.click("#wsBack")
    await page.click("#wsInbox button")
    await page.wait_for_selector(".ib article")
    assert "Anna <b>" in await page.inner_text(".ib") and await page.locator(".ib a[href='mailto:anna@firma.dk']").count() == 1 and await page.locator(".ib a[href='tel:12345678']").count() == 1
    if SHOTS: await page.screenshot(path=str(SHOTS / f"web-{name}-17-beskeder.png"))
    await page.click(".web-sheet [data-close]")

    errors = [e for e in errors if "sandboxed" not in e and "opdater is not defined" not in e]   # den bevidste fejl kørte i sandkassen
    assert not errors, errors
    print(f"{name}: OK ({len(st['prompts'])} AI-kald)")
    await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await run(browser, "computer", {"width": 1440, "height": 900}, False)
        await browser.close()


asyncio.run(main())
