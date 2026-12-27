"""Browsertest: byg selv i Jarvis Labs på computer og telefon – med rigtig 3D (WebGL i software).

  1. Chat: "byg en terrasse på 4 x 6 m" → Labs åbner og bygger terrassen uden at spørge.
  2. Tegninger: målplan, skæreliste, opskæring, indkøb, samletrin og et delark vises og fylder ikke mere end skærmen.
  3. Ret et mål → tegningerne følger med. Hele sættet hentes som PDF.
  4. "tegn en carport" bliver i Tegning; med "skæreliste" kommer den i Labs med skråbånd og spær.
  5. "lav produktionstegninger til en grill" → fri konstruktion (falsk AI) med emneliste, opskæring, indkøb og samletrin.
Kør:  python lite/tests/bygselv_ui.py [mappe-til-skærmbilleder] [computer|ipad|telefon]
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
    ai = []; ret = []
    async def chat(route):
        m = json.loads(route.request.post_data or "{}").get("messages", []); sp = str(m[0].get("content")) if m else ""; out = '{"memories":[]}'
        if "Du retter en eksisterende konstruktion" in sp: ret.append(str(m[-1].get("content"))); await asyncio.sleep(0.6); out = '{"ret":[],"slet":[],"nye":[{"navn":"Sidebord","form":"kasse","maal":[200,300,20],"at":[415,0,680],"mat":"rustfri"}],"svar":"Der er kommet et sidebord på","forslag":["Gør sidebordet større"]}'
        elif "Du er erfaren konstruktør" in sp: ai.append(str(m[-1].get("content"))); out = json.dumps(GRILL, ensure_ascii=False)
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
    # 6 – ret direkte: skyder, træk i 3D, ord, AI uden at forlade 3D, slet og fortryd
    await sek("model"); await klar(); mod = lambda: page.evaluate("import('./core.js').then(({ state }) => { const p = state.lab.find((x) => x.id === state.settings.labAktiv); return { m: p.ver[p.cur].param.model, n: p.ver.length, cur: p.cur }; })")
    billede = await page.evaluate("document.querySelector('#lb3d canvas') === (window.__c = document.querySelector('#lb3d canvas'))")
    await press("[data-g='fane'][data-v='param']"); assert await page.locator("[data-g='fvaelg']").count() >= 10; await shot("13-dele")
    d = page.locator("[data-g='fvaelg']", has_text="Hylde").first; nr = int(await d.get_attribute("data-v")); await (d.tap() if touch else d.click()); await page.wait_for_selector("[data-fk='maal.0']"); a = await mod()
    x = page.locator("[data-fs='maal.0']"); await x.evaluate("(e) => { e.value = Number(e.max); e.dispatchEvent(new Event('input', { bubbles: true })); }"); await page.wait_for_function("document.querySelector('#lbInfo').textContent.includes('mm')", timeout=20000); assert (await mod())["n"] == a["n"], "en skyder, der trækkes, gemmer ikke"
    await x.evaluate("(e) => e.dispatchEvent(new Event('change', { bubbles: true }))"); b = await mod(); assert b["n"] == a["n"] + 1 and b["m"]["dele"][nr]["maal"][0] > a["m"]["dele"][nr]["maal"][0], b["m"]["dele"][nr]; assert await page.input_value("[data-fnavn]") == "Hylde"
    async def traek(slags):
        await press(f"[data-g='fgreb'][data-v='{slags}']"); await page.wait_for_function("Number(document.querySelector('#lb3d').dataset.pile) > 0"); await page.wait_for_timeout(500)
        g = await page.evaluate("import('./lab-ui.js').then((l) => l._lab.view.grebP().sort((p, q) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]))[0])"); bx = await page.locator("#lb3d canvas").bounding_box(); p0 = [bx["x"] + (g["a"][0] + g["b"][0]) / 2, bx["y"] + (g["a"][1] + g["b"][1]) / 2]; dv = [g["b"][0] - g["a"][0], g["b"][1] - g["a"][1]]
        await page.mouse.move(*p0); await page.mouse.down()
        for k in (0.3, 0.6, 1.0): await page.mouse.move(p0[0] + dv[0] * k, p0[1] + dv[1] * k); await page.wait_for_timeout(120)
        await shot(f"14-{slags}"); f = await mod(); await page.mouse.up(); e = await mod(); assert e["n"] == f["n"] + 1, (slags, f["n"], e["n"], errors); return g["j"], f["m"]["dele"][nr], e["m"]["dele"][nr]
    j, f, e = await traek("flyt"); assert e["at"][j] > f["at"][j] + 5, (j, f["at"], e["at"]); j, f, e = await traek("maal"); assert e["maal"][j] > f["maal"][j] + 5, (j, f["maal"], e["maal"])
    f = page.locator("[data-form='ret'] input"); await f.fill("gør hylden 400 mm lang"); await f.press("Enter"); await page.wait_for_selector(".lb-side > .lb-svar"); assert (await mod())["m"]["dele"][nr]["maal"][0] == 400 and not ret
    n = len((await mod())["m"]["dele"]); await f.fill("sæt et sidebord på til højre"); await f.press("Enter"); await page.wait_for_selector(".lb-svar:has-text('Jarvis retter')"); assert await page.locator("#lb3d canvas").count() == 1; await page.wait_for_selector(".lb-svar:has-text('sidebord')", timeout=20000); q = await mod(); assert len(q["m"]["dele"]) == n + 1 and "KONSTRUKTION" in ret[0]; await shot("15-ai")
    await press("[data-g='fane'][data-v='param']"); d = page.locator("[data-g='fvaelg']", has_text="Sidebord").first; await d.scroll_into_view_if_needed(); await (d.tap() if touch else d.click()); await page.wait_for_selector("[data-g='fslet']"); await press("[data-g='fslet']"); assert len((await mod())["m"]["dele"]) == n; await press("[data-g='fortryd']"); assert len((await mod())["m"]["dele"]) == n + 1
    await press("[data-g='fane'][data-v='viden']"); await shot("16-viden"); assert "sammenfatning" not in await page.inner_text(".lb-panel")
    # 7 – vend og drej: knap og ring i 3D
    await press("[data-g='fane'][data-v='param']"); d = page.locator("[data-g='fvaelg']", has_text="Hylde").first; await d.scroll_into_view_if_needed(); await (d.tap() if touch else d.click()); await page.wait_for_selector("[data-g='fvend']")
    f0 = await mod(); await press("[data-g='fvend'][data-v='2:90']"); f1 = await mod(); assert f1["n"] == f0["n"] + 1 or f1["cur"] != f0["cur"]; assert abs(f1["m"]["dele"][nr]["vend"][2]) == 90, f1["m"]["dele"][nr]
    await press("[data-g='fgreb'][data-v='drej']"); await page.wait_for_function("document.querySelector('#lb3d').dataset.pile === '3'"); await page.wait_for_timeout(500)
    g = await page.evaluate("import('./lab-ui.js').then((l) => { const f = (q) => Math.abs(q.P.slice(1).reduce((s, p, i) => s + q.P[i][0] * p[1] - p[0] * q.P[i][1], 0)); return l._lab.view.ringP().sort((a, b) => f(b) - f(a))[0]; })"); bx = await page.locator("#lb3d canvas").bounding_box(); pt = lambda i: (bx["x"] + g["P"][i][0], bx["y"] + g["P"][i][1])
    st = max(range(48), key=lambda i: min(abs(g["P"][i][0] - bx["width"] / 2) < bx["width"] / 2 - 20, 1) * (g["P"][i][1] - 60)); await page.mouse.move(*pt(st)); await page.mouse.down()
    for i in range(1, 7): await page.mouse.move(*pt((st + i) % 48)); await page.wait_for_timeout(60)
    await shot("17-drej"); assert "° om" in await page.inner_text("#lbInfo"); f0 = await mod(); await page.mouse.up(); f1 = await mod(); assert f1["n"] == f0["n"] + 1 and f1["m"]["dele"][nr]["vend"] != f0["m"]["dele"][nr]["vend"], (f0["m"]["dele"][nr]["vend"], f1["m"]["dele"][nr]["vend"])
    # 8 – chatten: åbn, skriv, fortryd ved svaret, flyt, gør større, fold sammen, fjern og hent igen
    tal = lambda sel: page.locator(sel).last.inner_text(); await press(".mk-boble"); await page.wait_for_selector(".mk-vindue"); await shot("18-chat"); assert "Hylde" in await tal(".mk-om")
    async def skriv(t): await page.fill(".mk [name=t]", t); await page.press(".mk [name=t]", "Enter")
    a = await mod(); await skriv("gør den 40 mm tyk"); await page.wait_for_function("document.querySelector('.mk-liste li:last-child')?.textContent.includes('rettet')", timeout=20000); q = await mod(); assert q["m"]["dele"][nr]["maal"][2] == 40; await press(".mk-liste li:last-child [data-mk='tilbage']"); assert (await mod())["m"]["dele"][nr]["maal"][2] == a["m"]["dele"][nr]["maal"][2]
    n = len((await mod())["m"]["dele"]); k0 = len(ret); await skriv("sæt et sidebord på til højre"); await page.wait_for_selector(".mk-prik"); await skriv("hvad vejer det hele?"); await page.wait_for_function("document.querySelector('.mk-liste li:last-child')?.textContent.includes('Hele tingen vejer')", timeout=30000); assert len((await mod())["m"]["dele"]) == n + 1 and len(ret) == k0 + 1; assert await page.locator(".mk-liste [data-mk='del']", has_text="Sidebord").count(); R = await page.locator(".mk-liste li").all_inner_texts(); R = [x.split("\n")[0] if x.split("\n")[0] != "Hylde" else x.split("\n")[1] for x in R][-4:]; assert "sidebord på til" in R[0] and "kommet" in R[1] and R[2].startswith("hvad vejer"), R; assert await page.evaluate("(() => { const l = document.querySelector('.mk-liste'); return l.scrollHeight - l.scrollTop - l.clientHeight < 4; })()"), "det nyeste svar skal kunne ses"; await shot("19-samtale")
    h = await page.locator(".mk-vindue").bounding_box(); x, y = h["x"] + 60, h["y"] + 24; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 5, y - 60, steps=4); await page.mouse.move(x + 5, y - 120, steps=4); await page.mouse.up(); h2 = await page.locator(".mk-vindue").bounding_box(); assert h2["y"] < h["y"] - 80, (h, h2)
    await press("[data-mk='fuld']"); h3 = await page.locator(".mk-vindue").bounding_box(); assert h3["height"] > viewport["height"] - 40; await press("[data-mk='fuld']"); await press("[data-mk='boble']"); await page.wait_for_selector(".mk-boble")
    b0 = await page.locator(".mk-boble").bounding_box(); await page.mouse.move(b0["x"] + 28, b0["y"] + 28); await page.mouse.down(); await page.mouse.move(b0["x"] - 60, b0["y"] + 70, steps=5); await page.mouse.up(); b1 = await page.locator(".mk-boble").bounding_box(); assert b1["x"] < b0["x"] - 50 and await page.locator(".mk-vindue").count() == 0, (b0, b1)
    await press(".mk-boble") if False else await page.wait_for_timeout(400); await press(".mk-boble"); await press("[data-mk='vaek']"); assert not await page.locator(".mk-boble").is_visible() if await page.locator(".mk-boble").count() else True; await sek("tegninger"); assert await page.locator(".mk-vindue:visible, .mk-boble:visible").count() == 0; await press("[data-g='chat']"); await page.wait_for_selector(".mk-vindue"); await skriv("vis den bagfra"); await klar(); assert await page.locator(".mk-vindue").count() == 1; await press("[data-mk='boble']")

    if 760 <= viewport["width"] < 1000: k = await page.evaluate("(scrollTo(0, 1e6), [document.querySelector('.lb-lay').getBoundingClientRect().bottom, document.querySelector('.lb-dock').getBoundingClientRect().top])"); assert k[0] <= k[1], ("bundmenuen dækker knapperne", k)
    assert not errors, errors
    await browser.close(); print(f"OK {name}")


async def main():
    kun = sys.argv[2] if len(sys.argv) > 2 else None
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        for name, vp, touch in [("computer", {"width": 1366, "height": 850}, False), ("ipad", {"width": 834, "height": 1194}, True), ("telefon", {"width": 390, "height": 844}, True)]:
            if not kun or kun == name: await run(p, name, vp, touch)

if __name__ == "__main__": asyncio.run(main())
