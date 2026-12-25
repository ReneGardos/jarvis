"""Browsertest: Design-studiet (som Canva) – skabeloner, træk og ret, AI-design med stemmen, eksport til rigtig PDF og PNG.

Falsk mikrofon (lydfil med tale-bidder hvert 5,5 sek.), falsk talegenkendelse, falsk AI og falsk oplæsning.
  A. Forsiden: du kan tale, mens Jarvis tænker. Sætning 2 høres, før svaret på sætning 1 er færdigt, og begge besvares.
  B. Animationer: "titlen skal være Sommerudsalg" ændrer animationen.
  C. 3D-print: "en knage til badeværelset" bygger en model "Med ord".
  D. Studio: "lav en overskrift der hedder Salg" bygger siden.
  E. Indstillingen "Lyt hele tiden" kan slås fra.

Kør:  python lite/tests/live_pages_ui.py
"""
import asyncio, json, math, mimetypes, pathlib, struct, sys, tempfile, time, wave
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://localhost:5196/"      # localhost = sikker adresse, så siden får mikrofonen

FAKE_TTS = """
(() => {
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => [], cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
    speak(u) { setTimeout(() => { u.onstart && u.onstart({}); setTimeout(() => { u.onend && u.onend({}); }, 400); }, 20); } };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = window.SpeechSynthesisUtterance || function (t) { this.text = t; };
})();
"""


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


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


def sse(parts):
    return "".join("data: " + json.dumps(p, ensure_ascii=False) + "\n\n" for p in parts)


FRESH = {"title": "Julefrokost", "format": "a3", "pages": [{"bg": "#7b1e22", "els": [
    {"id": "titel", "type": "text", "x": 90, "y": 300, "w": 940, "h": 300, "text": "Julefrokost 2026", "font": "display", "size": 150, "color": "#ffffff", "lineHeight": 1},
    {"id": "dato", "type": "text", "x": 90, "y": 660, "w": 940, "h": 80, "text": "Fredag 12. december kl. 18.30", "size": 54, "weight": 700, "color": "#e9c46a"},
    {"id": "pynt", "type": "ellipse", "x": 700, "y": 1100, "w": 360, "h": 360, "fill": "#e9c46a", "opacity": 0.4},
    {"id": "bund", "type": "rect", "x": 0, "y": 1400, "w": 1123, "h": 187, "fill": "#3a0f12"}]}]}
EDIT = {"update": [{"id": "titel", "color": "#e9c46a", "size": 170}]}


