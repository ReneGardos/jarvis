"""Browsertest: Design-studie 2 – brandkit med logo, elementer (figurer, ikoner, QR), vælg flere + justér + gruppér, lag, foto med filter, kontur, brand på design, kopi i andet format, PDF.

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
BASE = "http://localhost:5195/"      # localhost = sikker adresse, så siden får mikrofonen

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



def png_file(path, color=(220, 120, 60), size=(900, 600)):
    from PIL import Image, ImageDraw
    im = Image.new("RGB", size, color); d = ImageDraw.Draw(im); d.ellipse([200, 100, 700, 500], fill=(40, 160, 220)); im.save(path)
    return str(path)


async def run(p, name, vp, shots):
    tmp = pathlib.Path(tempfile.mkdtemp())
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=vp, service_workers="block", accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("import('./app.js').then((a) => a.go('grafik'))")
    await page.wait_for_selector(".gfx-gal", timeout=30000)
    await page.evaluate("import('./grafik-ui.js').then((m) => { window.__g = m; })")
    await page.wait_for_function("document.querySelectorAll('.gfx-th canvas').length >= 22", timeout=15000)
    S = "window.__g.snapshot()"

    # Brandkit: farver, skrift og logo
    await page.locator(".gfx-brand summary").click()
    await page.locator('[data-bc="0"]').fill("#ff3366")
    await page.locator('[data-bc="0"]').dispatch_event("change")
    await page.select_option("#gbHead", "serif")
    await page.set_input_files("#gbLogo", png_file(tmp / "logo.png", (255, 255, 255), (400, 200)))
    await page.wait_for_selector(".gfx-logo", timeout=10000)
    assert await page.evaluate("JSON.parse(localStorage.getItem('jarvis_brand')).colors[0]") == "#ff3366"

    # Skabelon med QR → editor
    await page.locator('[data-tpl="kupon"]').click()
    await page.wait_for_selector("#gfxCv", timeout=10000)
    n0 = await page.evaluate(f"{S}.design.pages[0].els.length")
    # Elementer: stjerne, ikon, QR, logo
    await page.locator('[data-a="elements"]').click()
    await page.locator('[data-k="shape:star"]').click()
    await page.locator('[data-a="elements"]').click()
    await page.locator('[data-k="icon:📍"]').click()
    await page.locator('[data-a="elements"]').click()
    await page.locator("#gpQrNew").fill("https://jarvis.dk")
    await page.locator("#gpQrAdd").click()
    await page.locator('[data-a="elements"]').click()
    await page.locator("#gpLogo").click()
    await page.wait_for_function(f"{S}.design.pages[0].els.length === {n0 + 4}", timeout=10000)
    kinds = await page.evaluate(f"{S}.design.pages[0].els.slice(-4).map((e) => e.type + (e.shape ? ':' + e.shape : ''))")
    assert kinds == ["shape:star", "text", "qr", "image"], kinds
    if shots:
        await page.locator('[data-a="elements"]').click()
        await page.screenshot(path=str(shots / f"design2-elementer-{name}.png"))
        await page.locator('[data-gtab="props"]').first.click()

    # Vælg flere (shift-klik) → justér venstre → gruppér → træk flytter begge
    box = await page.locator("#gfxCv").bounding_box()
    k = box["width"] / 559
    els = await page.evaluate(f"{S}.design.pages[0].els")
    star, icon = next(e for e in els if e.get("shape") == "star"), next(e for e in els if e.get("text") == "📍")
    # læg dem forskudt, så de ikke dækker hinanden
    await page.evaluate(f"(() => {{ const d = {S}.design; const p = d.pages[0]; const s = p.els.find((e) => e.id === '{star['id']}'), i = p.els.find((e) => e.id === '{icon['id']}'); s.x = 60; s.y = 230; i.x = 200; i.y = 300; }})()")
    await page.evaluate("document.querySelector('#gfxPages button[data-pg=\"0\"]').click()")
    star = await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.id === '{star['id']}')"); icon = await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.id === '{icon['id']}')")
    at = lambda e: (box["x"] + (e["x"] + e["w"] / 2) * k, box["y"] + (e["y"] + e["h"] / 2) * k)
    await page.mouse.click(*at(star))
    await page.keyboard.down("Shift"); await page.mouse.click(*at(icon)); await page.keyboard.up("Shift")
    await page.wait_for_function(f"{S}.design && document.querySelector('#gfxProps h4')?.textContent === '2 valgt'", timeout=5000)
    await page.locator('[data-align2="left"]').click()
    xs = await page.evaluate(f"[{S}.design.pages[0].els.find((e) => e.id === '{star['id']}').x, {S}.design.pages[0].els.find((e) => e.id === '{icon['id']}').x]")
    assert abs(xs[0] - xs[1]) < 0.5, xs
    await page.locator("#gpGroup").click()
    g = await page.evaluate(f"[{S}.design.pages[0].els.find((e) => e.id === '{star['id']}').group, {S}.design.pages[0].els.find((e) => e.id === '{icon['id']}').group]")
    assert g[0] and g[0] == g[1], g
    await page.mouse.click(box["x"] + 5, box["y"] + box["height"] - 5)   # fravælg
    star = await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.id === '{star['id']}')"); icon0 = await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.id === '{icon['id']}')")
    sx, sy = at(star)
    await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 30 * k, sy + 20 * k, steps=5); await page.mouse.up()
    icon1 = await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.id === '{icon['id']}')")
    assert abs(icon1["x"] - icon0["x"] - 30) < 3 and abs(icon1["y"] - icon0["y"] - 20) < 3, (icon0, icon1)
    if shots: await page.screenshot(path=str(shots / f"design2-gruppe-{name}.png"))

    # Lag: skjul QR-koden
    await page.locator('[data-a="layers"]').click()
    await page.wait_for_selector(".gfx-layers", timeout=5000)
    qr_id = await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.type === 'qr').id")
    await page.locator(f'[data-lhide="{qr_id}"]').click()
    assert await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.id === '{qr_id}').hidden") is True
    if shots: await page.screenshot(path=str(shots / f"design2-lag-{name}.png"))
    await page.locator('[data-gtab="props"]').first.click()

    # Foto → sort/hvid filter
    await page.set_input_files("#gfxFile", png_file(tmp / "foto.png"))
    await page.wait_for_selector("#gpGray", timeout=10000)
    await page.locator("#gpGray").check()
    await page.wait_for_function(f"{S}.design.pages[0].els.at(-1).filter?.gray === true", timeout=5000)
    await page.wait_for_timeout(300)
    gray = await page.evaluate(f"(() => {{ const e = {S}.design.pages[0].els.at(-1), cv = document.querySelector('#gfxCv'), k = cv.width / 559; const d = cv.getContext('2d').getImageData(Math.round((e.x + e.w / 2) * k), Math.round((e.y + e.h / 2) * k), 1, 1).data; return [d[0], d[1], d[2]]; }})()")
    assert max(gray) - min(gray) <= 3, f"billedet er ikke sort/hvidt: {gray}"

    # Kontur på titlen
    await page.evaluate(f"(() => {{ const e = {S}.design.pages[0].els.find((x) => x.id === 'titel'); }})()")
    t = await page.evaluate(f"{S}.design.pages[0].els.find((x) => x.id === 'titel')")
    # vælg titlen i lag-listen (fotoet ligger ovenpå)
    await page.locator('[data-a="layers"]').click()
    await page.locator('[data-lsel="titel"]').click()
    await page.locator('[data-gtab="props"]').first.click()
    await page.wait_for_selector("#gpOut", state="attached", timeout=5000)
    await page.locator("#gpOut").check()
    await page.wait_for_function(f"{S}.design.pages[0].els.find((x) => x.id === 'titel').outline === '#000000'", timeout=5000)

    # Brug brandet (tryk på tom plads → sidepanelet)
    await page.keyboard.press("Escape")
    await page.locator("#gfxCv").scroll_into_view_if_needed()
    box = await page.locator("#gfxCv").bounding_box()
    await page.mouse.click(box["x"] + 3, box["y"] + 3)
    await page.wait_for_selector("#gpBrand", state="attached", timeout=5000)
    await page.locator("#gpBrand").click()
    await page.wait_for_function(f"{S}.design.pages[0].els.find((x) => x.id === 'titel').font === 'serif'", timeout=5000)
    cols = await page.evaluate("JSON.parse(localStorage.getItem('jarvis_brand')).colors")
    used = await page.evaluate(f"{S}.design.pages[0].els.flatMap((e) => [e.fill, e.color, e.stroke])")
    assert '#ff3366' in used or sum(c in used for c in cols) >= 2, (cols, used)

    # Kopi i Instagram-format → PDF i 190,5 mm
    await page.select_option("#gpCopyFmt", "ig")
    await page.locator("#gpCopy").click()
    await page.wait_for_function(f"{S}.design.format === 'ig' && {S}.design.title.includes('Instagram')", timeout=5000)
    async with page.expect_download(timeout=60000) as dl:
        await page.locator('[data-a="pdf"]').click()
    from pypdf import PdfReader
    r = PdfReader(await (await dl.value).path())
    assert len(r.pages) == 1 and abs(float(r.pages[0].mediabox.width) - 190.5 * 72 / 25.4) < 1
    if shots:
        await page.wait_for_timeout(300)
        await page.screenshot(path=str(shots / f"design2-kopi-{name}.png"))
    await page.wait_for_function("!document.querySelector('.vt-enter')", timeout=10000)
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert w <= 1, f"vandret scroll {w}px ({name})"
    assert not errors, errors
    print("ok", name)
    await browser.close()


async def main():
    shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if shots: shots.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "computer", {"width": 1280, "height": 900}, shots)
        await run(p, "telefon", {"width": 390, "height": 844}, shots)

asyncio.run(main())
