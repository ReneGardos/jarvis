"""Browsertest: Tale & tegning 8 – lærredet tegner ting, der hænger sammen, og gør præcis det, René siger.

Falsk mikrofon, falsk talegenkendelse og falsk AI. Tjekker:
  1. En halv sætning ("Tegn en raket med" … tænkepause … "røde finner") sendes til AI'en som ÉN sætning.
  2. Talegenkendelsen får lærredets ord (ctx) i stedet for firma-ordene.
  3. AI'en svarer med en ting (ramme + dele i 0-100), og delene passer sammen på lærredet.
  4. "Flyt raketten til venstre", "gør den større", "drej den 90 grader" sker med det samme UDEN AI og flytter hele raketten.
  5. "Tegn et træ ved siden af raketten" kommer fra biblioteket og står ved siden af; "slet træet" fjerner det.
Kør:  python lite/tests/sketch2_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, math, mimetypes, pathlib, struct, sys, tempfile, time, wave
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5198/"   # localhost = sikker adresse, så browseren giver adgang til mikrofonen
INK = "(() => { const c = document.querySelector('#skCanvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const seen = new Set(); for (let i = 0; i < d.length; i += 4 * 61) seen.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); return seen.size; })()"

ROCKET = {"title": "Raket", "objects": [{"name": "raket", "box": [400, 80, 200, 520]}], "add": [
    {"group": "raket", "id": "krop", "kind": "rect", "x": 30, "y": 22, "w": 40, "h": 56, "r": 6, "fill": "#eceff1"},
    {"group": "raket", "id": "spids", "kind": "polygon", "points": [[30, 22], [50, 0], [70, 22]], "fill": "#e53935"},
    {"group": "raket", "id": "vindue", "kind": "circle", "cx": 50, "cy": 40, "r": 12, "fill": "#4fc3f7", "stroke": "#263238", "width": 1.5},
    {"group": "raket", "id": "finne1", "kind": "polygon", "points": [[30, 60], [8, 86], [30, 78]], "fill": "#e53935"},
    {"group": "raket", "id": "finne2", "kind": "polygon", "points": [[70, 60], [92, 86], [70, 78]], "fill": "#e53935"},
    {"group": "raket", "id": "flamme", "kind": "polygon", "points": [[40, 78], [50, 100], [60, 78]], "fill": "#ff9800"}]}
TREE = {"objects": [{"name": "træ", "box": [680, 300, 160, 300]}], "add": [
    {"group": "træ", "id": "stamme", "kind": "rect", "x": 42, "y": 55, "w": 16, "h": 45, "fill": "#6d4c41"},
    {"group": "træ", "id": "krone", "kind": "circle", "cx": 50, "cy": 32, "r": 40, "fill": "#43a047"}]}


def speech_wav(path):
    """Tale-lignende bidder (1,4 s) med korte tænkepauser (1,8 s) – som når man taler i halve sætninger."""
    rate = 48000
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        frames = bytearray()
        for i in range(int(rate * 3.2)):
            t = i / rate
            a = 0.0
            if 0.4 <= t < 1.8:
                u = (t - 0.4) % 0.24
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
    said = ["Tegn en raket med", "røde finner.", "Flyt raketten til venstre.", "Gør den større.", "Drej den 90 grader.", "Tegn et træ ved siden af raketten.", "Slet træet."]
    ai_said, ctxs = [], []

    async def stt(route):
        from urllib.parse import urlparse, parse_qs
        ctxs.append(parse_qs(urlparse(route.request.url).query).get("ctx", [""])[0])
        text = said.pop(0) if said else ""
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"},
                            body=json.dumps({"text": text, "model": "falsk", "q": {"sec": 1.4}}))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        msgs = json.dumps(body.get("messages", []), ensure_ascii=False)
        if "Du tegner på et lærred" not in msgs:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        user = body["messages"][-1]["content"]
        u = user.split("Brugeren siger:")[-1].strip().strip('"')
        ai_said.append(u)
        await asyncio.sleep(1.2)
        ops = TREE if "træ" in u else ROCKET
        text = json.dumps(ops, ensure_ascii=False)
        await route.fulfill(status=200, headers=h, body=sse([{"text": text[: len(text) // 2]}, {"text": text[len(text) // 2:]}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "jarvis-ai-steel-delta" not in r.request.url and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/stt**", stt)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}")
                     if "/api/chat" not in r.request.url and "/api/stt" not in r.request.url else r.fallback())
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("import('./app.js').then((m) => m.go('laerred'))")
    await page.wait_for_selector("#skCanvas", timeout=30000)
    await page.evaluate("import('./sketch-ui.js').then((m) => { window.__sk = m; })")
    await page.wait_for_function("window.__sk", timeout=10000)
    SN = "window.__sk.snapshot()"
    await page.locator("#skMic").click()
    await page.wait_for_function("document.querySelector('#skMic').classList.contains('on')", timeout=15000)

    # 1+3: halv sætning samles, raketten tegnes som én ting
    await page.wait_for_function(f"{SN}.scene.objects && {SN}.scene.objects.raket && {SN}.shapes.length === 6", timeout=60000)
    if not (ai_said and ai_said[0] == "Tegn en raket med røde finner."):
        print("DBG", await page.evaluate("import('./voice.js').then((v) => JSON.stringify((v.voiceTrace?.() || []).slice(-30)))"))
    assert ai_said and ai_said[0] == "Tegn en raket med røde finner.", ai_said
    assert any("lærredet" in c for c in ctxs), ctxs
    sh = {s["id"]: s for s in await page.evaluate(f"{SN}.shapes")}
    assert sh["krop"]["x"] == 460 and sh["vindue"]["kind"] == "circle" and sh["vindue"]["r"] == 24, sh["vindue"]
    if SHOTS: await page.screenshot(path=str(SHOTS / f"laerred2-raket-{name}.png"))
    b0 = await page.evaluate(f"{SN}.bounds")

    # 4: flyt / større / drej uden AI
    await page.wait_for_function(f"{SN}.bounds.cx < {b0['cx'] - 80}", timeout=40000)
    b1 = await page.evaluate(f"{SN}.bounds")
    assert abs(b1["w"] - b0["w"]) < 1, (b0, b1)
    await page.wait_for_function(f"{SN}.bounds.w > {b1['w'] * 1.25}", timeout=40000)
    await page.wait_for_function(f"{SN}.bounds.w > {SN}.bounds.h", timeout=40000)   # drejet 90°: ligger ned
    assert len(ai_said) == 1, f"flyt/større/drej må ikke spørge AI'en: {ai_said}"

    # 5: nyt træ ved siden af (AI) og slet det (uden AI)
    await page.wait_for_function(f"!!{SN}.scene.objects['træ']", timeout=40000)
    assert len(ai_said) == 1, f"træet kommer fra biblioteket, uden AI: {ai_said}"
    tr, rk = await page.evaluate(f"[{SN}.scene.objects['træ'], {SN}.scene.objects.raket]")
    assert tr["x"] >= rk["x"] + rk["w"] - 1 or tr["x"] + tr["w"] <= rk["x"] + 1, ("ved siden af", tr, rk)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"laerred2-trae-{name}.png"))
    await page.wait_for_function(f"!{SN}.scene.objects['træ'] && !!{SN}.scene.objects.raket", timeout=40000)
    assert len(ai_said) == 1, ai_said
    await page.evaluate("window.__sk.hear('stop', { quiet: true })")
    await page.wait_for_function("!document.querySelector('#skMic').classList.contains('on')", timeout=15000)
    # 3D virker med ting
    await page.locator('[data-skmode="3d"]').click()
    await page.wait_for_selector('.bd-panel[data-kind="model"] .bd-3d canvas', timeout=40000)   # raketten er en rigtig model på Bordet
    await page.wait_for_timeout(800)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"laerred2-3d-{name}.png"))
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert w <= 1, f"vandret scroll {w}px"
    assert not errors, errors
    print("ok", name, ai_said)
    await browser.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    wav = pathlib.Path(tempfile.mkdtemp()) / "tale.wav"
    speech_wav(wav)
    async with async_playwright() as p:
        await run(p, "computer", {"width": 1280, "height": 900}, wav)
        await run(p, "telefon", {"width": 390, "height": 844}, wav)

asyncio.run(main())
