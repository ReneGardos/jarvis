"""Browsertest: Skriv – Jarvis skriver og designer et dokument, mens du taler, og gemmer det som PDF.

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
BASE = "http://localhost:5197/"      # localhost = sikker adresse, så siden får mikrofonen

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


async def main():
    wav = pathlib.Path(tempfile.mkdtemp()) / "tale.wav"
    speech_wav(wav)
    shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if shots: shots.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        for name, vp in (("telefon", {"width": 390, "height": 844}), ("computer", {"width": 1280, "height": 800})):
            browser = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={wav}",
                                                    "--autoplay-policy=no-user-gesture-required"])
            ctx = await browser.new_context(viewport=vp, service_workers="block")
            await ctx.grant_permissions(["microphone"], origin=BASE.rstrip("/"))
            await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));" + FAKE_TTS
                                      + "window.__printed = 0; const _p = window.print; Object.defineProperty(Window.prototype, 'print', { value: function () { window.top.__printed++; } });")
            page = await ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            log, said = [], {"queue": []}
            t0 = time.monotonic()
            now = lambda: round(time.monotonic() - t0, 1)

            async def stt(route):
                text = said["queue"].pop(0) if said["queue"] else ""
                if text: log.append((now(), "stt", text))
                await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"},
                                    body=json.dumps({"text": text, "model": "falsk", "q": {"sec": 1.4}}))

            async def chat(route):
                body = json.loads(route.request.post_data or "{}")
                h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
                msgs = body.get("messages", [])
                system = str(msgs[0].get("content", "")) if msgs else ""
                if "Du skriver og designer et dokument" in system:
                    log.append((now(), "ai-start", "skriv"))
                    await asyncio.sleep(6)          # langsom AI – næste sætning skal høres imens
                    ops = {"title": "Brev til udlejer", "type": "juridisk_brev", "add": [
                        {"kind": "text", "title": "Indledning", "md": "Kære udlejer. Varmen i lejligheden har ikke virket siden mandag."},
                        {"kind": "list", "title": "Det skal ordnes", "items": ["Radiatoren i stuen", "Varmtvandet i badet"]}]}
                    text = json.dumps(ops, ensure_ascii=False)
                    log.append((now(), "ai-slut", "skriv"))
                    return await route.fulfill(status=200, headers=h, body=sse([{"text": text[: len(text) // 2]}, {"text": text[len(text) // 2:]}, {"done": {"finish": "stop"}}]))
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
            await page.evaluate("Promise.all([import('./core.js'), import('./app.js'), import('./voice.js')]).then(([c, a, v]) => { window.__c = c; window.__a = a; window.__v = v; c.state.settings.voiceEngine = 'device'; c.state.settings.voiceBrief = false; a.go('home'); })")

            # Sig det – Skriv åbner, og mens AI'en skriver, siger René de næste ting
            said["queue"] = ["åbn skrivesiden", "skriv et brev til udlejeren om varmen", "gør det elegant", "diktér: Med venlig hilsen René"]
            await page.evaluate("window.__v.voiceTap()")
            await page.wait_for_selector(".wrx", timeout=40000)
            await page.evaluate("import('./write-ui.js').then((m) => { window.__w = m; })")
            await page.wait_for_function("window.__w && window.__w.snapshot().doc?.title === 'Brev til udlejer'", timeout=60000)
            await page.wait_for_function("window.__w.snapshot().doc?.design?.tema === 'elegant'", timeout=40000)
            await page.wait_for_function("(window.__w.snapshot().doc?.sections.at(-1)?.md || '').includes('Med venlig hilsen René')", timeout=40000)
            stts = [t for t, k, x in log if k == "stt"]
            end1 = next(t for t, k, x in log if k == "ai-slut")
            assert len(stts) >= 2 and stts[1] < end1, f"hørte ikke næste sætning, mens Jarvis skrev: {log}"
            assert await page.evaluate("window.__w.snapshot().dictating"), "diktat skulle være slået til"
            assert await page.evaluate("document.querySelector('#wrDesign').value") == "elegant"
            # Forhåndsvisningen viser dokumentet med det elegante design
            await page.wait_for_function("(() => { const d = document.querySelector('#wrFrame')?.contentDocument; return d && d.querySelector('h1')?.textContent === 'Brev til udlejer' && /Georgia/.test(getComputedStyle(d.querySelector('h1')).fontFamily) && d.body.innerText.includes('Med venlig hilsen'); })()", timeout=15000)
            # Dokumentet ligger under Dokumenter
            assert await page.evaluate("window.__c.state.docs.some((d) => d.title === 'Brev til udlejer' && d.design?.tema === 'elegant')")
            # Gem som PDF med stemmen (udskriftsvinduet åbnes)
            said["queue"] = ["gem som pdf"]
            await page.wait_for_function("window.__printed > 0 || !!document.querySelector('.doc-printframe')", timeout=40000)
            if shots:
                await page.wait_for_timeout(500)
                await page.screenshot(path=str(shots / f"skriv-{name}.png"))
            await page.evaluate("window.__v.stopVoice()")
            # Skriv i feltet virker også (uden stemme): fortryd fjerner diktatet
            await page.locator('[data-wr="undo"]').click()
            await page.wait_for_function("!(window.__w.snapshot().doc?.sections.at(-1)?.md || '').includes('Med venlig hilsen')", timeout=15000)
            w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            assert w <= 1, f"vandret scroll {w}px ({name})"
            assert not errors, errors
            print("ok", name, log)
            await browser.close()

asyncio.run(main())
