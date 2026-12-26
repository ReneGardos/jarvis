"""Browsertest: byg selv i Jarvis Labs på computer og telefon – med rigtig 3D (WebGL i software).

  1. Chat: "byg en terrasse på 4 x 6 m" → Labs åbner og bygger terrassen uden at spørge.
  2. Tegninger: målplan, skæreliste, opskæring, indkøb, samletrin og et delark vises og fylder ikke mere end skærmen.
  3. Ret et mål → tegningerne følger med. Hele sættet hentes som PDF.
  4. "tegn en carport" bliver i Tegning; med "skæreliste" kommer den i Labs med skråbånd og spær.
  5. "lav produktionstegninger til en grill" → fri konstruktion (falsk AI) med emneliste, opskæring, indkøb og samletrin.
Kør:  python lite/tests/bygselv_ui.py [mappe-til-skærmbilleder] [computer|telefon]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5237/"
GRILL = json.loads((ROOT / "tests" / "fri_eksempler.json").read_text(encoding="utf-8"))["grill"]


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


async def run(p, name, viewport, touch):
    browser = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
    ctx = await browser.new_context(viewport=viewport, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); errors = []; page.on("pageerror", lambda e: errors.append(str(e) + " @ " + str(getattr(e, "stack", ""))[:600]))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    lager = {}   # serveren husker samlingerne ligesom den rigtige, ellers tror synkroniseringen, at projektet er slettet et andet sted
    async def sync(route):
        k = route.request.url.split("/api/sync/")[1].split("?")[0]; q = lager.setdefault(k, {"rev": 0, "data": []})
        if route.request.method == "PUT": q["data"] = json.loads(route.request.post_data)["data"]; q["rev"] += 1
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-methods": "*", "access-control-allow-headers": "*"}, body=json.dumps(q))
    await page.route("**/api/sync/**", sync)
    ai = []
    async def chat(route):
        m = json.loads(route.request.post_data or "{}").get("messages", []); sp = str(m[0].get("content")) if m else ""; out = '{"memories":[]}'
        if "Du er konstruktør og tegner arbejdstegninger" in sp: ai.append(str(m[-1].get("content"))); out = json.dumps(GRILL, ensure_ascii=False)
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body="data: " + json.dumps({"text": out}, ensure_ascii=False) + "\n\ndata: " + json.dumps({"done": {"finish": "stop"}}) + "\n\n")
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("import('./app.js').then((a) => { window.__go = a.go; a.go('chat'); })"); await page.wait_for_selector("#input", timeout=30000)
    press = lambda sel: page.locator(sel).first.tap() if touch else page.locator(sel).first.click()
    async def sek(k):   # på telefon gennem bundmenuens "Alt", på computer i siden
        if not touch: return await press(f".lb-nav [data-sek='{k}']")
        await press("[data-dock='Alt']"); await press(f".lb-afd [data-sek='{k}']")
    klar = lambda: page.wait_for_selector("#lb3d[data-klar='1'] canvas", timeout=90000)
    akt = lambda: page.evaluate("import('./core.js').then(({ state }) => { const p = state.lab.find((x) => x.id === state.settings.labAktiv); return { ...p, nu: p.ver[p.cur].param }; })")
    async def shot(n):
        await page.wait_for_timeout(450)
        w = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert w[0] <= w[1] + 1, (name, n, w)
        if SHOTS: await page.wait_for_timeout(600); await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))
    async def ark(t):
        await page.select_option("[data-tegn]", t)
        try: await page.wait_for_selector(f"#lbArk[data-klar='{t}'] svg", timeout=60000)
        except Exception: raise AssertionError((name, t, await page.locator("#lbArk").inner_text(), await page.locator("[data-tegn]").input_value(), errors))
        return await page.locator("#lbArk svg").first.evaluate("(e) => e.outerHTML")

    # 1 – fra chatten: alle mål er sagt, så terrassen bygges med det samme
    await page.fill("#input", "byg en terrasse på 4 x 6 m"); await page.press("#input", "Enter"); await klar(); p1 = await akt()
    assert p1["type"] == "terrasse" and p1["nu"]["L"] == 6000 and p1["nu"]["B"] == 4000, p1; assert int(await page.get_attribute("#lb3d", "data-dele")) > 40; await shot("1-terrasse")
    # 2 – de nye ark
    await sek("tegninger"); valg = await page.locator("[data-tegn] option").evaluate_all("(o) => o.map((x) => x.value)")
    for t in ["maalplan", "skaereliste", "opskaering", "indkoeb", "trin"]: assert t in valg, (t, valg)
    m = await ark("maalplan"); assert "Krydsmål" in m and "Overkant terrasse" in m, m[:300]; await shot("2-maalplan")
    assert "Kaplængde mm" in await ark("skaereliste"); await shot("3-skaereliste")
    assert "rest" in await ark("opskaering"); await shot("4-opskaering")
    assert "Terrasseskruer" in await ark("indkoeb")
    assert "Læg strøerne" in await ark("trin"); await shot("5-trin")
    dele = [v for v in valg if v.startswith("del-")]; assert len(dele) >= 3, valg; assert "Tværsnit" in await ark(dele[0]); await shot("6-delark")
    # 3 – ret et mål: tegningerne følger med, og hele sættet kan hentes
    await sek("model"); await klar(); await press("[data-g='fane'][data-v='param']"); i = page.locator(".lb-panel [data-p='L']"); await i.fill("7000"); await i.press("Tab"); await page.wait_for_function("document.querySelector('.lb-navn').textContent.includes('rev. B')"); assert (await akt())["nu"]["L"] == 7000
    await sek("tegninger"); assert ">7.000<" in await ark("maalplan")
    async with page.expect_download(timeout=120000) as d: await press("[data-g='pdf']")
    pdf = pathlib.Path(await (await d.value).path()).read_bytes(); assert pdf[:5] == b"%PDF-" and len(pdf) > 40000, len(pdf)
    # 4 – carporten: plantegning i Tegning, produktionstegninger i Labs
    lab = await page.evaluate("import('./lab-vil.js').then((v) => [v.vilLab('tegn en carport'), v.vilLab('byg en carport på 3,6 x 6 m med skæreliste')])"); assert lab[0] is None and lab[1]["type"] == "carport", lab
    await page.evaluate("window.__go('chat')"); await page.wait_for_selector("#input"); await page.fill("#input", "byg en carport på 3,6 x 6 m med skæreliste"); await page.press("#input", "Enter"); await klar(); q = await akt(); assert q["type"] == "carport" and q["nu"]["B"] == 3600, q; await shot("7-carport")
    await sek("tegninger"); assert "Sæt skråbånd i" in await ark("trin"); assert "Hak 45" in await ark("del-spaer"); await shot("8-spaer")
    await sek("beregning"); assert await page.locator(".lb-calc").count() >= 2; assert await page.locator(".lb-calc.nej").count() == 0; await shot("9-beregning")
    # 5 – hvad som helst: en grill beskrevet af (en falsk) AI bliver til emneliste, opskæring, indkøb og samletrin
    await page.evaluate("window.__go('chat')"); await page.wait_for_selector("#input"); await page.fill("#input", "lav produktionstegninger til en grill"); await page.press("#input", "Enter"); await klar(); g = await akt(); assert g["type"] == "fri" and "Kulgrill" in g["navn"], g["navn"]; assert ai and "grill" in ai[0], ai; await shot("10-grill")
    await sek("tegninger"); valg = await page.locator("[data-tegn] option").evaluate_all("(o) => o.map((x) => x.value)")
    for t in ["skaereliste", "opskaering", "indkoeb", "trin"]: assert t in valg, (t, valg)
    e = await ark("skaereliste"); assert "emneliste" in e and "Rør Ø30×2" in e, e[:300]; await shot("11-emneliste")
    assert "Brændkammer" in await ark("trin"); await shot("12-grilltrin"); assert "Maskinskrue M6" in await ark("indkoeb")
    assert not errors, errors
    await browser.close(); print(f"OK {name}")


async def main():
    kun = sys.argv[2] if len(sys.argv) > 2 else None
    if kun == "ipad": return
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        for name, vp, touch in [("computer", {"width": 1366, "height": 850}, False), ("telefon", {"width": 390, "height": 844}, True)]:
            if not kun or kun == name: await run(p, name, vp, touch)

if __name__ == "__main__": asyncio.run(main())
