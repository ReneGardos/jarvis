"""Browsertest: Jarvis lytter hele tiden – og flere sider bygger sig op, mens du taler.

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
BASE = "http://localhost:5198/"      # localhost = sikker adresse, så siden får mikrofonen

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
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={wav}",
                                                "--autoplay-policy=no-user-gesture-required"])
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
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
            if text:
                log.append((now(), "stt", text))
            await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"},
                                body=json.dumps({"text": text, "model": "falsk", "q": {"sec": 1.4}}))

        async def chat(route):
            body = json.loads(route.request.post_data or "{}")
            h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
            msgs = body.get("messages", [])
            system = str(msgs[0].get("content", "")) if msgs else ""
            last = str(msgs[-1].get("content", "")) if msgs else ""
            if "Du styrer en animation" in system:
                log.append((now(), "ai", "anim"))
                return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps({"titel": "Sommerudsalg", "punkter": ["Gratis fragt"]})}, {"done": {"finish": "stop"}}]))
            if "Brugeren beskriver en ting på dansk" in system:
                log.append((now(), "ai", "print3d"))
                parts = {"navn": "Knage", "svar": "Jeg har lavet en knage", "parts": [{"type": "box", "size": [18, 5, 60], "at": [0, 0, 0]}, {"type": "cylinder", "r": 3, "h": 25, "at": [0, 0, 45], "rot": [90, 0, 0]}]}
                return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps(parts)}, {"done": {"finish": "stop"}}]))
            if "side-designer" in system:
                log.append((now(), "ai", "studio"))
                out = {"reply": "Overskriften er på plads", "title": "Salg", "blocks": [{"type": "heading", "text": "Salg", "sub": "December"}]}
                return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps(out, ensure_ascii=False)}, {"done": {"finish": "stop"}}]))
            for q, a in (("himlen", "Lyset spredes i luften."), ("solnedgangen", "Så er lyset længere om at komme igennem luften.")):
                if q in last and "Brugeren siger" not in last and q not in said.setdefault("answered", set()):
                    said["answered"].add(q)         # kun selve svaret er langsomt – andre baggrundskald med samme tekst svarer straks
                    log.append((now(), "ai-start", q))
                    await asyncio.sleep(9)          # langsom AI – mikrofonen skal høre næste sætning imens
                    log.append((now(), "ai-slut", q))
                    return await route.fulfill(status=200, headers=h, body=sse([{"text": a}, {"done": {"finish": "stop"}}]))
            await route.fulfill(status=200, headers=h, body=sse([{"text": "{}"}, {"done": {"finish": "stop"}}]))

        await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
        await page.route(BASE + "**", serve)
        await page.route("**/api/chat", chat)
        await page.route("**/api/stt**", stt)
        diag = []
        async def keep_diag(r):
            try: diag.extend(json.loads(r.request.post_data or "{}").get("events", []))
            except Exception: pass
            await r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}")
        await page.route("**/api/**", lambda r: (r.fulfill(status=500, headers={"access-control-allow-origin": "*"}, body="{}") if "/api/tts" in r.request.url else
                                                r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
                         if "/api/chat" not in r.request.url and "/api/stt" not in r.request.url else r.fallback())
        await page.route("**/api/diag/voice", keep_diag)
        await page.goto(BASE + "index.html")
        await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
        await page.evaluate("Promise.all([import('./core.js'), import('./app.js'), import('./voice.js')]).then(([c, a, v]) => { window.__c = c; window.__a = a; window.__v = v; c.state.settings.voiceEngine = 'device'; c.state.settings.voiceBrief = false; a.go('home'); })")

        # A. Forsiden: tal, mens Jarvis tænker
        said["queue"] = ["hvorfor er himlen blå", "og hvad med solnedgangen"]
        await page.evaluate("window.__v.voiceTap()")
        await page.wait_for_function("document.body.dataset.voice && document.body.dataset.voice !== 'off'", timeout=15000)
        for _ in range(300):
            if sum(1 for _, k, _x in log if k == "ai-slut") >= 2:
                break
            await asyncio.sleep(0.2)
        ev = [x for x in log]
        stts = [t for t, k, x in log if k == "stt"]
        end1 = next((t for t, k, x in log if k == "ai-slut" and x == "himlen"), None)
        start2 = next((t for t, k, x in log if k == "ai-start" and x == "solnedgangen"), None)
        if not (len(stts) >= 2 and end1 and stts[1] < end1):
            tr = diag + await page.evaluate("window.__v.voiceTrace()")
            print("SPOR", [(e.get("t"), e.get("e"), e.get("skip") or e.get("s") or e.get("chars") or e.get("ok"), e.get("spoke"), e.get("peak")) for e in tr])
        assert len(stts) >= 2 and end1 and stts[1] < end1, f"hørte ikke næste sætning, mens Jarvis tænkte: {ev}"
        assert start2 and start2 >= end1 - 0.2, f"sætning 2 skal besvares efter sætning 1 (i rækkefølge): {ev}"
        await page.wait_for_function("[...document.querySelectorAll('#vLog .vmsg, #vMini, body')].some((e) => (e.innerText || '').includes('længere om at komme'))", timeout=20000)
        assert await page.evaluate("document.body.dataset.voice !== 'off'"), "stemmen stoppede"
        print("A ok", ev)

        # B. Animationer
        await page.evaluate("window.__a.go('animationer')")
        await page.wait_for_selector("#animCv", timeout=20000)
        said["queue"] = ["titlen skal være Sommerudsalg"]
        try:
            await page.wait_for_function("window.__c.state.settings.anim?.data?.titel === 'Sommerudsalg'", timeout=40000)
        except Exception:
            tr = diag + await page.evaluate("window.__v.voiceTrace()")
            print("B-SPOR", log[-4:], [(e.get("t"), e.get("e"), e.get("name") or e.get("page") or e.get("skip") or e.get("s") or e.get("chars"), e.get("spoke")) for e in tr][-14:],
                  await page.evaluate("[document.body.dataset.voice, document.querySelector('#animSaid')?.textContent, !!document.getElementById('animCv')]"))
            raise
        await page.wait_for_function("document.querySelector('#animSaid')?.textContent.includes('titel')", timeout=10000)
        assert await page.input_value("#animForm [name=titel]") == "Sommerudsalg"
        print("B ok")

        # C. 3D-print med ord
        await page.evaluate("window.__a.go('print3d')")
        await page.wait_for_selector("#p3View", timeout=20000)
        said["queue"] = ["en knage til badeværelset"]
        await page.wait_for_function("(window.__c.state.settings.print3d?.wordParts || []).length === 2", timeout=40000)
        await page.wait_for_function("document.querySelector('#p3Stats')?.textContent.includes('Volumen')", timeout=15000)
        assert await page.locator('.p3-modes [data-m="ord"]').get_attribute("aria-selected") == "true"
        await page.wait_for_function("document.querySelector('#p3Msg')?.textContent.toLowerCase().includes('knage')", timeout=15000)
        print("C ok")

        # D. Studio
        await page.evaluate("import('./studio.js').then((s) => s.newPage('Ny side'))")
        await page.wait_for_function("document.body.classList.contains('studio-open')", timeout=15000)
        said["queue"] = ["lav en overskrift der hedder Salg"]
        await page.wait_for_function("(window.__c.state.settings.customPages || []).some((p) => (p.blocks || []).some((b) => b.type === 'heading' && b.text === 'Salg'))", timeout=40000)
        print("D ok")
        await page.evaluate("import('./studio.js').then((s) => s.closeStudio())")

        # E. Stop og indstillingen
        await page.evaluate("window.__v.stopVoice()")
        await page.evaluate("window.__a.go('voice')")
        await page.wait_for_selector("#vAlways", state="attached", timeout=20000)
        assert await page.is_checked("#vAlways")
        await page.evaluate("document.querySelector('#vAlways').click()")
        assert await page.evaluate("window.__c.state.settings.voiceAlways") is False
        assert not errors, errors
        print("ok", log)
        await browser.close()

asyncio.run(main())
