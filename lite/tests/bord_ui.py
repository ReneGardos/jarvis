"""Browsertest: Bordet – paneler, der kommer frem med ord og sættes ind i hinanden.

Falsk AI. Tjekker på computer og telefon:
  1. Chatten: "Lav en graf med …" åbner Bordet med grafen – uden AI.
  2. "Lav en 3D-tegning af et hus" → 3D-panel uden AI. "Lav en pdf" → dokument.
  3. "Sæt grafen og tegningen ind i pdf'en" → begge er i dokumentet; siden ændrer sig, når grafen rettes.
  4. PDF'en gemmes, kan åbnes og har titel og billeder.
  5. "Lav grafen om til en lagkage", "luk grafen" (billedet bliver i dokumentet), "fortryd", "ryd op".
  6. Computer: træk et panel over dokumentet = sat ind; træk i hjørnet = større.
  7. AI: "lav en pdf om solceller" skriver dokumentet; en sætning uden for reglerne går til planlæggeren.
  8. Fra Lærredet: "lav en graf …" tager tegningen med over. Genindlæsning husker bordet.
Kør:  python lite/tests/bord_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, io, json, math, mimetypes, pathlib, struct, sys, tempfile, wave
from playwright.async_api import async_playwright
from pypdf import PdfReader

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5207/"
DOC = {"title": "Solceller", "subtitle": "Kort fortalt", "sections": [{"title": "Hvad er det", "md": "Solceller laver lys om til strøm."}, {"title": "Fordele", "items": ["Stille", "Holdbare"]}]}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


def sse(text):
    return "".join("data: " + json.dumps(p, ensure_ascii=False) + "\n\n" for p in [{"text": text[:30]}, {"text": text[30:]}, {"done": {"finish": "stop"}}])


def speech_wav(path):
    rate = 48000
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        frames = bytearray()
        for i in range(int(rate * 5.5)):
            t = i / rate
            a = 0.0
            if 1.5 <= t < 2.9:
                u = (t - 1.5) % 0.24
                syl = math.sin(math.pi * u / 0.18) if u < 0.18 else 0
                a = 0.35 * syl * (0.6 * math.sin(2 * math.pi * 190 * t) + 0.3 * math.sin(2 * math.pi * 870 * t) + 0.1 * math.sin(2 * math.pi * 2300 * t))
            frames += struct.pack("<h", int(max(-1, min(1, a)) * 32000))
        w.writeframes(bytes(frames))


FAKE_TTS = """
(() => {
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => [], cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
    speak(u) { setTimeout(() => { u.onstart && u.onstart({}); setTimeout(() => { u.onend && u.onend({}); }, 400); }, 20); } };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = window.SpeechSynthesisUtterance || function (t) { this.text = t; };
})();
"""


async def voice(p, wav):
    """Hele vejen med mikrofonen: sætningerne kommer fra talegenkendelsen, mens Jarvis lytter videre."""
    browser = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={wav}", "--autoplay-policy=no-user-gesture-required"])
    ctx = await browser.new_context(viewport={"width": 820, "height": 1180}, service_workers="block"); await ctx.grant_permissions(["microphone"], origin=BASE.rstrip("/"))
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));" + FAKE_TTS)
    page = await ctx.new_page(); errors, heard = [], []; page.on("pageerror", lambda e: errors.append(str(e)))
    # René på iPad 23/12: de sætninger, der gik galt
    first = ["Åben lærede.", "Jeg vil gerne have, at du tegner en raket.", "Kan du gøre den rød?"]
    todo = first + ["Åben bordet."]
    # og på iPhone kl. 23.44: ordret, hvad talegenkendelsen skrev
    phone = ["Tejn Reket", "Læv et billede, Henrik Hedt."]
    second = ["Lav en graf med januar 10, februar 20 og marts 35.", "Lav en 3D-tegning af en bil.", ("Lover en PD F.", ["Lav en PDF."]), "Sæt grafen og tegningen ind i PDF'en.", "Vis dokumentet."]

    async def stt(route):
        text = todo.pop(0) if todo else ""
        text, alts = text if isinstance(text, tuple) else (text, []); assert "alt=1" in route.request.url
        if text: heard.append(text)
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"text": text, "alts": alts, "model": "falsk", "q": {"sec": 1.4}}))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=500 if "/api/tts" in r.request.url else 200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    tolk = []
    async def chat(route):
        m = json.loads(route.request.post_data or "{}").get("messages", [])
        if "Du retter dansk tale" in str(m[0].get("content")): tolk.append(m[-1]["content"]); out = '{"ordre":"tegn en raket","sikker":88}'
        else: out = '{"memories":[]}'
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body=sse(out))
    await page.route("**/api/chat", chat)
    await page.route("**/api/stt**", stt)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("Promise.all([import('./core.js'), import('./app.js'), import('./voice.js'), import('./bord-ui.js')]).then(([c, a, v, b]) => { window.__v = v; window.__bd = b; c.state.settings.voiceEngine = 'device'; c.state.settings.voiceBrief = false; a.go('home'); })")
    await page.wait_for_function("window.__v"); await page.evaluate("window.__v.voiceTap()")
    await page.wait_for_selector(".bord", timeout=60000)
    sk = await page.evaluate("import('./sketch-ui.js').then((m) => m.snapshot().scene)"); assert sk["objects"].get("raket"), (heard, list(sk["objects"]))
    # forfra fra talesiden: "Tejn Reket" uden AI, og "Læv et billede, Henrik Hedt." gennem tolken
    for t in phone:
        await page.evaluate("window.__v.stopVoice()"); await page.evaluate("window.__bd.hear('luk alt', { quiet: true })"); await page.evaluate("import('./app.js').then((m) => m.go('voice'))"); await page.wait_for_function("!document.querySelector('.bord')")
        todo.append(t); await page.evaluate("window.__v.voiceTap()")
        await page.wait_for_function("window.__bd.snapshot().board.panels[0]?.scene?.objects.raket && document.querySelector('.bord')", timeout=60000)
    assert len(tolk) == 1 and "Henrik Hedt" in tolk[0], tolk
    await page.evaluate("window.__bd.hear('luk alt', { quiet: true })"); todo += second
    try:
        await page.wait_for_function("(() => { const b = window.__bd.snapshot().board, d = b.panels.find((p) => p.kind === 'dok'); return b.panels.length === 3 && d.doc.sections.length === 2 && b.focus === d.id && !!document.querySelector('.bord'); })()", timeout=90000)
    except Exception:
        raise AssertionError((heard, await page.evaluate("window.__bd.snapshot().board")))
    assert await page.locator("#vMini").count() == 0, "stemmebjælken dækker knapperne"; assert await page.locator('[data-bd="stop"]').is_visible(); await page.locator('[data-bd="stop"]').click(); assert await page.evaluate("document.body.dataset.voice") == "off"
    assert not errors, errors
    print("ok tale", heard); await browser.close()


async def run(p, name, viewport, touch):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));delete Navigator.prototype.share;delete Navigator.prototype.canShare;")
    page = await ctx.new_page()
    errors, ai = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        msgs = json.loads(route.request.post_data or "{}").get("messages", [])
        s = json.dumps(msgs, ensure_ascii=False)
        out = '{"memories":[]}'
        if "Du tegner på et lærred" in s:
            ai.append("andet"); out = '{"andet":true}'
        elif "færdigt dokument" in s:
            ai.append("dok"); out = json.dumps(DOC, ensure_ascii=False)
        elif "dygtig grafisk designer" in s:
            ai.append("design"); out = json.dumps({"title": "Julefrokost", "format": "a5", "pages": [{"bg": "#7b1e22", "els": [{"id": "titel", "type": "text", "x": 40, "y": 80, "w": 480, "h": 90, "text": "Julefrokost", "size": 64, "color": "#ffffff"}]}]}, ensure_ascii=False)
        elif "Du retter et design" in s:
            ai.append("ret"); out = json.dumps({"update": [{"id": "titel", "color": "#e9c46a"}]})
        elif "Du er Jarvis. Svar René" in s:
            ai.append("svar"); out = "En kubikmeter er **1.000 liter**."
        elif "Du er Jarvis og styrer" in s or '"op"' in s or '\\"op\\"' in s:
            ai.append("plan"); out = json.dumps({"say": "Klar", "do": [{"op": "new", "kind": "graf", "title": "Budget", "chart": {"type": "pie", "title": "Budget", "items": [["Husleje", 5000], ["Mad", 3000]]}}]}, ensure_ascii=False)
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body=sse(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}") if "/api/chat" not in r.request.url else r.fallback())

    async def ready():
        await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
        await page.evaluate("import('./bord-ui.js').then((m) => { window.__bd = m; })")
        await page.wait_for_function("window.__bd")
    await page.goto(BASE + "index.html"); await ready()
    B = lambda: page.evaluate("window.__bd.snapshot().board")
    say = lambda t: page.evaluate("(t) => window.__bd.hear(t)", t)
    kinds = lambda b: [q["kind"] for q in b["panels"]]
    async def shot(n):
        if SHOTS:
            await page.wait_for_timeout(900); await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))
    async def seen(top):
        """Panelets top er synlig under topbjælken (telefon)."""
        y = None
        for _ in range(60):
            y = await page.evaluate("(() => { const e = document.querySelector('.bd-panel.active .bd-head'); return [e.getBoundingClientRect().top, scrollY, document.scrollingElement.scrollHeight, innerHeight, e.parentNode.dataset.kind, document.querySelector('.bord').dataset.focus, [...document.querySelectorAll('.bd-panel')].map((q) => q.dataset.kind + ':' + Math.round(q.getBoundingClientRect().height)).join()]; })()")
            if 50 <= y[0] < top: return
            await page.wait_for_timeout(250)
        raise AssertionError(f"panelet er ikke synligt: {y}")
    INK = "(k) => { const c = document.querySelector(`.bd-panel[data-kind=${k}] canvas`); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4 * 37) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0; return h; }"

    # 1 – fra chatten
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#input", timeout=20000)
    await page.fill("#input", "Lav en graf med januar 10, februar 20 og marts 35"); await page.press("#input", "Enter")
    await page.wait_for_selector('.bd-panel[data-kind="graf"] canvas', timeout=20000)
    b = await B(); assert [x["value"] for x in b["panels"][0]["chart"]["items"]] == [10, 20, 35], b; assert not ai, ai
    # 2
    await say("Lav en 3D-tegning af et hus"); await page.wait_for_selector(".bd-body[data-ready] .bd-3d canvas", timeout=40000)
    b = await B(); assert kinds(b) == ["graf", "model"] and b["panels"][1]["form"]["kind"] == "hus", b; assert not ai, ai
    await say("lav en pdf"); await page.wait_for_selector(".bd-page", timeout=20000); await page.wait_for_timeout(500)
    tom = await page.evaluate(INK, "dok"); await shot("1-tre")
    if name == "telefon":
        await seen(200)
    if name == "telefon":
        await page.evaluate("window.__bd.hear('vis dokumentet')"); await page.wait_for_timeout(400); await page.evaluate("scrollBy(0, 66)")
        await seen(200); await say("vis det hele")
    # 3
    await say("sæt grafen og tegningen ind i pdf'en"); await page.wait_for_timeout(1500)
    b = await B(); assert [s.get("ref") for s in b["panels"][2]["doc"]["sections"]] == ["p1", "p2"], b["panels"][2]["doc"]
    cut = await page.evaluate("[...document.querySelectorAll('.bd-panel [data-a=close]')].filter((b) => b.getBoundingClientRect().right > b.closest('.bd-panel').getBoundingClientRect().right).length"); assert not cut, "luk-knappen er klippet af"
    med = tom
    for _ in range(60):   # vent, til siden er tegnet om – på en langsom maskine tager det mere end halvandet sekund
        med = await page.evaluate(INK, "dok")
        if med != tom: break
        await page.wait_for_timeout(250)
    assert med != tom; await shot("2-sat-ind")
    await say("tilføj april 50 til grafen"); await page.wait_for_timeout(1500)
    b = await B(); assert len(b["panels"][0]["chart"]["items"]) == 4, b["panels"][0]["chart"]
    assert await page.evaluate(INK, "dok") != med, "dokumentet følger grafen"
    # 4
    async with page.expect_download(timeout=30000) as dl:
        await say("gem pdf'en")
    data = pathlib.Path(await (await dl.value).path()).read_bytes(); pdf = PdfReader(io.BytesIO(data))
    assert (await dl.value).suggested_filename.endswith(".pdf") and sum(len(q.images) for q in pdf.pages) >= 2, [len(q.images) for q in pdf.pages]
    if SHOTS: (SHOTS / f"{name}.pdf").write_bytes(data)
    # 5
    await say("lav grafen om til en lagkage"); await page.wait_for_timeout(300); assert (await B())["panels"][0]["chart"]["type"] == "pie"
    await say("luk grafen"); b = await B(); assert kinds(b) == ["model", "dok"] and b["panels"][1]["doc"]["sections"][0].get("image"), b["panels"][1]["doc"]
    await say("fortryd"); assert len((await B())["panels"]) == 3
    await say("vis grafen"); assert (await B())["focus"] == "p1"; await shot("3-fokus"); await say("vis det hele"); assert not (await B())["focus"]
    # 6
    if not touch:
        await say("lav en graf med a 1 og b 2"); await say("ryd op"); await page.wait_for_timeout(600)
        nid = (await B())["panels"][-1]["id"]
        h = await page.locator(f'.bd-panel[data-id="{nid}"] .bd-title').bounding_box(); d = await page.locator('.bd-panel[data-kind="dok"] .bd-body').bounding_box()
        await page.mouse.move(h["x"] + 10, h["y"] + 8); await page.mouse.down(); await page.mouse.move(d["x"] + d["width"] / 2, d["y"] + d["height"] / 2, steps=8)
        assert await page.locator(".bd-panel.drop").count() == 1; await page.mouse.up(); await page.wait_for_timeout(900)
        b = await B(); doc = next(q for q in b["panels"] if q["kind"] == "dok"); assert nid in [s.get("ref") for s in doc["doc"]["sections"]], doc["doc"]
        g = await page.locator('.bd-panel[data-id="p1"] .bd-size').bounding_box(); w0 = b["panels"][0]["w"]
        await page.mouse.move(g["x"] + 12, g["y"] + 12); await page.mouse.down(); await page.mouse.move(g["x"] - 60, g["y"] - 40, steps=4); await page.mouse.up()
        assert next(q for q in (await B())["panels"] if q["id"] == "p1")["w"] < w0 - 0.02
    # 7
    await say("luk alt"); assert not (await B())["panels"]
    await say("lav en pdf om solceller"); await page.wait_for_timeout(700); b = await B(); assert ai == ["dok"] and b["panels"][0]["doc"]["title"] == "Solceller", (ai, b)
    await say("kan du hjælpe mig med at overskue hvad jeg bruger penge på"); b = await B(); assert ai == ["dok", "plan"] and kinds(b) == ["dok", "graf"], (ai, kinds(b)); await shot("4-ai")
    x, y = b["panels"]; assert x["x"] + x["w"] <= y["x"] + .001 or y["x"] + y["w"] <= x["x"] + .001 or x["y"] + x["h"] <= y["y"] + .001 or y["y"] + y["h"] <= x["y"] + .001, "panelerne ligger oven i hinanden"
    if name == "telefon":
        await seen(500)
    # 9 – det samlede bord: tegning, design, svar og egne lister, uden at skifte side
    ai.clear(); await say("luk alt"); await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#input")
    await page.fill("#input", "Jeg vil gerne have, at du tegner en raket"); await page.press("#input", "Enter")
    await page.wait_for_selector('.bd-panel[data-kind="tegning"]', timeout=20000); await page.wait_for_function("window.__bd.snapshot().board.panels[0]?.scene.objects.raket"); assert not ai, ai
    await say("lav en flyer til julefrokosten"); await say("gør titlen guld")
    b = await B(); d = b["panels"][1]["design"]; assert b["panels"][1]["kind"] == "design" and d["pages"][0]["els"][0]["color"] == "#e9c46a" and ai == ["design", "ret"], (ai, d)
    await say("hvor mange liter er en kubikmeter?"); assert "1.000 liter" in (await B())["panels"][2]["md"]
    await page.evaluate("import('./core.js').then((c) => { c.state.tasks = [{ id: 'x', title: 'Ring til Hansen', done: false, due: '2026-01-02T10:00' }]; })")
    await say("vis mine opgaver"); await page.wait_for_function("document.querySelector('.bd-list')?.textContent.includes('Ring til Hansen')", timeout=8000); await shot("5-samlet")
    cut = await page.evaluate("[...document.querySelectorAll('.bd-panel .bd-cv, .bd-panel .design .bd-page')].filter((c) => { const a = c.getBoundingClientRect(), b = c.closest('.bd-body').getBoundingClientRect(); return a.height > b.height + 2 || a.width > b.width + 2; }).length"); assert not cut, "tegning eller design er skåret af"
    await say("saml det hele i en pdf"); await page.wait_for_timeout(1200); b = await B(); assert [q["kind"] for q in b["panels"]] == ["tegning", "design", "svar", "liste", "dok"] and len(b["panels"][4]["doc"]["sections"]) == 4, b["panels"][4]
    await say("gør pdf'en grøn"); assert (await B())["panels"][4]["look"] == "natur"
    async with page.expect_download(timeout=30000) as dl:
        await say("gem pdf'en")
    txt = " ".join(q.extract_text() for q in PdfReader(io.BytesIO(pathlib.Path(await (await dl.value).path()).read_bytes())).pages); assert "Ring til Hansen" in txt and "1.000 liter" in txt, txt[:400]
    # ret tegningen selv på Lærredet, og kom tilbage med ændringen
    await say("ret tegningen selv"); await page.wait_for_selector("#skCanvas", timeout=15000); await page.evaluate("import('./sketch-ui.js').then((m) => m.hear('tilføj en sol på himlen'))")
    await page.locator(".bd-back").click(); await page.wait_for_function("window.__bd.snapshot().board.panels[0].scene.objects.sol && document.querySelector('.bord')", timeout=15000)
    assert await page.locator(".bd-back").count() == 0
    # 10 – rigtige mål: hus og møbel i 2D og 3D, uden AI
    await say("luk alt"); ai.clear(); await say("tegn et hus på 120 kvadratmeter med tre værelser"); await page.wait_for_selector(".bd-plan svg", timeout=20000); await shot("6-hus")
    b = await B(); assert b["panels"][0]["kind"] == "hus" and not ai, (ai, kinds(b)); await say("gør stuen 5 meter bred")
    pr = await page.evaluate("import('./core.js').then((c) => c.state.settings.cadProjects[0])"); assert pr["id"] == b["panels"][0]["projId"] and pr["model"]["walls"] == (await B())["panels"][0]["model"]["walls"], "gemt som projekt"
    await say("vis det i 3D"); await page.wait_for_selector(".bd-body[data-ready] .bd-3d canvas", timeout=40000); await shot("7-hus3d"); await say("tag taget af"); await page.wait_for_timeout(600); await shot("8-udentag")
    await say("tegn en reol på 80 gange 30 gange 200 i eg"); await page.wait_for_function("document.querySelectorAll('.bd-body[data-ready] .bd-3d canvas').length === 2", timeout=30000); await say("gør den 90 cm bred"); b = await B(); assert b["panels"][1]["spec"]["w"] == 900 and not ai, b["panels"][1]["spec"]; await shot("9-reol")
    await say("vis den i 2D"); await page.wait_for_selector('.bd-panel[data-kind="ting"] .bd-plan svg', timeout=8000); await say("lav en stykliste"); assert "side: 2000 × 300 × 18 mm" in (await B())["panels"][2]["md"]
    await say("saml det hele i en pdf"); await page.wait_for_timeout(2500); await shot("10-maalpdf")
    async with page.expect_download(timeout=40000) as dl:
        await say("gem pdf'en")
    data = pathlib.Path(await (await dl.value).path()).read_bytes(); assert sum(len(q.images) for q in PdfReader(io.BytesIO(data)).pages) >= 2
    if SHOTS: (SHOTS / f"{name}-maal.pdf").write_bytes(data)
    await say("vis huset som hologram"); await page.wait_for_selector("#holoCad", timeout=20000); await page.wait_for_timeout(1500); await shot("11-holo"); await say("fladt tag"); assert (await B())["panels"][0]["model"]["roof"]["type"] == "flat"; await page.wait_for_selector("#holoCad"); await page.evaluate("import('./holo-cad.js').then((m) => m.closeHologram())")
    await say("ret huset selv"); await page.wait_for_selector(".cad-app", timeout=20000); await page.locator(".bd-back").click(); await page.wait_for_selector(".bord", timeout=15000); assert not ai, ai
    # 11 – René 24/12: noget ANDET end tegningen, protest og et tomt dokument, der skrives bagefter
    await say("luk alt"); ai.clear(); await say("tegn en raket"); former = len((await B())["panels"][0]["scene"]["shapes"])
    await say("Gå ind og skriv et dokument i stedet for,"); b = await B(); assert kinds(b) == ["dok"] and not ai, (kinds(b), ai); assert "hvad skal der stå" in await page.inner_text("#bdSay")
    await shot("12-tomtdok"); await say("det skal handle om solceller"); b = await B(); assert b["panels"][0]["doc"]["title"] == "Solceller" and ai == ["dok"], (ai, b["panels"][0]["doc"])
    await say("nej, ikke det"); b = await B(); assert not b["panels"][0]["doc"]["sections"], b; await say("fortryd"); await say("luk alt"); ai.clear()
    await say("tegn en raket"); await say("Nej, jeg vil have en graf med a 1 og b 2"); b = await B(); assert kinds(b) == ["graf"], kinds(b)
    await say("luk alt"); await say("tegn en raket"); await say("lav den om til en pdf"); b = await B(); assert kinds(b) == ["tegning", "dok"] and b["panels"][1]["doc"]["sections"][0]["ref"] == b["panels"][0]["id"], b["panels"][1]
    # tegneren siger selv fra, og hjernen tager over
    await say("luk dokumentet"); ai.clear(); await say("gør den til noget helt andet"); b = await B(); assert ai == ["andet", "plan"] and kinds(b) == ["tegning", "graf"], (ai, kinds(b)); assert len(b["panels"][0]["scene"]["shapes"]) == former
    assert await page.locator("#vMini").count() == 0 and await page.locator("#bdNext button").count() >= 2; await shot("13-forslag"); 
    if name != "computer":   # menuen nederst må ikke dække skrivefeltet
        o = await page.evaluate("(() => { const a = document.querySelector('.bd-dock').getBoundingClientRect(), b = [...document.querySelectorAll('nav, .dock')].map((n) => n.getBoundingClientRect()).filter((r) => r.height > 40 && r.height < 200 && r.top > innerHeight / 2)[0]; return b ? [a.bottom, b.top] : null; })()"); assert o and o[0] <= o[1] + 1, o
    voc = await page.evaluate("import('./live-voice.js').then((m) => m.vocab())"); assert len(voc) <= 480 and "Skriv et dokument" in voc, voc
    await page.locator("#bdNext button", has_text="3D").click(); await page.wait_for_function("window.__bd.snapshot().board.panels.at(-1).mode === '3d'")
    # 12 – to udgaver af det hørte, "Mente du …?", ret sætningen, og Jarvis husker det
    await say("luk alt"); ai.clear(); await page.evaluate("import('./core.js').then((c) => { c.state.settings.hoert = []; })")
    await page.evaluate("window.__bd.hear('tegn en bil', { alt: 'tegn en båd' })"); chip = page.locator("#bdNext .alt"); assert "tegn en båd" in await chip.inner_text(); await shot("14-mente"); await chip.click()
    await page.wait_for_function("(() => { const b = window.__bd.snapshot(); return !b.pending && b.board.panels.length === 1 && !!b.board.panels[0].scene.objects.båd; })()", timeout=8000); assert not ai, ai
    await say("tegn en bil"); b = await B(); assert "båd" in json.dumps(b["panels"][0]["scene"]["objects"], ensure_ascii=False) and "bil" not in b["panels"][0]["scene"]["objects"], "rettelsen skal huskes"
    await say("glem det du har lært"); await say("luk alt"); await say("lav en graf med a 1 og b 2"); await page.click("#bdHeard"); await page.fill("#bdInput", "lav en graf med a 1 og b 9"); await page.press("#bdInput", "Enter")
    await page.wait_for_function("(() => { const b = window.__bd.snapshot(); return !b.pending && b.board.panels.length === 1 && b.board.panels[0].chart.items[1].value === 9; })()", timeout=8000); await say("glem det du har lært")
    # 8
    await say("luk alt"); await page.evaluate("import('./app.js').then((m) => m.go('laerred'))"); await page.wait_for_selector("#skCanvas")
    await page.evaluate("import('./sketch-ui.js').then(async (m) => { await m.hear('tegn et hus'); await m.hear('lav en graf med a 1 og b 2'); })")
    await page.wait_for_selector('.bd-panel[data-kind="graf"]', timeout=15000); assert kinds(await B()) == ["tegning", "graf"], kinds(await B())
    await page.wait_for_function("!document.querySelector('.vt-enter')"); sw = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert sw[0] <= sw[1] + 1, sw
    await page.reload(); await ready(); assert kinds(await B()) == ["tegning", "graf"]
    assert not errors, errors
    print("ok", name); await browser.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    wav = pathlib.Path(tempfile.mkdtemp()) / 'tale.wav'; speech_wav(wav)
    async with async_playwright() as p:
        if not (len(sys.argv) > 2): await voice(p, wav)
        await run(p, "computer", {"width": 1360, "height": 860}, False)
        await run(p, "ipad", {"width": 820, "height": 1180}, True)
        await run(p, "telefon", {"width": 390, "height": 844}, True)

asyncio.run(main())
