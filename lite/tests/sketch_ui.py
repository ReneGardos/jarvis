"""Browsertest: Lærredet – Jarvis tegner, mens du taler, og lytter videre imens.

Falsk mikrofon (en lydfil med tale-lignende bidder og pauser), falsk talegenkendelse og falsk AI.
Tjekker:
  1. "Tegn en raket" i chatten åbner lærredet og tegner.
  2. Med stemmen: næste sætning optages og sendes til talegenkendelsen, MENS den forrige stadig tegnes (ingen venten).
  3. "Lav det om til 3D" skifter til 3D, "lav det om til en video" skifter til video, og videoen bevæger sig.
  4. Fortryd og ingen vandret scroll på telefon.

Kør:  python lite/tests/sketch_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, math, mimetypes, pathlib, struct, sys, tempfile, time, wave
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5199/"   # localhost = sikker adresse, så browseren giver adgang til mikrofonen
INK = "(() => { const c = document.querySelector('#skCanvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const seen = new Set(); for (let i = 0; i < d.length; i += 4 * 61) seen.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); return seen.size; })()"

ROCKET = {"title": "Raket", "add": [
    {"id": "krop", "kind": "rect", "x": 440, "y": 180, "w": 120, "h": 320, "r": 30, "fill": "#eceff1", "label": "krop"},
    {"id": "spids", "kind": "polygon", "points": [[440, 190], [500, 80], [560, 190]], "fill": "#e53935"},
    {"id": "vindue", "kind": "circle", "cx": 500, "cy": 260, "r": 30, "fill": "#4fc3f7", "stroke": "#263238", "width": 6},
    {"id": "flamme", "kind": "polygon", "points": [[465, 500], [500, 600], [535, 500]], "fill": "#ff9800"}]}
FINS = {"add": [{"id": "finne1", "kind": "polygon", "points": [[440, 420], [380, 520], [440, 500]], "fill": "#e53935"},
                {"id": "finne2", "kind": "polygon", "points": [[560, 420], [620, 520], [560, 500]], "fill": "#e53935"}]}
MOTION = {"motion": [{"ids": ["*"], "dy": -700, "from": 1, "to": 5}, {"ids": ["flamme"], "wiggle": 6, "from": 0, "to": 5}], "seconds": 6,
          "add": [{"id": "stjerne", "kind": "circle", "cx": 150, "cy": 120, "r": 6, "fill": "#ffffff"}]}


def speech_wav(path):
    """Tale-lignende bidder (1,4 s) med pauser (2,6 s) – Chrome afspiller filen i ring som mikrofon."""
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


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


def sse(parts):
    return "".join("data: " + json.dumps(p, ensure_ascii=False) + "\n\n" for p in parts)


async def run(p, name, viewport, wav):
    browser = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={wav}",
                                            "--autoplay-policy=no-user-gesture-required"])
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.grant_permissions(["microphone"], origin=BASE.rstrip("/"))
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    log = []                                   # (tid, hændelse) – rækkefølgen viser, om Jarvis lytter, mens den tegner
    said = ["giv den røde finner", "lav det om til 3D", "lav det om til en video"]
    t0 = time.monotonic()

    async def stt(route):
        text = said.pop(0) if said else ""
        log.append((time.monotonic() - t0, "stt", text))
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"},
                            body=json.dumps({"text": text, "model": "falsk", "q": {"sec": 1.4}}))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        msgs = json.dumps(body.get("messages", []), ensure_ascii=False)
        if "Du tegner på et lærred" not in msgs:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        user = body["messages"][-1]["content"]
        log.append((time.monotonic() - t0, "ai-start", user[-40:]))
        system = body["messages"][0]["content"]
        # AI'en er langsom (finnerne tager 6 sek.) – mikrofonen skal lytte og høre næste sætning imens
        await asyncio.sleep(6 if "finne" in user else 2.5)
        ops = MOTION if "video" in user and '"motion"' in system else FINS if "finne" in user else ROCKET
        text = json.dumps(ops, ensure_ascii=False)
        log.append((time.monotonic() - t0, "ai-slut", user[-40:]))
        await route.fulfill(status=200, headers=h, body=sse([{"text": text[: len(text) // 2]}, {"text": text[len(text) // 2:]}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "jarvis-ai-steel-delta" not in r.request.url and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/stt**", stt)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}")
                     if "/api/chat" not in r.request.url and "/api/stt" not in r.request.url else r.fallback())
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)

    # 1. Skrevet i chatten: "åbn lærredet" → lærredet åbner; "Tegn en raket" tegnes ("tegn …" fra chatten går til Bordet: se bord_ui.py)
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))")
    await page.wait_for_selector("#input, textarea", timeout=60000)
    box = page.locator("textarea").first
    await box.fill("Åbn lærredet")
    await box.press("Enter")
    try:
        await page.wait_for_selector("#skCanvas", timeout=8000)
    except Exception:   # chatten kan være tegnet om midt i opstarten: teksten står der stadig, så send den (er den væk, er det en rigtig fejl)
        assert (await page.locator("textarea").first.input_value()).strip() == "Åbn lærredet", ("beskeden forsvandt", errors)
        await page.locator("textarea").first.press("Enter")
        await page.wait_for_selector("#skCanvas", timeout=30000)
    await page.evaluate("import('./sketch-ui.js').then((m) => { window.__sk = m; })")
    await page.wait_for_function("window.__sk"); await page.evaluate("window.__sk.hear('Tegn en raket')")
    await page.wait_for_function("window.__sk && ((m) => m.snapshot().scene.shapes.length >= 4)(window.__sk)", timeout=30000)   # fra biblioteket (uden AI)
    await page.wait_for_function(f"{INK} > 4", timeout=10000)
    title = await page.locator("#skTitle").text_content()
    assert title == "Raket", title

    # 2. Stemmen: tre sætninger i træk. Talegenkendelsen for sætning 2 skal komme, før AI'en er færdig med sætning 1.
    await page.locator("#skMic").click()
    await page.wait_for_function("document.querySelector('#skMic').classList.contains('on')", timeout=15000)
    await page.wait_for_function("window.__sk && ((m) => m.snapshot().scene.shapes.some((s) => s.id === 'finne1'))(window.__sk)", timeout=60000)
    try:
        await page.wait_for_function("window.__sk && ((m) => m.snapshot().mode === 'video' && m.snapshot().scene.motion.length === 2)(window.__sk)", timeout=60000)
    except Exception:
        print("FEJL", log, await page.evaluate("[window.__sk.snapshot().mode, window.__sk.snapshot().scene.motion, document.querySelector('#skStatus').textContent, document.body.dataset.voice]"))
        raise
    ev = [(round(t, 1), k, x) for t, k, x in log]
    stts = [t for t, k, x in log if k == "stt" and x]
    first_ai_end = next(t for t, k, x in log if k == "ai-slut" and "finner" in x)
    assert len(stts) >= 2 and stts[1] < first_ai_end, f"lyttede ikke videre, mens der blev tegnet: {ev}"
    modes = await page.evaluate("window.__sk && ((m) => m.snapshot().mode)(window.__sk)")
    assert modes == "video", modes

    # 3D blev vist undervejs (three.js kan ikke hentes uden net her – så vises en besked, men skiftet skete)
    # Video: billedet ændrer sig over tid (raketten letter)
    a = await page.evaluate("document.querySelector('#skCanvas').toDataURL('image/jpeg', 0.5)")
    await page.wait_for_timeout(1500)
    b = await page.evaluate("document.querySelector('#skCanvas').toDataURL('image/jpeg', 0.5)")
    assert a != b, "videoen står stille"
    assert await page.locator('[data-skmode="video"]').get_attribute("aria-selected") == "true"
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"laerred-video-{name}.png"))

    # Stop stemmen, gå til tegning og fortryd
    await page.locator("#skMic").click()                       # tryk under optagelse = send nu; stop med "stop"
    await page.evaluate("window.__sk && ((m) => m.hear('stop', { quiet: true }))(window.__sk)")
    await page.wait_for_function("!document.querySelector('#skMic').classList.contains('on')", timeout=15000)
    await page.locator('[data-skmode="2d"]').click()
    await page.wait_for_function("window.__sk && ((m) => m.snapshot().mode === '2d')(window.__sk)", timeout=10000)
    n = await page.evaluate("window.__sk && ((m) => m.snapshot().scene.shapes.length)(window.__sk)")
    await page.locator('[data-sk="undo"]').click()
    await page.wait_for_function(f"window.__sk && ((m) => m.snapshot().scene.shapes.length < {n})(window.__sk)", timeout=10000)
    await page.locator('[data-skmode="3d"]').click()
    await page.wait_for_function("document.querySelector('#sk3d') && !document.querySelector('#sk3d').hidden && document.querySelector('#sk3d').dataset.ready", timeout=20000)
    # 3D bygges rigtigt med three.js (ligger i appen): én klods pr. figur (tekst tæller ikke), og der er tegnet noget på lærredet
    ready = await page.evaluate("document.querySelector('#sk3d').dataset.ready")
    want = await page.evaluate("window.__sk.snapshot().scene.shapes.filter((s) => s.kind !== 'text' && !(s.opacity < 1)).length")
    assert ready != "fejl" and int(ready) == want, f"3D: {ready} klodser, ventede {want}"
    await page.wait_for_timeout(600)
    lit = await page.evaluate("(() => { const c = document.querySelector('#sk3d canvas'); const g = c.getContext('webgl2') || c.getContext('webgl'); const px = new Uint8Array(4 * 40); const seen = new Set(); for (let i = 0; i < 40; i++) { g.readPixels(Math.floor(c.width * (0.3 + i / 100)), Math.floor(c.height / 2), 1, 1, g.RGBA, g.UNSIGNED_BYTE, px.subarray(i * 4, i * 4 + 4)); seen.add(px[i*4] >> 3 << 10 | px[i*4+1] >> 3 << 5 | px[i*4+2] >> 3); } return seen.size; })()")
    assert lit > 2, f"3D-billedet er tomt ({lit} farver)"
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"laerred-3d-{name}.png"))
    await page.locator('[data-skmode="2d"]').click()
    # Menuen har lærredet (Mere → Skab og undersøg), og tegningen er der stadig, når man kommer tilbage
    await page.evaluate("import('./app.js').then((m) => m.go('home'))")
    await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
    await page.wait_for_selector("#sheet:not(.hidden)", timeout=20000)
    await page.locator('#sheet button[data-tool="laerred"]').click()
    await page.wait_for_selector("#skCanvas", timeout=20000)
    await page.wait_for_function("window.__sk.snapshot().scene.shapes.length > 0 && window.__sk.live()", timeout=10000)
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=10000)
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert w <= 1, f"vandret scroll {w}px ({name})"
    if SHOTS:
        await page.wait_for_timeout(600)
        await page.screenshot(path=str(SHOTS / f"laerred-{name}.png"))
    assert not errors, errors
    await browser.close()
    print("ok", name, ev)


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    wav = pathlib.Path(tempfile.mkdtemp()) / "tale.wav"
    speech_wav(wav)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}, wav)
        await run(p, "computer", {"width": 1280, "height": 800}, wav)

asyncio.run(main())
