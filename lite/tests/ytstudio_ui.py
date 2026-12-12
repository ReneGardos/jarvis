"""YouTube-studiet: manus → video (gratis billeder, undertekster) → godkendelseskø → ja → udgivet.

Kør:  python lite/tests/ytstudio_ui.py
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})



# Lille rødt PNG-billede som "AI-billede"
import base64, struct, zlib
def png(w=64, h=64):
    raw = b"".join(b"\x00" + b"\xc0\x30\x30" * w for _ in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")
IMG = png()
IMG_HITS = []

EP = {"id": "ytA", "status": "manus", "format": "short", "seed": 5, "lavet": 1, "titel": "Tre fejl ved vinduespudsning",
      "beskrivelse": "Undgå striber.", "tags": ["vinduer", "tips"],
      "scener": [{"tekst": "Striber på ruden? Det er næsten altid den samme fejl.", "overlay": "Striber?", "billede": "streaky window"},
                 {"tekst": "Abonnér for flere tips.", "overlay": "Abonnér", "billede": "clean window"}]}


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", accept_downloads=True)
        await ctx.add_init_script("""localStorage.setItem('jarvis_backend_token','t');
          localStorage.setItem('jarvis_backend_user', JSON.stringify({id:1, role:'super_admin', email:'r@x', name:'René'}));
          localStorage.setItem('jarvis_device_account','1'); localStorage.setItem('jarvis_onboarded','1');
          globalThis.__YT_IMG_GAP = 50; globalThis.__YT_VOICE_WAIT = 1500; globalThis.confirm = () => true;""")
        page = await ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}

        async def img(route):
            IMG_HITS.append(route.request.url)
            await route.fulfill(status=200, body=IMG, headers={"content-type": "image/png", "access-control-allow-origin": "*"})

        async def api(route):
            if route.request.method == "OPTIONS":
                return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
            u = urlsplit(route.request.url).path
            if u in ("/api/auth/me", "/api/me"):
                return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "r@x", "name": "René", "role": "super_admin"}))
            if u.startswith("/api/sync"):
                return await route.abort()
            return await route.fulfill(status=200, headers=h, body=json.dumps({"items": []}))
        await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, "https://image.pollinations.ai/")) else r.fallback())
        await page.route("https://image.pollinations.ai/**", img)
        await page.route(API + "/**", api)
        await page.route(BASE + "**", serve)
        await page.goto(BASE + "index.html")
        await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
        await page.evaluate("""(ep) => import('./core.js').then((c) => { c.state.settings.yt = { kanal: { navn: 'Rent & Pænt', emne: 'rengøringstips', stil: 'rolig', sprog: 'da', format: 'short', frekvens: '3uge', tidspunkt: '17:00' }, episoder: [ep] }; c.save('settings'); })""", EP)
        await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
        await page.wait_for_selector("#sheet:not(.hidden)", timeout=20000)
        await page.locator('#sheet button[data-tool="youtube"]').click()
        await page.wait_for_selector(".yt-ep", timeout=20000)
        ok = []
        ok.append(("siden vises med kanal og kø", await page.locator("h2", has_text="YouTube-studie").count() == 1 and "Venter på dit ja (0)" in await page.text_content(".yt-queue")))
        import time; t0 = time.time()
        await page.click("[data-yt=make][data-id=ytA]")
        await page.wait_for_selector("[data-yt=yes][data-id=ytA]", timeout=90000)
        print("render s", round(time.time() - t0, 1))
        wide = await page.evaluate("[...document.querySelectorAll('#view *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0,5).map(e => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right))")
        print("wide", wide)
        ok.append(("to billeder hentet fra den gratis kilde", len(IMG_HITS) == 2 and "streaky%20window" in IMG_HITS[0]))
        ok.append(("videoen venter på ja", "Venter på dit ja (1)" in await page.text_content(".yt-queue")))
        dur = await page.evaluate("""async () => { const v = document.querySelector('[data-vid=ytA]'); for (let i = 0; i < 50 && !v.src; i++) await new Promise(r => setTimeout(r, 100));
            await new Promise((res) => { if (v.readyState >= 1) return res(); v.onloadedmetadata = res; v.onerror = res; setTimeout(res, 8000); });
            if (v.duration === Infinity) { v.currentTime = 1e9; await new Promise((r) => { v.ondurationchange = r; setTimeout(r, 4000); }); } return v.duration; }""")
        size = await page.evaluate("""() => new Promise((res) => { const r = indexedDB.open('jarvis-yt'); r.onsuccess = () => { const g = r.result.transaction('videos').objectStore('videos').get('ytA'); g.onsuccess = () => res(g.result ? g.result.size : 0); }; })""")
        ok.append((f"en rigtig videofil er gemt på enheden ({size} bytes, varighed {dur})", size > 5000 and 5 < dur < 12))
        st = await page.evaluate("import('./core.js').then((c) => c.state.settings.yt.episoder[0])")
        ok.append(("uden stemme vises en forklaring", any("uden stemme" in n for n in st.get("noter", []))))
        async with page.expect_download(timeout=15000) as dl:
            await page.click("[data-yt=yes][data-id=ytA]")
        d = await dl.value
        import os; await d.save_as("/tmp/yt_test_video.webm") if os.environ.get("YT_SAVE") else None
        ok.append(("ja henter videoen med titlen som filnavn", d.suggested_filename.startswith("tre-fejl-ved-vinduespudsning.")))
        await page.wait_for_selector("[data-yt=done][data-id=ytA]", timeout=5000)
        st = await page.evaluate("import('./core.js').then((c) => c.state.settings.yt.episoder[0])")
        ok.append(("status er godkendt efter ja", st["status"] == "godkendt" and st.get("godkendtAt")))
        await page.click("[data-yt=done][data-id=ytA]")
        st = await page.evaluate("import('./core.js').then((c) => c.state.settings.yt.episoder[0])")
        ok.append(("kan markeres som udgivet", st["status"] == "udgivet"))
        sw = await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        ok.append(("ingen vandret rulning på telefon", sw))
        ok.append(("ingen JS-fejl", not errors))
        for name, good in ok:
            print(("OK  " if good else "FEJL") + " " + name)
        if errors:
            print(errors[:3])
        await b.close()
        sys.exit(0 if all(g for _, g in ok) else 1)


asyncio.run(main())
