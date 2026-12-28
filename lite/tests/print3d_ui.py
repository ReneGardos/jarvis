"""Browsertest: 3D-værkstedet (siden 3D-print). Falsk AI. Telefon og computer:
  1. Den gamle model fra "Med ord" er flyttet med. "Start forfra" giver den tomme plade med forslag.
  2. "Lav en raket på 15 cm" uden AI; farve, spørgsmål og fortryd med ord.
  3. En ukendt ting bygges af AI'en, mens man ser på, og finpudses.
  4. Tryk på en del i modellen, ret "den", træk den, og slet den.
  5. Skabelon med mål, hul, lag for lag, støtte, printtjek med løsning, STL og 3MF.
  6. Et billede: AI får billedet; relief og lysbillede laves uden AI.
  8. En STL åbnes, bores i, deles med stifter og lægges i flere eksemplarer på pladen. Gitter. Tre bud at vælge imellem.
  7. Fejl fra AI'en siges ærligt og kan prøves igen. Gem i samlingen og åbn igen efter genindlæsning.
Kør:  python lite/tests/print3d_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, io, json, mimetypes, pathlib, struct, sys, zipfile
from playwright.async_api import async_playwright
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5234/"
UGLE = {"navn": "Ugle", "svar": "Her er uglen", "parts": [
    {"name": "krop", "type": "ball", "size": [44, 38, 60], "at": [0, 0, 30], "color": "#8a5a38"}, {"name": "mave", "type": "ball", "size": [30, 16, 40], "at": [0, -13, 26], "color": "#ecd3b0", "blend": 2},
    {"name": "øje", "type": "ball", "size": [14, 6, 14], "at": [8, -15, 46], "color": "#ffffff", "mirror": "x"}, {"name": "pupil", "type": "ball", "size": [6, 4, 7], "at": [8, -18, 46], "color": "#15181c", "mirror": "x"},
    {"name": "næb", "type": "cyl", "r": 3, "r2": 0.4, "h": 9, "at": [0, -20, 40], "rot": [90, 0, 0], "color": "#f5a623"}, {"name": "vinge", "type": "ball", "size": [8, 28, 38], "at": [21, 2, 30], "color": "#6b4a2f", "mirror": "x", "blend": 1},
    {"name": "fod", "type": "box", "size": [12, 18, 5], "at": [9, -10, 2.5], "r": 2, "color": "#f5a623", "mirror": "x"}, {"name": "øre", "type": "cyl", "r": 5, "r2": 0.5, "h": 14, "at": [13, 0, 60], "color": "#8a5a38", "mirror": "x"}]}


def klods(w, d, h):   # en binær STL af en kasse
    v = [(x * w, y * d, z * h) for z in (0, 1) for y in (0, 1) for x in (0, 1)]; f = [(0, 2, 3), (0, 3, 1), (4, 5, 7), (4, 7, 6), (0, 1, 5), (0, 5, 4), (2, 6, 7), (2, 7, 3), (0, 4, 6), (0, 6, 2), (1, 3, 7), (1, 7, 5)]
    return b"\0" * 80 + struct.pack("<I", len(f)) + b"".join(struct.pack("<12fH", 0, 0, 0, *v[a], *v[b], *v[c], 0) for a, b, c in f)


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


def sse(text):
    n = max(1, len(text) // 6)
    return "".join("data: " + json.dumps(p, ensure_ascii=False) + "\n\n" for p in [{"text": text[i:i + n]} for i in range(0, len(text), n)] + [{"done": {"finish": "stop"}}])


async def run(p, name, viewport, touch):
    browser = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"])
    ctx = await browser.new_context(viewport=viewport, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));delete Navigator.prototype.share;delete Navigator.prototype.canShare;")
    page = await ctx.new_page(); errors, ai, fejl = [], [], {"n": 0}; page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        m = json.loads(route.request.post_data or "{}").get("messages", []); s, u = str(m[0].get("content")), json.dumps(m[-1].get("content"), ensure_ascii=False); out = "{}"
        if fejl["n"] and ("3D-modellør" in s): fejl["n"] -= 1; ai.append("fejl"); return await route.fulfill(status=400, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body='{"error":"Modellen er optaget"}')
        if "dygtig 3D-modellør" in s:
            if "Se den efter" in u: ai.append("finpuds"); assert "din egen model" in u and "data:image/jpeg" in u, u[:200]; out = json.dumps({"add": [{"name": "pande", "type": "ball", "size": [16, 8, 8], "at": [0, -13, 55], "color": "#6b4a2f"}], "svar": "Flere detaljer"})
            elif "Arbejd KUN" in u: assert "data:image/jpeg" in u; ai.append("område"); out = json.dumps({"add": [{"name": "detalje", "type": "ball", "size": [5, 5, 5], "at": [0, -18, 30], "row": [2, 6, 0, 0], "color": "#ffd23f"}]})
            elif "Giv de store dele" in u: ai.append("flader"); out = json.dumps({"update": [{"i": 0, "overflade": "fjer", "dybde": 0.8, "moenster": 6}]})
            elif "hat på" in u: ai.append("ret"); out = json.dumps({"add": [{"name": "hat", "type": "cyl", "r": 12, "h": 14, "at": [0, 0, 63], "color": "#22252a"}], "svar": "Uglen har fået hat på"}, ensure_ascii=False)
            else: ai.append("billede" if "data:image/jpeg" in u else "ny"); assert "Printer:" in u, u[:300]; out = json.dumps(UGLE, ensure_ascii=False)
        elif "ekspert i 3D-print" in s: ai.append("svar"); out = "Nej, PLA bliver blød. Brug PETG."
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body=sse(out))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    await page.route("**/api/chat", chat)
    P = lambda js: page.evaluate("async (js) => { const s = (await import('./core.js')).state.settings.print3d; return new Function('s', 'return ' + js)(s); }", js)

    async def aabn():
        await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000); await page.wait_for_timeout(500)
        await page.evaluate("Promise.all([import('./app.js'), import('./core.js')]).then(([a, c]) => { window.__c = c; if (!localStorage.p3test) { localStorage.p3test = 1; c.state.settings.print3d = { mode: 'ord', wordName: 'Gammel knage', wordParts: [{ type: 'box', size: [18, 5, 60], at: [0, 0, 0] }] }; } a.go('print3d'); })"); await page.wait_for_selector(".p3-gl", timeout=30000)
    async def say(t, vent=True):
        n = await P("s.chat.filter((m) => m.r === 'j' && !m.live).length"); await page.fill("#p3Words", t); await page.press("#p3Words", "Enter")
        if vent: await page.wait_for_function("(n) => window.__c.state.settings.print3d.chat.filter((m) => m.r === 'j' && !m.live).length > n && !document.querySelector('.p3-m.vent')", arg=n, timeout=60000)
        return await P("s.chat.filter((m) => m.r === 'j').at(-1)?.t")
    fin = lambda: page.wait_for_selector("#p3View[data-fine]", timeout=90000)
    fane = lambda k: page.click(f".p3-faner [data-fane={k}]")
    async def shot(n):
        if SHOTS: await page.wait_for_timeout(1300); await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))
    async def inden_for(sel):   # intet må ligge bag menuen eller uden for skærmen. En kort besked nederst må gerne nå at forsvinde først (op til 8 sekunder)
        for _ in range(17):
            r = await page.evaluate("(q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [r.width > 0, r.left >= 0, r.right <= innerWidth + 1, r.bottom <= innerHeight, !!x && (x === e || e.contains(x)), x ? x.outerHTML.slice(0, 200) : 'intet']; }", sel)
            if all(r[:5]): return
            await page.wait_for_timeout(500)
        raise AssertionError((sel, r))

    # 1 – den gamle model og den tomme plade
    await aabn(); d = await P("s.doc"); assert d["navn"] == "Gammel knage" and d["spec"]["parts"][0]["at"] == [0, 0, 30], d; assert not await P("s.wordParts")
    await say("start forfra"); assert await page.is_visible("#p3Tom"); await inden_for(".p3-tomk button"); await inden_for(".p3-send"); await shot("1-tom")
    # 2 – uden AI
    t = await say("Lav en raket på 15 cm"); assert "15 cm" in t, t; await fin(); await say("gør finnerne blå"); t = await say("hvad koster den?"); assert "kr." in t; assert not ai, ai
    for q in ('[data-vis="lag"]', '[data-a="gem"]', '[data-a="hent"]', '[data-a="fortryd"]'): await inden_for(q)
    await say("fortryd"); assert await P("s.doc.spec.parts.find((p) => p.name === 'finne').color") == "#e23b36"; await page.click('[data-a="gendan"]'); assert await P("s.doc.spec.parts.find((p) => p.name === 'finne').color") == "#2f7fd0"
    assert "PETG" in await say("kan den tåle opvaskemaskinen?") and ai == ["svar"], ai
    # 2b – naturtro figurer uden AI, mønster med ord, som printet, og fra samlingen
    n = len(ai); t = await say("lav en tiger på 12 cm"); assert "Tiger er klar" in t and len(ai) == n, t; assert await P("s.doc.spec.figur"); await fin(); await shot("2b-tiger")
    await say("lav en hest"); await say("giv den hvide striber"); assert await P("s.doc.spec.parts.find((p) => p.name === 'krop').tegning") == "striber" and len(ai) == n; await fin()
    await fane("samling"); await page.click('[data-figur="ørn"]'); await page.wait_for_function("window.__c.state.settings.print3d.doc.navn === 'Ørn'", timeout=20000); await fin(); await shot("2c-oern"); await fane("chat")
    # 3 – AI'en bygger
    t = await say("lav en trold"); assert ai[-2:] == ["ny", "finpuds"], ai; assert await P("s.doc.navn") == "Ugle" and await P("s.doc.spec.parts.length") == 9; assert "hat" in await say("sæt en hat på den"); await fin(); await shot("2-ugle")
    n = await P("s.doc.spec.parts.length"); await say("gør den mere detaljeret"); assert ai[-4:] == ["område"] * 3 + ["flader"], ai; assert await P("s.doc.spec.parts.length") == n + 3 and await P("s.doc.spec.parts[0].overflade") == "fjer"; await fin(); await shot("2b-detaljer")
    # form med fingeren: byg på og grav, og fortryd igen
    await page.click('[data-pen="aabn"]'); q = await page.evaluate("(() => { const r = document.querySelector('.p3-gl').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()"); await inden_for("#p3PenR")
    for k in ("paa", "grav"):
        await page.click(f'[data-pen="{k}"]'); await page.mouse.move(q[0], q[1]); await page.mouse.down(); await page.mouse.move(q[0] + 8, q[1] + 6, steps=4); await page.mouse.up(); await page.wait_for_timeout(300); await fin()
    assert await P("s.doc.spec.parts.slice(-2).map((p) => p.type + (p.cut ? '-' : '+')).join()") == "tube+,tube-"; await page.click('[data-pen="luk"]'); await page.click('[data-a="fortryd"]'); await page.click('[data-a="fortryd"]'); assert await P("s.doc.spec.parts.length") == n + 3
    # 4 – tryk på en del, ret den, træk den, slet den
    r = await page.evaluate("(() => { const r = document.querySelector('.p3-gl').getBoundingClientRect(); return [r.x + r.width / 2 + r.height * 0.06, r.y + r.height * 0.535, r.height]; })()")
    await page.mouse.click(r[0], r[1]); await page.wait_for_selector("#p3Valgt:not([hidden])", timeout=8000); navn = await page.inner_text("#p3Valgt b"); await shot("3-valgt"); await inden_for('#p3Valgt [data-gør="slet"]')
    i = await page.evaluate("async () => { const s = (await import('./core.js')).state.settings.print3d; return s.doc.spec.parts.findIndex((p) => p.name === document.querySelector('#p3Valgt b').textContent.toLowerCase()); }"); assert i >= 0, navn
    await say("gør den lilla"); assert await P(f"s.doc.spec.parts[{i}].color") == "#8a4fc0"; at = await P(f"s.doc.spec.parts[{i}].at"); await fin(); await page.wait_for_timeout(500)
    await page.mouse.move(r[0], r[1]); await page.mouse.down(); await page.mouse.move(r[0], r[1] - 20, steps=4); await page.mouse.move(r[0], r[1] - 45, steps=4); await page.mouse.up(); await page.wait_for_timeout(400); ny = await P(f"s.doc.spec.parts[{i}].at"); assert ny[2] > at[2] + 3 and ny[0:2] != None, (at, ny)
    await fane("dele"); await page.select_option("[data-fl]", "pels"); assert await P(f"s.doc.spec.parts[{i}].overflade") == "pels"; await fane("chat"); await fin()
    n = await P("s.doc.spec.parts.length"); await page.click('#p3Valgt [data-gør="slet"]'); assert await P("s.doc.spec.parts.length") == n - 1 and not await page.is_visible("#p3Valgt"); await page.click('[data-a="fortryd"]'); assert await P("s.doc.spec.parts.length") == n
    # 5 – skabelon, hul, lag, støtte, tjek og filer
    await fane("samling"); await page.click("[data-skab=beslag]"); await page.wait_for_selector('[data-sk="l"]'); await page.fill('[data-sk="l"]', "60"); await page.press('[data-sk="l"]', "Tab"); await page.wait_for_function("window.__c.state.settings.print3d.doc.spec.skab?.v.l === 60", timeout=15000); await fin(); await shot("4-beslag")
    await fane("chat"); assert "hul" in (await say("lav et hul på 6 mm oppefra")).lower(); assert not await P("s.doc.spec.skab"); await fane("print"); await page.wait_for_selector(".p3-tal"); await page.click('[data-vis="lag"]'); await page.wait_for_selector("#p3Lag:not([hidden])"); assert "af" in await page.inner_text("#p3LagT"); await inden_for("#p3LagR"); await page.click('[data-a="spil"]'); await page.wait_for_timeout(700); await shot("5-lag"); await page.click('[data-vis="støtte"]'); await page.click('[data-vis="farver"]')
    await page.select_option('[data-op="printer"]', "egen"); await page.fill('[data-op="bed.2"]', "50"); await page.press('[data-op="bed.2"]', "Tab"); await page.wait_for_selector('[data-loes="passer"]'); await page.click('[data-loes="passer"]'); await page.wait_for_selector('[data-loes="passer"]', state="detached", timeout=15000); await fin()
    async with page.expect_download(timeout=60000) as dl: await page.click('[data-fil="stl"]')
    b = pathlib.Path(await (await dl.value).path()).read_bytes(); n = struct.unpack("<I", b[80:84])[0]; assert n > 1000 and len(b) == 84 + 50 * n
    async with page.expect_download(timeout=60000) as dl: await page.click('[data-fil="3mf"]')
    z = zipfile.ZipFile(io.BytesIO(pathlib.Path(await (await dl.value).path()).read_bytes())); assert "3D/3dmodel.model" in z.namelist() and b'unit="millimeter"' in z.read("3D/3dmodel.model")
    # 6 – billeder
    im = Image.new("RGB", (240, 200), "white"); ImageDraw.Draw(im).ellipse((40, 30, 200, 170), fill="#223344"); buf = io.BytesIO(); im.save(buf, "PNG"); fil = {"name": "ting.png", "mimeType": "image/png", "buffer": buf.getvalue()}
    await fane("chat"); await page.set_input_files("#p3File", fil); await page.wait_for_selector("[data-fmode]"); await shot("6-billede"); await page.click('[data-fmode^="Lav et relief"]'); await page.wait_for_function("window.__c.state.settings.print3d.doc.type === 'foto'"); await page.wait_for_timeout(1500); assert "Relief er klar" in await P("s.chat.at(-1).t"); await shot("7-relief"); assert "bred" in await say("gør den større"); assert await P("s.doc.foto.width") == 125
    await page.set_input_files("#p3File", fil); await page.click('[data-fmode^="Lav en silhuet"]'); await page.wait_for_function("window.__c.state.settings.print3d.doc.foto?.mode === 'silhuet'"); await page.wait_for_timeout(800)
    await page.set_input_files("#p3File", fil); await page.click('[data-fmode^="Byg tingen"]'); await page.wait_for_function("window.__c.state.settings.print3d.doc.navn === 'Ugle' && !document.querySelector('.p3-m.vent')", timeout=60000); assert "billede" in ai, ai
    # 7 – ærlige fejl, samling og genindlæsning
    fejl["n"] = 1; await say("lav en gnom"); assert await page.is_visible('.p3-m.fejl [data-a="igen"]'); assert await P("s.doc.navn") == "Ugle"; await page.click('[data-a="igen"]'); await page.wait_for_function("!document.querySelector('.p3-m.vent') && window.__c.state.settings.print3d.chat.at(-1).t.includes('finpudset')", timeout=60000)
    await fin(); await page.click('[data-a="gem"]'); assert (await P("s.lib[0].billede")).startswith("data:image/jpeg"); await say("start forfra"); await page.wait_for_timeout(600); await aabn(); await fane("samling"); await shot("8-samling"); await page.click("[data-aabn]"); await fin(); assert await P("s.doc.navn") == "Ugle"
    # 8 – hent en STL, bor i den, del den, læg flere på pladen, gitter og tre bud
    await fane("chat"); await page.set_input_files("#p3Fil", {"name": "min_klods.stl", "mimeType": "model/stl", "buffer": klods(90, 40, 30)}); await page.wait_for_function("window.__c.state.settings.print3d.chat.at(-1).t.includes('er åbnet')", timeout=60000); assert await P("s.doc.navn") == "min klods" and "9 × 4 × 3 cm" in await P("s.chat.at(-1).t")
    assert "Hul" in await say("lav et hul på 12 mm forfra"); await fin(); await shot("9-fil")
    await say("del den i to"); await page.wait_for_function("document.querySelector('#p3Msg')?.textContent.includes('4 emner')", timeout=60000); await shot("10-delt"); await say("print 2 stk"); await page.wait_for_function("document.querySelector('#p3Msg')?.textContent.includes('8 emner')", timeout=60000); await fane("print"); await inden_for('[data-vis="plade"]')
    async with page.expect_download(timeout=60000) as dl: await page.click('[data-fil="3mf"]')
    x = zipfile.ZipFile(io.BytesIO(pathlib.Path(await (await dl.value).path()).read_bytes())).read("3D/3dmodel.model").decode(); assert x.count("<triangle ") > 5000
    await page.click('[data-vis="farver"]'); await fane("samling"); await page.click("[data-skab=rist]"); await fin(); await shot("11-rist"); await fane("chat")
    n = ai.count("ny"); await say("vis tre bud på en trold"); assert ai.count("ny") == n + 3 and await page.locator(".p3-bud button").count() == 3; await shot("12-bud"); await page.click('[data-bud="1"]'); await page.wait_for_function("window.__c.state.settings.print3d.doc.navn === 'Ugle'"); await fin()
    await page.evaluate("window.__c.flushSaves()"); await page.wait_for_timeout(400)
    over = await page.evaluate("document.documentElement.scrollWidth - innerWidth"); assert over <= 0, over
    await page.evaluate("import('./app.js').then((a) => a.go('home'))"); await page.wait_for_timeout(500); assert not errors, errors
    print(name, "ok", ai); await browser.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}, True); await run(p, "computer", {"width": 1366, "height": 860}, False)

asyncio.run(main())
