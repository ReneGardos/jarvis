"""Browsertest: Enheder – hjemmebase, find enheder, knapper, radio, fejl og menu (telefon + computer).

Kør:  python lite/tests/enheder_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"

DEVICES = [
    {"id": "a1", "name": "Stue-TV", "kind": "tv", "kind_label": "TV", "brand": "LG Electronics", "model": "OLED55C2", "ip": "192.168.1.30",
     "protocols": ["dlna", "lg", "airplay"], "can": ["play_url", "play", "pause", "stop", "volume", "mute", "off", "key", "status", "on", "mirror"]},
    {"id": "b2", "name": "Køkken", "kind": "speaker", "kind_label": "Højttaler/radio", "brand": "Sonos", "model": "One", "ip": "192.168.1.60",
     "protocols": ["dlna", "sonos"], "can": ["play_url", "play", "pause", "stop", "volume", "mute", "status"]},
    {"id": "c3", "name": "Bosch ovn", "kind": "appliance", "kind_label": "Hvidevare", "brand": "BSH", "model": "", "ip": "192.168.1.70",
     "protocols": ["homeconnect"], "can": ["via_ha"], "how": "Styres gennem Home Assistant med producentens konto (ingen åben styring direkte på netværket)."},
]


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"hub": False, "old": False}

    async def api(route):
        req = route.request
        path = req.url[len(API):].split("?")[0]
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h, body="")
        out = {}
        if path == "/api/devices":
            out = [{"id": 5, "name": "Renés Mac", "status": "active", "online": True, "capabilities": ["net_scan"], "platform": "mac"}] if st["hub"] else []
        elif path == "/api/devices/pair":
            out = {"code": "ABCD2345", "device_id": 5}
        elif path == "/api/devices/5/actions" and req.method == "POST":
            body = json.loads(req.post_data or "{}")
            calls.append(body)
            a, args = body["action"], body["args"]
            if st["old"]:
                out = {"id": 1, "status": "failed", "error": "Ukendt handling: net_scan", "result": {}}
            elif a == "net_scan":
                out = {"id": 1, "status": "done", "result": {"devices": DEVICES, "count": 3}}
            elif a == "net_play":
                out = {"id": 2, "status": "done", "result": {"device": "Køkken", "playing": "DR P3", "via": "dlna"}}
            elif a == "net_control" and args.get("command") == "off":
                out = {"id": 3, "status": "failed", "error": "TV'et venter på dig: vælg Ja på TV'et, når det spørger om Jarvis – og prøv igen", "result": {}}
            else:
                out = {"id": 4, "status": "done", "result": {"device": "Stue-TV", "done": args.get("command"), "volume": 25}}
        await route.fulfill(status=200, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    assert await page.locator('[data-tool="enheder"]').count() >= 1, "Enheder mangler i menuen"

    # 1) ingen hjemmebase → vejledning + kode med begge kommandoer
    await page.evaluate("import('./app.js').then((m) => m.go('enheder'))")
    await page.wait_for_selector("#enhPair", timeout=60000)
    assert "tilføj en hjemmebase" in (await page.inner_text("#enhBody")).lower()
    await page.click("#enhPair")
    await page.wait_for_selector("#enhPairOut .pair-code")
    txt = await page.inner_text("#enhPairOut")
    assert "mac/get.sh | bash -s -- ABCD2345" in txt and "mac/hub.sh | bash -s -- ABCD2345" in txt, txt
    if SHOTS: await page.screenshot(path=str(SHOTS / f"enheder-{name}-1-kode.png"), full_page=True)

    # 2) hjemmebasen er forbundet → søger selv og viser enhederne i grupper
    st["hub"] = True
    await page.evaluate("import('./app.js').then((m) => { m.go('chat'); m.go('enheder'); })")
    await page.wait_for_selector(".enh[data-id=a1]", timeout=30000)
    assert calls and calls[0]["action"] == "net_scan", calls
    body = await page.inner_text("#enhBody")
    assert "Hjemmebase: Renés Mac" in body and "3 enheder fundet – 2 kan styres herfra" in body, body
    heads = await page.eval_on_selector_all("#enhList h3", "els => els.map(e => e.textContent)")
    assert heads == ["TV og streaming", "Radio og højttalere", "Hvidevarer"], heads
    assert "Home Assistant" in await page.inner_text(".enh[data-id=c3]") and await page.locator(".enh[data-id=c3] button").count() == 0
    await page.wait_for_function("!document.querySelector('#view.vt-enter')")
    await page.wait_for_timeout(400)
    wide = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 1, f"vandret scroll: {wide}px"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"enheder-{name}-2-liste.png"), full_page=True)

    # 3) knapper: lyd op, radio, og en enhed, der venter på godkendelse
    await page.click(".enh[data-id=a1] [data-b=up]")
    await page.wait_for_function("document.querySelector('.enh[data-id=a1] .enh-out').textContent.includes('skruet op')")
    assert calls[-1] == {"action": "net_control", "args": {"device": "a1", "command": "volume_up"}, "wait": True}, calls[-1]
    await page.fill(".enh[data-id=b2] .enh-play input", "P3")
    await page.click(".enh[data-id=b2] .enh-play button")
    await page.wait_for_function("document.querySelector('.enh[data-id=b2] .enh-out').textContent.includes('afspiller nu DR P3')")
    assert calls[-1]["args"] == {"device": "b2", "radio": "P3"}, calls[-1]
    await page.fill(".enh[data-id=b2] .enh-play input", "file:///etc/passwd")
    n = len(calls)
    await page.click(".enh[data-id=b2] .enh-play button")
    await page.wait_for_timeout(300)
    assert len(calls) == n, "en fil-adresse må aldrig sendes"
    await page.click(".enh[data-id=a1] [data-b=off]")
    await page.wait_for_function("document.querySelector('.enh[data-id=a1] .enh-out').textContent.includes('vælg Ja på TV')")
    await page.click(".enh[data-id=a1] [data-b=mirror]")
    await page.wait_for_function("document.querySelector('.enh[data-id=a1] .enh-out').textContent.includes('dele skærmen')")
    assert calls[-1] == {"action": "net_mirror", "args": {"device": "a1"}, "wait": False}, calls[-1]
    if SHOTS: await page.screenshot(path=str(SHOTS / f"enheder-{name}-3-brug.png"), full_page=True)

    # 4) gammel hjemmebase → besked om at opdatere (ikke en teknisk fejl)
    st["old"] = True
    await page.click("#enhScan")
    await page.wait_for_function("document.querySelector('#enhMsg').textContent.includes('ældre version')")
    assert not errors, errors
    await browser.close()
    print(f"ok {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 800})


asyncio.run(main())
