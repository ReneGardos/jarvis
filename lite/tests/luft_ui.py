"""Tegning → Fra adresse (telefon, iPad stående/liggende, computer) med tegnede kortdata og et tegnet luftfoto med kendt facit.

- Adresse → luftfoto; Jarvis finder selv huset (ingen omrids på kortet: måles på fotoet).
- "Jeg vælger": en løs kasse rettes ind efter taget; et tryk finder en bygning; type, træk i hjørne, fortryd.
- "Tegn huset": rigtige mål, luftfoto under planen, arket er grunden, og den gamle tegning ligger stadig under projekter.
- Lag: "Tegn på grunden" og "Luftfoto" slås til og fra, og valget huskes. Tom tegning på grunden. Uden skel tegnes grunden i hånden.

Kør:  python lite/tests/luft_ui.py [mappe-til-skærmbilleder]
"""
import math, re, base64, asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
SIZES = {"telefon": (390, 844, True), "lille-telefon": (360, 640, True), "ipad": (820, 1180, True), "ipad-ligger": (1180, 820, True), "computer": (1440, 900, False)}
X, Y = 500000, 6200000                                   # fotoets midte (UTM32)
SKEL = [[X - 33, Y - 33], [X + 33, Y - 33], [X + 33, Y + 33], [X - 33, Y + 33]]