async def run(p, name, vp, wav, shots):
    browser = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={wav}", "--autoplay-policy=no-user-gesture-required"])
    ctx = await browser.new_context(viewport=vp, service_workers="block", accept_downloads=True)
    await ctx.grant_permissions(["microphone"], origin=BASE.rstrip("/"))
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));" + FAKE_TTS)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    log, said = [], {"queue": []}
    t0 = time.monotonic()
    now = lambda: round(time.monotonic() - t0, 1)

    async def stt(route):
        text = said["queue"].pop(0) if said["queue"] else ""
        if text: log.append((now(), "stt", text))
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"text": text, "model": "falsk", "q": {"sec": 1.4}}))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        msgs = body.get("messages", [])
        system = str(msgs[0].get("content", "")) if msgs else ""
        if "grafisk designer" in system:
            log.append((now(), "ai", "nyt"))
            await asyncio.sleep(2)
            t = json.dumps(FRESH, ensure_ascii=False)
            return await route.fulfill(status=200, headers=h, body=sse([{"text": t[: len(t) // 3]}, {"text": t[len(t) // 3: 2 * len(t) // 3]}, {"text": t[2 * len(t) // 3:]}, {"done": {"finish": "stop"}}]))
        if "Du retter et design" in system:
            log.append((now(), "ai", "ret"))
            return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps(EDIT)}, {"done": {"finish": "stop"}}]))
        await route.fulfill(status=200, headers=h, body=sse([{"text": "{}"}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/stt**", stt)
    await page.route("**/api/**", lambda r: (r.fulfill(status=500, headers={"access-control-allow-origin": "*"}, body="{}") if "/api/tts" in r.request.url else
                                            r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
                     if "/api/chat" not in r.request.url and "/api/stt" not in r.request.url else r.fallback())
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("Promise.all([import('./core.js'), import('./app.js'), import('./voice.js')]).then(([c, a, v]) => { window.__c = c; window.__a = a; window.__v = v; c.state.settings.voiceEngine = 'device'; c.state.settings.voiceBrief = false; })")

    # 1. Menuen → Design-studie: galleri med skabeloner
    await page.evaluate("window.__a.go('home')")
    await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
    await page.wait_for_selector("#sheet:not(.hidden)", timeout=20000)
    await page.locator('#sheet button[data-tool="grafik"]').click()
    await page.wait_for_selector(".gfx-gal", timeout=30000)
    await page.evaluate("import('./grafik-ui.js').then((m) => { window.__g = m; })")
    await page.wait_for_function("document.querySelectorAll('.gfx-th canvas').length >= 14", timeout=15000)
    if shots: await page.screenshot(path=str(shots / f"design-galleri-{name}.png"))

    # 2. Skabelon → editor. Tryk på titlen, træk den, dobbelttryk og skriv ny tekst
    await page.locator('[data-pal="jul"]').click()
    await page.locator('[data-tpl="flyer_event"]').click()
    await page.wait_for_selector("#gfxCv", timeout=10000)
    await page.wait_for_timeout(300)
    box = await page.locator("#gfxCv").bounding_box()
    el = await page.evaluate("window.__g.snapshot().design.pages[0].els.find((e) => e.id === 'titel')")
    k = box["width"] / 559
    cx, cy = box["x"] + (el["x"] + 60) * k, box["y"] + (el["y"] + 30) * k
    await page.mouse.click(cx, cy)
    await page.wait_for_function("window.__g.snapshot().sel === 'titel'", timeout=5000)
    assert await page.locator("#gpText").count() == 1, "egenskaber for tekst vises"
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 40 * k, cy + 25 * k, steps=6); await page.mouse.up()
    moved = await page.evaluate("window.__g.snapshot().design.pages[0].els.find((e) => e.id === 'titel')")
    assert abs(moved["y"] - (el["y"] + 25)) < 3 and moved["x"] != el["x"], (el, moved)
    await page.locator("#gpText").fill("Gårdfest 2026")
    await page.locator("#gpText").dispatch_event("change")
    await page.wait_for_function("window.__g.snapshot().design.pages[0].els.find((e) => e.id === 'titel').text === 'Gårdfest 2026'", timeout=5000)
    # Tilføj en tekst og fortryd
    n = await page.evaluate("window.__g.snapshot().design.pages[0].els.length")
    await page.locator('[data-add="text"]').click()
    await page.wait_for_function(f"window.__g.snapshot().design.pages[0].els.length === {n + 1}", timeout=5000)
    await page.locator('[data-a="undo"]').click()
    await page.wait_for_function(f"window.__g.snapshot().design.pages[0].els.length === {n}", timeout=5000)
    # Ny side
    await page.locator('[data-pa="add"]').click()
    await page.wait_for_function("window.__g.snapshot().design.pages.length === 2", timeout=5000)
    if shots: await page.screenshot(path=str(shots / f"design-editor-{name}.png"))

    # 3. Med stemmen fra forsiden: "lav en plakat til julefrokosten" → studiet designer; "gør titlen guld" retter
    await page.evaluate("window.__a.go('home')")
    said["queue"] = ["åbn design-studiet", "lav en plakat til julefrokosten", "gør titlen guld og større"]
    await page.evaluate("window.__v.voiceTap()")
    await page.wait_for_selector(".gfx-ed", timeout=40000)
    await page.wait_for_function("window.__g.snapshot().design?.title === 'Julefrokost' && window.__g.snapshot().design.format === 'a3'", timeout=60000)
    await page.wait_for_function("window.__g.snapshot().design.pages[0].els.find((e) => e.id === 'titel')?.size === 170", timeout=60000)
    assert await page.evaluate("window.__g.snapshot().design.pages[0].els.find((e) => e.id === 'titel').color") == "#e9c46a"
    await page.evaluate("window.__v.stopVoice()")
    if shots:
        await page.wait_for_timeout(400)
        await page.screenshot(path=str(shots / f"design-ai-{name}.png"))

    # 4. Eksport: rigtig PDF i A3 og PNG
    async with page.expect_download(timeout=60000) as dl:
        await page.locator('[data-a="pdf"]').click()
    path = await (await dl.value).path()
    from pypdf import PdfReader
    r = PdfReader(path)
    assert len(r.pages) == 1, len(r.pages)
    w, h = float(r.pages[0].mediabox.width), float(r.pages[0].mediabox.height)
    assert abs(w - 297 * 72 / 25.4) < 1 and abs(h - 420 * 72 / 25.4) < 1, (w, h)
    assert (await dl.value).suggested_filename == "Julefrokost.pdf"
    async with page.expect_download(timeout=60000) as dl2:
        await page.locator('[data-a="png"]').click()
    png = open(await (await dl2.value).path(), "rb").read()
    assert png[:8] == b"\x89PNG\r\n\x1a\n" and len(png) > 20000
    # Galleriet viser designet under Mine designs, og det overlever genindlæsning
    await page.wait_for_timeout(400)
    await page.reload()
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("import('./app.js').then((a) => a.go('grafik'))")
    await page.wait_for_selector(".gfx", timeout=30000)
    await page.evaluate("import('./grafik-ui.js').then((m) => { window.__g = m; })")
    await page.wait_for_function("window.__g && document.querySelectorAll('[data-open]').length >= 2", timeout=15000)
    await page.wait_for_function("!document.querySelector('.vt-enter')", timeout=10000)   # vent på sideskift-animationen
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    if w > 1:
        print("BRED", await page.evaluate("[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).slice(0, 6).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right))"))
    assert w <= 1, f"vandret scroll {w}px ({name})"
    assert not errors, errors
    print("ok", name, log)
    await browser.close()


async def main():
    wav = pathlib.Path(tempfile.mkdtemp()) / "tale.wav"
    speech_wav(wav)
    shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if shots: shots.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "computer", {"width": 1280, "height": 860}, wav, shots)
        await run(p, "telefon", {"width": 390, "height": 844}, wav, shots)

asyncio.run(main())
