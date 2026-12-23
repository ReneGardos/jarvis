"""Browsertest: Design-studie 3 – link der kan klikkes i PDF'en, rigtig (søgbar) tekst i PDF'en, fjern baggrund på et foto,
animation pr. side med afspil, gem som video, og et Skriv-dokument åbnet i Design-studiet. Computer og telefon.

Kør:  python lite/tests/grafik3_ui.py [mappe-til-skærmbilleder]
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



def png_file(path, color=(220, 120, 60), size=(900, 600)):
    from PIL import Image, ImageDraw
    im = Image.new("RGB", size, color); d = ImageDraw.Draw(im); d.ellipse([200, 100, 700, 500], fill=(40, 160, 220)); im.save(path)
    return str(path)



def product_png(path):
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (800, 600), (238, 238, 232)); d = ImageDraw.Draw(im)
    d.ellipse([250, 150, 550, 450], fill=(200, 40, 60)); d.rectangle([370, 80, 430, 160], fill=(60, 60, 60)); im.save(path)
    return str(path)


async def run(p, name, vp, shots):
    tmp = pathlib.Path(tempfile.mkdtemp())
    browser = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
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
    await page.evaluate("import('./app.js').then((a) => { window.__app = a; a.go('grafik'); })")
    await page.wait_for_selector(".gfx-gal", timeout=30000)
    await page.evaluate("import('./grafik-ui.js').then((m) => { window.__g = m; })")
    await page.wait_for_function("window.__g && document.querySelectorAll('.gfx-th canvas').length >= 22", timeout=15000)
    S = "window.__g.snapshot()"

    await page.locator('[data-tpl="kupon"]').click()
    await page.wait_for_selector("#gfxCv", timeout=10000)

    # Link på titlen (vælg via lag-listen)
    await page.locator('[data-a="layers"]').click()
    await page.locator('[data-lsel="titel"]').click()
    await page.locator('[data-gtab="props"]').first.click()
    await page.locator("#gpLink").fill("jarvis.dk")
    await page.locator("#gpLink").dispatch_event("change")
    await page.wait_for_function(f"{S}.design.pages[0].els.find((e) => e.id === 'titel').link === 'https://jarvis.dk'", timeout=5000)
    await page.locator("#gpLink").fill("javascript:alert(1)")
    await page.locator("#gpLink").dispatch_event("change")
    assert await page.evaluate(f"{S}.design.pages[0].els.find((e) => e.id === 'titel').link") == "https://jarvis.dk"

    # Fjern baggrund på et foto
    await page.set_input_files("#gfxFile", product_png(tmp / "vare.png"))
    await page.wait_for_selector("#gpRmBg", timeout=10000)
    before = await page.evaluate(f"{S}.design.pages[0].els.at(-1).src.slice(0, 15)")
    await page.locator("#gpRmBg").click()
    await page.wait_for_function(f"{S}.design.pages[0].els.at(-1).src.startsWith('data:image/png')", timeout=15000)
    await page.wait_for_timeout(400)
    # pixel lige inden for fotoets hjørne skal nu vise kuponens baggrund (eller hvad der ligger bag), ikke den grå fotobaggrund
    px = await page.evaluate(f"""(() => {{ const e = {S}.design.pages[0].els.at(-1), cv = document.querySelector('#gfxCv'), k = cv.width / (cv.clientWidth ? {S}.design && cv.width / (cv.clientWidth * Math.min(2, devicePixelRatio || 1)) * cv.clientWidth : 1);
      const im = new Image(); return new Promise((res) => {{ im.onload = () => {{ const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0);
        res([x.getImageData(3, 3, 1, 1).data[3], x.getImageData(im.width >> 1, im.height >> 1, 1, 1).data[3]]); }}; im.src = e.src; }}); }})()""")
    assert px[0] == 0 and px[1] == 255, f"baggrunden er ikke fjernet: {px} (før {before})"
    if shots: await page.screenshot(path=str(shots / f"design3-uden-baggrund-{name}.png"))

    # Animation på siden + afspil
    await page.evaluate("document.activeElement?.blur()")
    await page.keyboard.press("Escape")
    await page.wait_for_selector("#gpAnim", state="attached", timeout=5000)
    await page.select_option("#gpAnim", "pop")
    await page.wait_for_function(f"{S}.design.pages[0].anim === 'pop'", timeout=5000)
    # under afspilning er titlen endnu ikke kommet frem i starten
    sig = "(() => { const c = document.querySelector('#gfxCv'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 997) s += d[i]; return s; })()"
    await page.locator("#gpPlay").click()
    a = await page.evaluate(sig); await page.wait_for_timeout(4500); b = await page.evaluate(sig)
    assert a != b, "afspilningen ændrer ikke billedet"

    # Video
    async with page.expect_download(timeout=90000) as dl:
        await page.locator('[data-a="video"]').click()
    vid = pathlib.Path(await (await dl.value).path()).read_bytes()
    exp = await page.evaluate(f"{S}.lastExport")
    assert exp["kind"] == "video" and len(vid) > 20000, (exp, len(vid))
    assert vid[:4] == b"\x1a\x45\xdf\xa3" or vid[4:8] == b"ftyp", vid[:12]

    # PDF: rigtig tekst + klikbart link + QR-link
    async with page.expect_download(timeout=60000) as dl:
        await page.locator('[data-a="pdf"]').click()
    from pypdf import PdfReader
    r = PdfReader(await (await dl.value).path())
    txt = r.pages[0].extract_text()
    assert "Rabat" in txt and "rengøring" in txt, txt
    uris = [a.get_object()["/A"]["/URI"] for a in r.pages[0].get("/Annots", [])]
    assert "https://jarvis.dk" in uris, uris

    # Skriv → Design-studie
    await page.evaluate("""Promise.all([import('./docs.js'), import('./docs-ui.js')]).then(([D, U]) => { const d = D.normalizeDoc({ title: 'Nyhedsbrev december', subtitle: 'Nyt fra foreningen', sections: [
      { kind: 'text', title: 'Julefrokost', md: 'Vi holder julefrokost den 12. december. ' .repeat(30) }, { kind: 'list', title: 'Husk', items: ['Tag en gave med', 'Tilmeld dig'] } ] });
      U.saveDoc(d); localStorage.setItem('jarvis_write_doc', d.id); })""")
    await page.evaluate("window.__app.go('skriv')")
    await page.wait_for_selector('[data-wr="design"]', timeout=20000)
    await page.locator('[data-wr="design"]').click()
    await page.wait_for_function(f"document.querySelector('#gfxCv') && {S}.design.title === 'Nyhedsbrev december'", timeout=20000)
    d = await page.evaluate(f"{S}.design")
    assert d["format"] == "a4" and len(d["pages"]) >= 2, len(d["pages"])
    assert any(e.get("text") == "•  Tag en gave med" for p_ in d["pages"] for e in p_["els"])
    if shots:
        await page.wait_for_timeout(400)
        await page.screenshot(path=str(shots / f"design3-fra-skriv-{name}.png"))
        await page.locator('#gfxPages [data-pg="1"]').click()
        await page.wait_for_timeout(400)
        await page.locator("#gfxCv").screenshot(path=str(shots / f"design3-fra-skriv-side2-{name}.png"))
    await page.wait_for_function("!document.querySelector('.vt-enter')", timeout=10000)
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert w <= 1, f"vandret scroll {w}px ({name})"
    assert not errors, errors
    print("ok", name, exp["type"], len(vid), "bytes")
    await browser.close()


async def main():
    shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if shots: shots.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "computer", {"width": 1280, "height": 900}, shots)
        await run(p, "telefon", {"width": 390, "height": 844}, shots)

asyncio.run(main())
