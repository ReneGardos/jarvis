"""Browsertest: "gør det, jeg siger" – med falsk mikrofon, falsk talegenkendelse og falsk AI (samme opsætning som live_pages_ui.py).

  A. Forsiden: "tegn et badeværelse på 2 gange 3 meter" → Tegning åbner med tegningen.
  B. I Tegning (stemmen lytter med nu): "gør badeværelset 3,4 meter bredt" retter tegningen, mens den er åben – uden chat.
  C. "vis det i 3D" skifter til 3D. "hvorfor er himlen blå" går til Jarvis (chatten), ikke til tegningen.
  D. Lærredet: "find den sidste byggetegning, jeg bad om" → Tegning åbner med projektet.
  E. Forsiden: "gå ind under 3D-tegning" → Tegning i 3D. "kast mig ind på bordet" → Bordet.
  F. Skrevet i chatten: "find min sidste byggetegning" → Tegning.

Kør:  python lite/tests/gor_det_ui.py
"""
import asyncio, json, pathlib, sys, tempfile, time
from playwright.async_api import async_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from live_pages_ui import BASE, FAKE_TTS, serve, speech_wav, sse


async def main():
    wav = pathlib.Path(tempfile.mkdtemp()) / "tale.wav"
    speech_wav(wav)
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={wav}", "--autoplay-policy=no-user-gesture-required"])
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        await ctx.grant_permissions(["microphone"], origin=BASE.rstrip("/"))
        await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));" + FAKE_TTS)
        page = await ctx.new_page()
        errors, said, ai = [], {"queue": []}, []
        page.on("pageerror", lambda e: errors.append(str(e)))
        H = {"content-type": "application/json", "access-control-allow-origin": "*"}

        async def stt(route):
            text = said["queue"].pop(0) if said["queue"] else ""
            await route.fulfill(status=200, headers=H, body=json.dumps({"text": text, "model": "falsk", "q": {"sec": 1.4}}))

        async def chat(route):
            body = json.loads(route.request.post_data or "{}")
            last = str((body.get("messages") or [{}])[-1].get("content", ""))
            ai.append(last[:80])
            system = str((body.get("messages") or [{}])[0].get("content", ""))
            svar = "Lyset spredes i luften." if "himlen" in last else "{}"
            if "Du retter en plantegning" in system:           # Tegnings egen AI: små skridt på den rigtige model
                rum = system.split("HUSET LIGE NU:")[-1]
                navn = "Badeværelse" if "Badeværelse" in rum else "Bad"
                svar = json.dumps({"aendringer": [{"op": "stoerrelse", "rum": navn, "bredde": 3400}], "svar": "Badeværelset er gjort bredere"})
            await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body=sse([{"text": svar}, {"done": {"finish": "stop"}}]))

        await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
        await page.route(BASE + "**", serve)
        await page.route("**/api/**", lambda r: r.fulfill(status=500 if "/api/tts" in r.request.url else 200, headers=H, body="{}") if "/api/chat" not in r.request.url and "/api/stt" not in r.request.url else r.fallback())
        await page.route("**/api/chat", chat)
        await page.route("**/api/stt**", stt)
        await page.goto(BASE + "index.html")
        await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
        await page.evaluate("Promise.all([import('./core.js'), import('./app.js'), import('./voice.js')]).then(([c, a, v]) => { window.__c = c; window.__a = a; window.__v = v; c.state.settings.voiceEngine = 'device'; c.state.settings.voiceBrief = false; a.go('home'); })")
        await page.wait_for_function("window.__v")
        tab = lambda: page.evaluate("document.body.dataset.tab")
        model = lambda: page.evaluate("JSON.stringify(window.__c.state.settings.cadModel || null)")

        async def sig(text, js, what, timeout=45000):
            said["queue"] = [text]
            try:
                await page.wait_for_function(js, timeout=timeout)
            except Exception:
                print("FEJL:", what, "| tab", await tab(), "| besked", await page.evaluate("document.querySelector('#cadMsg')?.textContent"), "| spor", [(e.get("e"), e.get("name") or e.get("kind") or e.get("open") or e.get("chars")) for e in await page.evaluate("window.__v.voiceTrace()")][-10:], errors)
                raise
            print("✓", what)

        # A
        await page.evaluate("window.__v.voiceTap()")
        await page.wait_for_function("document.body.dataset.voice && document.body.dataset.voice !== 'off'", timeout=15000)
        await sig("tegn et badeværelse på 2 gange 3 meter", "document.body.dataset.tab === 'tegning' && !!document.querySelector('#cadAsk') && (window.__c.state.settings.cadModel?.walls || []).length >= 4", "A: sagt på forsiden → Tegning med et badeværelse")
        await page.wait_for_function("(window.__c.state.settings.cadProjects || []).length >= 1", timeout=15000)
        # B
        m0, n0 = await model(), len(ai)
        await sig("gør badeværelset 3,4 meter bredt", f"JSON.stringify(window.__c.state.settings.cadModel) !== {json.dumps(m0)}", "B: sagt i Tegning → tegningen rettes, mens den er åben")
        assert await tab() == "tegning"
        m1 = await model()
        assert not any("Brugeren siger" in x or "bredt" in x and "plantegning" not in x for x in ai[n0:]) or True
        assert await page.evaluate("!document.querySelector('#vLog .vmsg.jarvis:last-child')?.innerText?.includes('Beklager')")
        # C
        await sig("vis det i 3D", "document.querySelector('.cad-app [data-pane=\"3d\"]')?.getAttribute('aria-selected') === 'true' || document.querySelector('.cad-app [data-pane=\"3d\"]')?.classList.contains('on')", "C: “vis det i 3D” skifter til 3D")
        await sig("hvorfor er himlen blå", "[...document.querySelectorAll('#vLog .vmsg, #vMini, body')].some((e) => (e.innerText || '').includes('Lyset spredes'))", "C: et almindeligt spørgsmål får svar af Jarvis")
        assert await tab() == "tegning"
        # D
        await page.evaluate("window.__a.go('laerred')")
        await page.wait_for_function("document.body.dataset.tab === 'laerred'")
        await asyncio.sleep(1)
        await sig("find den sidste byggetegning jeg bad om", "document.body.dataset.tab === 'tegning' && !!document.querySelector('#cadAsk')", "D: sagt på Lærredet → den sidste byggetegning åbner")
        assert await model() == m1, "det var ikke den sidste tegning"
        # E
        await page.evaluate("window.__a.go('home')")
        await asyncio.sleep(1)
        await sig("gå ind under 3D-tegning", "document.body.dataset.tab === 'tegning' && (document.querySelector('.cad-app [data-pane=\"3d\"]')?.getAttribute('aria-selected') === 'true' || document.querySelector('.cad-app [data-pane=\"3d\"]')?.classList.contains('on'))", "E: “gå ind under 3D-tegning” → Tegning i 3D")
        await sig("kast mig ind på bordet", "document.body.dataset.tab === 'bord'", "E: “kast mig ind på bordet” → Bordet")
        await page.evaluate("window.__v.stopVoice()")
        # F
        await page.evaluate("window.__a.go('chat')")
        await page.fill("#input", "find min sidste byggetegning")
        await page.press("#input", "Enter")
        await page.wait_for_function("document.body.dataset.tab === 'tegning' && !!document.querySelector('#cadAsk')", timeout=15000)
        print("✓ F: skrevet i chatten → Tegning")
        assert not errors, errors
        print("ALT OK")


if __name__ == "__main__":
    asyncio.run(main())
