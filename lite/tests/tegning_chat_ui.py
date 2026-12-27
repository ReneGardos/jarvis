"""Jarvis-chatten i Tegning på telefon, iPad og computer: åbnes fra alle flader, retter tegningen, forstår det valgte, fortryder, svarer og husker."""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]; BASE = "http://jarvis.test/"
SIZES = [("telefon", 390, 844), ("ipad", 1180, 820), ("computer", 1440, 900)]
async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"; f = ROOT / path
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else mimetypes.guess_type(str(f))[0] or "application/octet-stream"})

async def run(b, navn, w, h, ud):
    ctx = await b.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=w < 1300, is_mobile=w < 1300)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); fejl = []; page.on("pageerror", lambda e: fejl.append(str(e)[:300])); ev = page.evaluate
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    ai = {"svar": "", "kald": [], "nede": False}
    async def chat(route):   # en efterlignet AI: svarer det, testen beder om
        if route.request.method == "OPTIONS": return await route.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        ai["kald"].append(route.request.post_data or "")
        if ai["nede"]: return await route.fulfill(status=400, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body='{"error":"nede"}')
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body="".join("data: " + json.dumps(d) + "\n\n" for d in [{"text": ai["svar"]}, {"done": {"finish": "stop"}}]))
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await ev("Promise.all([import('./core.js'), import('./cad.js')]).then(([m, c]) => { window.__c = m; const h = c.demoHouse(); h.items = []; m.state.settings.cadModel = h; m.state.settings.cadPane = 'plan'; })")
    await ev("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(900)
    model = lambda js: ev(f"(() => {{ const m = window.__c.state.settings.cadModel; return {js}; }})()")
    async def klar(): await page.wait_for_function("!document.querySelector('#tegnChat').classList.contains('optaget')", timeout=60000); await page.wait_for_timeout(150)
    async def skriv(t): await page.fill("#tegnChat textarea", t); await page.click("#tegnChat .tc-s"); await klar(); return await page.locator("#tegnChat .tc-j").last.inner_text()

    # Knappen ses på alle flader, og chatten bliver åben, når man skifter flade
    for md in ("plan", "3d", "build", "docs", "proj"):
        await ev(f"document.querySelector(\".ws-modes [data-mode='{md}']\")?.click()"); await page.wait_for_timeout(300); assert await page.locator("#wsChat").is_visible(), (navn, md, "knappen mangler")
        r = await page.locator("#wsChat").bounding_box(); assert r["height"] >= 38 and r["x"] + r["width"] <= w + 1, (navn, md, r)
    await ev("document.querySelector(\".ws-modes [data-mode='plan']\").click()"); await page.wait_for_timeout(400); await page.click("#wsChat"); assert await page.locator("#tegnChat").is_visible()
    await ev("document.querySelector(\".ws-modes [data-mode='docs']\").click()"); await page.wait_for_timeout(400); assert await page.locator("#tegnChat").is_visible(), (navn, "chatten lukkede ved skift")
    await ev("document.querySelector(\".ws-modes [data-mode='plan']\").click()"); await page.wait_for_timeout(400)
    await ev("Promise.all(document.querySelector('#tegnChat').getAnimations().map(a => a.finished.catch(() => 0)))")   # panelet glider ind
    b0 = await page.locator("#tegnChat").bounding_box(); assert b0["x"] >= -1 and b0["x"] + b0["width"] <= w + 1 and b0["y"] + b0["height"] <= h + 1, (navn, b0)
    assert await ev("[...document.querySelectorAll('#tegnChat button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 34).length") == 0, (navn, "for små knapper")
    if ud: await page.screenshot(path=f"{ud}/{navn}_tom.png")

    # To ændringer i samme besked, og fortryd tager begge tilbage
    foer = await model("JSON.stringify(m.roof)"); s = await skriv("Skift til valmtag og gør taghældningen 35 grader")
    assert await model("m.roof.type") == "hip" and round(await model("m.roof.pitch")) == 35, (navn, s, await model("m.roof")); assert await page.locator("#tegnChat .tc-j li.ok").count() >= 1, (navn, s)
    await page.click("#tegnChat .tc-un"); await page.wait_for_timeout(500); assert await model("JSON.stringify(m.roof)") == foer, (navn, "fortryd"); assert "Fortrudt" in await page.locator("#tegnChat .tc-j").last.inner_text()

    # Et spørgsmål ændrer intet
    v = await model("JSON.stringify(m.walls)"); s = await skriv("Hvor mange vinduer er der?"); assert "vinduer" in s and await model("JSON.stringify(m.walls)") == v, (navn, s)

    # Det valgte: marker et vindue i planen, og skriv "den"
    await ev("import('./cad-ui.js').then(async u => { const m = window.__c.state.settings.cadModel, i = m.walls.findIndex(w => (w.openings || []).some(o => o.type === 'window')), j = m.walls[i].openings.findIndex(o => o.type === 'window'); window.__o = [i, j, m.walls[i].openings[j].width]; u.planVaelg({ open: { i, j } }); })"); await page.wait_for_timeout(700)
    assert "vinduet" in (await page.locator("#tegnChat .tc-v").inner_text()).lower(), navn
    s = await skriv("gør den 20 cm bredere"); assert await model("m.walls[window.__o[0]].openings[window.__o[1]].width - window.__o[2]") == 200, (navn, s)
    if ud: await page.screenshot(path=f"{ud}/{navn}_valgt.png")


    # AI: et svar med forslag, der kan trykkes på – og en opfølgning, hvor AI'en får samtalen med
    ai["svar"] = "Stuen får lys fra syd.\nFORSLAG: skift til fladt tag"; v = await model("JSON.stringify(m.walls)"); s = await skriv("Hvad synes du om lyset i huset?")
    assert "lys fra syd" in s and "FORSLAG" not in s and await model("JSON.stringify(m.walls)") == v, (navn, s); await page.locator("#tegnChat .tc-forslag button").last.click(); await page.wait_for_timeout(200); await klar(); assert await model("m.roof.type") == "flat", (navn, "forslag")
    await page.click("#tegnChat .tc-un"); await page.wait_for_timeout(400); assert await model("m.roof.type") != "flat", (navn, "fortryd forslag")
    n0 = len(ai["kald"]); ai["svar"] = json.dumps({"aendringer": [{"op": "tag", "type": "saddeltag", "haeldning": 45}], "svar": ""}); s = await skriv("lidt mere af det samme, som før"); assert round(await model("m.roof.pitch")) == 45 and "SAMTALEN INDTIL NU" in ai["kald"][n0], (navn, s, len(ai["kald"]) - n0)
    ai["nede"] = True; v = await model("JSON.stringify(m.walls)"); s = await skriv("Hvad kan gøres hyggeligere?"); assert "ikke ændret" in s and await model("JSON.stringify(m.walls)") == v, (navn, "AI nede", s); ai["nede"] = False

    # Samtalen huskes, når man går ud og ind
    n = await page.locator("#tegnChat .tc-u").count(); await ev("import('./app.js').then(m => m.go('chat'))"); await page.wait_for_timeout(500); await ev("import('./app.js').then(m => m.go('tegning'))"); await page.wait_for_selector("#tegnChat", state="attached", timeout=30000); await page.wait_for_timeout(700)
    assert await page.locator("#tegnChat").is_visible() and await page.locator("#tegnChat .tc-u").count() == n, (navn, "samtalen blev glemt")

    # 3D: chatten er åben, og tryk på taget og ydervæggen giver knapper
    await page.click("#tegnChat .tc-luk"); await ev("document.querySelector(\".ws-modes [data-mode='3d']\").click()"); await page.wait_for_selector("#view3d canvas", timeout=60000); await page.wait_for_function("document.querySelector('#v3dWrap').__cd", timeout=60000); await page.wait_for_timeout(2500)
    async def tryk(js):
        x, y = await ev(js); await page.mouse.click(x, y); await page.wait_for_timeout(500)
    await tryk("(() => { const m = window.__c.state.settings.cadModel, X = m.walls.flatMap(w => [w.x1, w.x2]), Y = m.walls.flatMap(w => [w.y1, w.y2]); return document.querySelector('#v3dWrap').__cd.skaerm((Math.min(...X) + Math.max(...X)) / 2, (Math.min(...Y) + Math.max(...Y)) / 2, m.wallHeight + 900); })()")
    assert await page.locator(".cd-bar [data-a=op]").is_visible(), (navn, "taget kan ikke vælges", await page.locator(".cd-bar.k3d, .cd-bar").last.inner_text())
    p0 = await model("m.roof.pitch ?? 25"); await page.click(".cd-bar [data-a=op]"); await page.wait_for_timeout(900); assert await model("m.roof.pitch") == p0 + 5, (navn, "hældning")
    br = await page.locator(".cd-bar:visible").bounding_box(); assert br["x"] >= 0 and br["x"] + br["width"] <= w, (navn, "bjælken er for bred", br)
    if ud: await page.screenshot(path=f"{ud}/{navn}_tag.png")
    await page.click(".cd-bar [data-a=chat]"); await page.wait_for_timeout(900); assert "tag" in (await page.locator("#tegnChat .tc-v").inner_text()).lower(), navn
    if ud: await page.wait_for_timeout(2500); await page.screenshot(path=f"{ud}/{navn}_3d.png")
    s = await skriv("skift det til fladt tag"); assert await model("m.roof.type") == "flat", (navn, s)
    assert not fejl, (navn, fejl); await ctx.close(); print(navn, "OK", flush=True)

async def main():
    ud = sys.argv[1] if len(sys.argv) > 1 else ""
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for n, w, h in SIZES: await run(b, n, w, h, ud)
        await b.close()
if __name__ == "__main__": asyncio.run(main())