def dossier(skel=True):
    return {"adresse": {"adresse": "Testvej 1, 7430 Ikast", "x": X + 1, "y": Y - 2}, "bygninger": [{"bolig_m2": 144, "bebygget_m2": 144, "etager": 1, "opfoert": 1975, "anvendelse": "Enfamiliehus", "anvendelse_kode": "120"}],
            "matrikel": {"grundareal": 4356, "omrids": SKEL} if skel else None, "fodaftryk": None, "salg": {}, "byggeret": None, "noegle": skel}


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); errors, foto, skel, noegle = [], {}, {"on": True}, {"grund": "", "gemt": None}
    page.on("framenavigated", lambda f: print(name, "siden blev genindlæst:", f.url[:120], flush=True) if f == page.main_frame else None); page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    page.on("console", lambda m: errors.append(m.text[:200]) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text and "Failed to load" not in m.text else None)

    async def net(route):
        u = urlparse(route.request.url); cors = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json"}
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers=cors)
        if u.path.endswith("/api/property/dossier"):
            return await route.fulfill(status=200, headers=cors, body=json.dumps(dossier(skel["on"])))
        if u.path.endswith("/api/property/luftfoto"):
            return await route.fulfill(status=200, headers=cors, body=json.dumps({"bbox": [X - 40, Y - 40, X + 40, Y + 40], "size": 768, "m_pr_px": round(80 / 768, 4), "data": foto["d"], "kilde": "Luftfoto: tegnet til test", "skarp": not noegle["grund"], "grund": noegle["grund"]}))
        if u.path.endswith("/api/secrets") and route.request.method == "PUT":
            noegle["gemt"] = json.loads(route.request.post_data); noegle["grund"] = "" if noegle["gemt"]["value"] == "rigtig-noegle-1234" else "afvist"
            return await route.fulfill(status=200, headers=cors, body="{}")
        await route.abort()
    await page.route("**/*", net); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    # Det tegnede luftfoto og facit (husets hjørner i billedpixels)
    foto.update(await page.evaluate("""async () => { const L = await import('./tests/luftbillede.js'), b = L.luftbillede({ ...L.EKSEMPEL, S: 768 }), c = document.createElement('canvas'); c.width = c.height = 768; const g = c.getContext('2d'), i = g.createImageData(768, 768); i.data.set(b.data); g.putImageData(i, 0, 0); return { d: c.toDataURL('image/jpeg', 0.9), f: [0, 1, 2].map(b.facit) }; }"""))
    await page.evaluate("import('./app.js').then(async m => { const s = (await import('./core.js')).state; delete s.settings.cadVis; m.go('chat'); await new Promise(r => setTimeout(r, 300)); m.go('tegning'); })")
    await page.wait_for_selector(".pe-toolbar", timeout=60000); await page.wait_for_timeout(700)
    press = lambda sel: page.locator(sel).first.tap() if touch else page.locator(sel).first.click()
    shot = lambda n: page.screenshot(path=SHOTS / f"luft-{name}-{n}.png") if SHOTS else asyncio.sleep(0)
    model = lambda js: page.evaluate("async () => { const m = (await import('./core.js')).state.settings.cadModel, s = (await import('./core.js')).state.settings; return " + js + "; }")
    foer = await model("m.walls?.length || 0")

    async def aabn(adr="Testvej 1, 7430 Ikast"):
        await press("#wsAdr") if await page.locator("#wsAdr").is_visible() else (await press(".cad-more > summary"), await press("#cadAddr"))
        await page.fill("#lfAdr", adr); await press(".lf-go")
        await page.wait_for_selector("#lfPanel:not([hidden])", timeout=30000)
        await page.wait_for_function("document.querySelector('#lfVent').hidden", timeout=60000); await page.wait_for_timeout(250)
    # Billedpixel → skærm
    paa = lambda p: page.evaluate("([x, y]) => { const r = document.querySelector('#lfImg').getBoundingClientRect(); return [r.left + x / 768 * r.width, r.top + y / 768 * r.height]; }", p)
    # Overlap mellem den valgte bygning og facit
    traef = lambda i: page.evaluate("""async (f) => { const S = await import('./luft-snap.js'); const e = document.querySelector('.lf-byg.on:not(.lf-ude)'); if (!e) return 0; return S.overlap(e.getAttribute('points').split(' ').map(q => q.split(',').map(Number)), f); }""", foto["f"][i])

    async def drag(a, b, knap="left"):
        await page.mouse.move(*a); await page.mouse.down(button=knap)
        for k in range(1, 9): await page.mouse.move(a[0] + (b[0] - a[0]) * k / 8, a[1] + (b[1] - a[1]) * k / 8)
        await page.mouse.up(button=knap); await page.wait_for_timeout(150)
        await page.wait_for_function("document.querySelector('#lfVent').hidden", timeout=20000); await page.wait_for_timeout(120)

    # 1) Find selv
    await aabn(); t = await traef(0)
    assert t > 0.85, f"{name}: Jarvis fandt ikke huset selv (overlap {t:.2f}) – {await page.inner_text('#lfHint')}"
    smaa = await page.evaluate("[...document.querySelectorAll('.lf button, .lf select, .lf input')].filter(e => e.offsetWidth && e.getBoundingClientRect().height < 40).map(e => e.textContent.slice(0, 20) + e.getBoundingClientRect().height)")
    assert not smaa, f"{name}: for små trykflader {smaa}"
    ude = await page.evaluate("[...document.querySelectorAll('.lf-top, .lf-stage, .lf-panel, .lf-seg, .lf-acts, .lf-zoom')].filter(e => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; }).map(e => e.className)")
    assert not ude, f"{name}: uden for skærmen {ude}"
    assert await page.evaluate("document.querySelector('.lf-stage').getBoundingClientRect().height") > h * 0.34, f"{name}: fotoet er for lille"
    await shot("1-find-selv")

    # 2) Vælg selv: fjern huset, træk en løs kasse om det → rettes ind
    await press(".lf-seg [data-m='vaelg']")
    for _ in range(await page.locator(".lf-chip[data-i]").count()):
        if not await page.locator("[data-r='fjern']").count(): await press(".lf-chip[data-i]")
        await press("[data-r='fjern']")
    assert await page.locator(".lf-byg:not(.lf-ude)").count() == 0
    await press(".lf-zoom [data-z='alt']"); f0 = foto["f"][0]; xs, ys = [p[0] for p in f0], [p[1] for p in f0]
    await drag(await paa([min(xs) - 14, min(ys) - 11]), await paa([max(xs) + 12, max(ys) + 15]))
    t = await traef(0); assert t > 0.9, f"{name}: markeringen blev ikke rettet ind ({t:.2f}): {await page.inner_text('#lfHint')}"
    assert "144" in await page.inner_text(".lf-chip.on[data-i]") or abs(float((await page.inner_text(".lf-chip.on[data-i]")).split("·")[1].split()[0].replace(",", ".")) - 144) < 8, await page.inner_text(".lf-chip.on[data-i]")
    await shot("2-markeret")
    # … et tryk på garagens tag vælger den også, og typen kan ændres
    c = await paa([sum(p[k] for p in foto["f"][1]) / 4 for k in (0, 1)])
    await (page.touchscreen.tap(*c) if touch else page.mouse.click(*c)); await page.wait_for_timeout(200); await page.wait_for_function("document.querySelector('#lfVent').hidden")
    for _ in range(40):   # en langsom maskine er ikke begyndt at regne efter 200 ms: vent, til garagen er med
        if await page.locator(".lf-byg:not(.lf-ude)").count() == 2 and await traef(1) > 0.88: break
        await page.wait_for_timeout(250)
    t = await traef(1); assert t > 0.88 and await page.locator(".lf-byg:not(.lf-ude)").count() == 2, f"{name}: tryk på garagen ({t:.2f})"
    await page.select_option("[data-type]", "Carport"); assert "Carport" in await page.inner_text(".lf-chip.on[data-i]")
    # … træk et hjørne skævt, fortryd bringer det tilbage
    pt = await page.evaluate("(() => { const r = document.querySelectorAll('.lf-pt')[2].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()"); foer_pts = await page.get_attribute(".lf-byg.on", "points")
    await drag(pt, [pt[0] + 34, pt[1] + 30]); assert await page.get_attribute(".lf-byg.on", "points") != foer_pts, f"{name}: hjørnet flyttede sig ikke"
    await press("[data-a='fortryd']"); assert await page.locator(".lf-byg:not(.lf-ude)").count() == 2
    await shot("3-to-bygninger")

    # 3) Tegn huset → ny tegning i rigtige mål; den gamle ligger under projekter
    await press("[data-go='hus']")
    try: await page.wait_for_selector("#luftOv", state="detached", timeout=40000)
    except Exception: raise AssertionError(f"{name}: huset blev ikke tegnet: {await page.inner_text('#lfHint')} {errors}")
    await page.wait_for_timeout(600)
    r = await model("({ e: m.walls.filter(w => w.type !== 'int').map(w => [w.x1, w.y1, w.x2, w.y2, w.thickness]), u: m.site.udhuse.map(u => u.type), g: m.site.grundPts?.length, foto: m.site.foto, tung: JSON.stringify(m).length, vis: s.cadVis, n: s.cadProjects.length, a: m.site.adresse })")
    ex = [v for q in r["e"] for v in (q[0], q[2])]; ey = [v for q in r["e"] for v in (q[1], q[3])]; tk = r["e"][0][4]; bw, bd = sorted([max(ex) - min(ex) + tk, max(ey) - min(ey) + tk], reverse=True)
    assert abs(bw - 16000) < 700 and abs(bd - 9000) < 700, f"{name}: huset blev {bw} × {bd} mm (facit 16000 × 9000)"
    assert r["u"] == ["Carport"] and r["g"] == 4 and r["foto"]["r"] and r["vis"] == {"ark": True, "foto": True}, f"{name}: {r['u']} {r['g']} {r['foto']} {r['vis']}"
    assert r["tung"] < 200000, f"{name}: fotoet må ikke gemmes i tegningen ({r['tung']} tegn)"
    if foer: assert r["n"] >= 2, f"{name}: den gamle tegning er væk ({r['n']} projekter)"
    await shot("4-ark-aaben")
    if await page.locator("#cadSheetOv [data-x]").count(): await press("#cadSheetOv [data-x]")
    await page.wait_for_selector(".pe-svg .pe-photo", state="attached", timeout=10000); assert await page.locator(".pe-svg .pe-udenfor").count() == 1; await page.wait_for_timeout(500); await shot("5-plan")
    # Arket er grunden: man kan ikke rulle væk
    vb = lambda: page.evaluate("document.querySelector('.pe-svg').getAttribute('viewBox').split(' ').map(Number)")
    r0 = await page.evaluate("(() => { const r = document.querySelector('.pe-svg').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    await page.mouse.move(*r0)
    for _ in range(25): await page.mouse.wheel(0, 400)
    await page.wait_for_timeout(200); v = await vb(); assert v[2] < 260000 and min(v[2], v[3]) < 87000 * 1.4, f"{name}: man kan zoome uendeligt ud ({v})"

    # 4) Slå fra og til igen under Lag – og valget huskes
    async def lag(k):
        if not await page.locator(".pe-show[open]").count(): await press(".pe-show > summary")
        await press(f".pe-showmenu [data-tg='{k}']"); await page.wait_for_timeout(150)
    await lag("ark"); assert await page.locator(".pe-udenfor").count() == 0; await lag("photo"); assert await page.locator(".pe-photo").count() == 0
    assert await model("s.cadVis") == {"ark": False, "foto": False}
    await lag("ark"); await lag("photo"); assert await page.locator(".pe-udenfor").count() == 1 and await page.locator(".pe-photo").count() == 1; await press(".pe-show > summary")

    # 5) Uden skel: tegn grunden i hånden, og få en tom tegning på den
    skel["on"] = False; await aabn(); await press(".lf-seg [data-m='grund']"); await page.wait_for_timeout(200)
    assert "skøn" in (await page.inner_text("#lfHint")).lower() and await page.locator("polygon.lf-grund").count() == 1, f"{name}: Jarvis foreslog ikke en grund"; await press("[data-g='ny']"); await page.wait_for_timeout(150)
    assert "tegn" in (await page.inner_text("#lfHint")).lower() or "tryk" in (await page.inner_text("#lfHint")).lower()
    for q in ([190, 190], [520, 190], [520, 590], [190, 590]):
        p = await paa(q); await (page.touchscreen.tap(*p) if touch else page.mouse.click(*p)); await page.wait_for_timeout(90)
    await press("[data-g='luk']"); assert "m²" in await page.inner_text("#lfHint"); await page.wait_for_timeout(350); await shot("6-grund")
    await press("[data-go='grund']"); await page.wait_for_selector("#luftOv", state="detached", timeout=20000); await page.wait_for_timeout(400)
    r = await model("({ v: m.walls.length, g: m.site.grundPts, u: m.site.udhuse.map(u => u.type), n: s.cadProjects.length, id: s.cadProjects.some(p => p.id === s.cadProjectId) })")
    sider = sorted(((max(p[k] for p in r["g"]) - min(p[k] for p in r["g"])) / 1000) for k in (0, 1))
    assert r["v"] == 0 and len(r["g"]) == 4 and r["id"], f"{name}: tom tegning på grunden {r}"
    await shot("7-tom-paa-grund")
    # … og der kan tegnes en væg på den
    await page.evaluate("import('./core.js').then(m => 1)"); assert await page.locator("#cadStart").is_hidden() and await page.locator(".pe-udenfor").count() == 1
    # 6) En carport på en adresse uden skel: den stilles ved huset, og siden kan vælges
    await page.evaluate("async () => { const O = await import('./objekt.js'), U = (await import('./cad-ui.js')), t = 'tegn en carport på 3,5 x 6 m', b = document.querySelector('#cadPrompt'); b.value = t; document.querySelector('#cadAsk').requestSubmit(); }"); await page.wait_for_timeout(1500)
    if await page.locator("#cadSheetOv [data-x]").count(): await press("#cadSheetOv [data-x]")
    assert await model("m.meta?.objekt?.type") == "carport", await model("m.meta")
    await aabn(); assert "carport" in (await page.inner_text("[data-go='om']")).lower(); await press("[data-go='om']"); await page.wait_for_selector("#luftOv", state="detached", timeout=20000); await page.wait_for_selector("[data-side='vest']")
    for side in ("vest", "oest"):
        await press(f"[data-side='{side}']"); await page.wait_for_selector(f"[data-side='{side}'][aria-pressed='true']", timeout=30000); await page.wait_for_timeout(200)
        q = await model("({ h: m.site.udhuse.find(u => u.hus).pts.map(p => p[0]), w: m.walls.map(w => w.x1), foto: !!m.site.foto, a: m.site.adresse })")
        assert (min(q["h"]) > max(q["w"]) if side == "vest" else max(q["h"]) < min(q["w"])) and q["foto"] and q["a"], f"{name}: carport {side}: {q}"
    await press("#cadSheetOv [data-x]"); await page.wait_for_timeout(500); await shot("8-carport")
    async def aabn_igen():
        await press(".lf-go"); await page.wait_for_function("document.querySelector('#lfVent').hidden && !document.querySelector('.lf-go').disabled && !document.querySelector('#lfSkarp').hidden", timeout=60000)
    # 7) Kun reservefotoet: vinduet siger hvorfor, og nøglen sættes ind på stedet
    noegle["grund"] = "mangler"; await aabn(); assert await page.locator("#lfSkarp").is_visible() and "satellit" in await page.inner_text("#lfSkarp"); await shot("9-uskarpt")
    # 8) Uden nøgle: et skærmbillede (her: midten af samme foto, klippet ud) lægges på plads og giver huset de rigtige mål
    await press("[data-sk='eget']"); await page.wait_for_timeout(200); await shot("12-eget")
    b = await page.locator("#lfEget").bounding_box(); assert b["y"] + b["height"] <= h, f"{name}: Vælg skærmbillede er uden for skærmen {b}"
    klip = await page.evaluate("async (d) => { const i = new Image(); i.src = d; await i.decode(); const c = document.createElement('canvas'); c.width = 900; c.height = 900; c.getContext('2d').drawImage(i, 154, 154, 460, 460, 0, 0, 900, 900); return c.toDataURL('image/png').split(',')[1]; }", foto["d"])
    await page.set_input_files("#lfEgetFil", {"name": "skaerm.png", "mimeType": "image/png", "buffer": base64.b64decode(klip)}); await page.wait_for_selector(".lf-eget")
    firk = lambda q: page.evaluate("(q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }", q)
    f0, e0 = await firk("#lfImg"), await firk(".lf-eget"); maal = [f0[0] + 154 / 768 * f0[2], f0[1] + 154 / 768 * f0[3], 460 / 768 * f0[2]]
    # størrelsen med hjulet eller to fingre, derefter flyt med én finger
    st = await firk("#lfStage"); mx, my = st[0] + st[2] / 2, st[1] + st[3] / 2; fak = maal[2] / e0[2]
    if touch:
        cdp = await ctx.new_cdp_session(page); T = lambda ty, l: cdp.send("Input.dispatchTouchEvent", {"type": ty, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(l)]})
        a0 = 60; await T("touchStart", [[mx - a0, my], [mx + a0, my]])
        for i in range(1, 9): a1 = a0 * (1 + (fak - 1) * i / 8); await T("touchMove", [[mx - a1, my], [mx + a1, my]])
        await T("touchEnd", [])
    else:
        await page.mouse.move(mx, my); await page.mouse.wheel(0, -math.log(fak) / 0.0008)
    await page.wait_for_timeout(200); e1 = await firk(".lf-eget"); assert abs(e1[2] / maal[2] - 1) < 0.02, f"{name}: størrelsen {e1} mod {maal}"
    dx, dy = maal[0] - e1[0], maal[1] - e1[1]
    if touch:
        await T("touchStart", [[mx, my]])
        for i in range(1, 7): await T("touchMove", [[mx + dx * i / 6, my + dy * i / 6]])
        await T("touchEnd", [])
    else:
        await page.mouse.move(mx, my); await page.mouse.down(); await page.mouse.move(mx + dx, my + dy, steps=6); await page.mouse.up()
    await page.wait_for_timeout(200); e2 = await firk(".lf-eget"); assert abs(e2[0] - maal[0]) < 2 and abs(e2[1] - maal[1]) < 2, f"{name}: pladsen {e2} mod {maal}"
    await shot("13-laeg"); await press("#lfPasser"); await page.wait_for_function("document.querySelector('#lfSkarp').hidden && document.querySelector('#lfVent').hidden && document.querySelector('.lf-maal')", timeout=60000)
    t = await page.inner_text(".lf-maal"); tal = sorted(float(q.replace(",", ".")) for q in re.findall(r"[\d,]+", t)[:2]); assert abs(tal[1] - 16) < 0.8 and abs(tal[0] - 9) < 0.8, f"{name}: huset målt på eget billede: {t}"
    await shot("14-eget-faerdig"); await aabn_igen()
    await press("[data-sk='aabn']"); await page.wait_for_timeout(200); await shot("10-noegle")
    b = await page.locator("#lfNoegle button").bounding_box(); assert b["y"] + b["height"] <= h and b["x"] + b["width"] <= w, f"{name}: Gem og hent er uden for skærmen {b}"
    klar = lambda: page.wait_for_function("document.querySelector('#lfVent').hidden && !document.querySelector('.lf-go').disabled", timeout=60000)
    await page.fill("#lfNoegleInd", "forkert-noegle-99"); await press("#lfNoegle button"); await page.wait_for_function("document.querySelector('#lfSkarp').textContent.includes('afvist')", timeout=60000); await klar(); await shot("11-afvist")
    await press("[data-sk='aabn']"); await page.fill("#lfNoegleInd", " rigtig-noegle-1234 "); await press("#lfNoegle button"); await page.wait_for_function("document.querySelector('#lfSkarp').hidden", timeout=60000); await klar()
    assert noegle["gemt"] == {"name": "datafordeler_api_key", "value": "rigtig-noegle-1234"}, f"{name}: {noegle}"
    assert not errors, f"{name}: {errors}"
    print("OK", name, f"hus {bw/1000:.1f} × {bd/1000:.1f} m, grund {sider}"); await ctx.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        kun = sys.argv[2].split(",") if len(sys.argv) > 2 else SIZES
        for n in kun: await run(browser, n, *SIZES[n])
        await browser.close()

if __name__ == "__main__": asyncio.run(main())
