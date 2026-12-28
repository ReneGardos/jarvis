"""Upload af en plantegning i Tegning (telefon og computer): væggene tegnes op med det samme, navne og mål kommer på bagefter,
og resultatet er målt på billedet – vægtykkelser, døres bredde og slag, vinduer og målestok fra de trykte arealer.

Kør:  python lite/tests/planbillede_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, base64, json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); ARG = sys.argv[1:]; sys.argv = sys.argv[:1]
from playwright.async_api import async_playwright
from tegning_ui import BASE, serve
SHOTS = pathlib.Path(ARG[0]) if ARG else None
SIZES = {"telefon": (390, 844, True), "computer": (1440, 900, False)}
# Samme hus som i planpixels.test.js, tegnet i dobbelt størrelse på et lærred: tykke ydervægge, tynde indervægge, døre med blad og bue, vinduer som streger. 1 px = 10 mm.
TEGN = """() => { const c = document.createElement('canvas'); c.width = 1400; c.height = 1000; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1400, 1000);
  const box = (x0, y0, x1, y1, f = '#141414') => { g.fillStyle = f; g.fillRect(x0 * 2, y0 * 2, (x1 - x0 + 1) * 2, (y1 - y0 + 1) * 2); };
  const doer = (hx, hy, ax, ay, dx, dy, r) => { g.strokeStyle = '#555'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(hx * 2, hy * 2); g.lineTo((hx + dx * r) * 2, (hy + dy * r) * 2); g.stroke(); g.beginPath();
    for (let d = 0; d <= 90; d += 2) { const a = d * Math.PI / 180, x = (hx + ax * r * Math.cos(a) + dx * r * Math.sin(a)) * 2, y = (hy + ay * r * Math.cos(a) + dy * r * Math.sin(a)) * 2; d ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); };
  box(50, 50, 649, 65); box(50, 434, 649, 449); box(50, 50, 65, 449); box(634, 50, 649, 449); box(66, 200, 633, 205); box(66, 270, 633, 275); box(250, 66, 255, 199); box(440, 66, 445, 199); box(350, 276, 355, 433);
  box(120, 200, 164, 205, '#fff'); doer(120, 200, 1, 0, 0, -1, 44); box(300, 200, 344, 205, '#fff'); doer(345, 200, -1, 0, 0, -1, 44); box(500, 200, 544, 205, '#fff'); doer(500, 200, 1, 0, 0, -1, 44);
  box(150, 270, 194, 275, '#fff'); doer(195, 276, -1, 0, 0, 1, 44); box(450, 270, 509, 275, '#fff'); box(50, 216, 65, 260, '#fff'); doer(66, 216, 0, 1, 1, 0, 44);
  for (const [x0, x1, y0] of [[310, 389, 50], [120, 199, 50], [150, 249, 434], [420, 579, 434]]) { box(x0, y0, x1, y0 + 15, '#fff'); g.fillStyle = '#666'; for (const d of [1, 7.5, 14]) g.fillRect(x0 * 2, (y0 + d) * 2, (x1 - x0 + 1) * 2, 2); }
  g.fillStyle = '#111'; g.textAlign = 'center';
  for (const [n, x, y, a] of [['VÆRELSE', 158, 130, '9,9 m²'], ['KONTOR', 348, 130, '9,9 m²'], ['SOVEVÆRELSE', 540, 130, '10,1 m²'], ['GANG', 350, 236, '14,5 m²'], ['KØKKEN', 208, 352, '17,9 m²'], ['STUE', 495, 352, '17,6 m²']]) { g.font = 'bold 22px sans-serif'; g.fillText(n, x * 2, y * 2); g.font = '17px sans-serif'; g.fillText(a, x * 2, y * 2 + 24); }
  return c.toDataURL('image/png').split(',')[1]; }"""
NAVNE = {"rum": [{"navn": n, "x": round(x / 700 * 1000), "y": round(y / 500 * 1000), "m2": a} for n, x, y, a in [("Værelse", 158, 130, "9,9"), ("Kontor", 348, 130, "9,9"), ("Soveværelse", 540, 130, "10,1"), ("Gang", 350, 236, "14,5"), ("Køkken", 208, 352, "17,9"), ("Stue", 495, 352, "17,6")]]}
M = "import('./core.js').then(m => m.state.settings.cadModel)"


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def run(browser, navn, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300])); st = {"kald": 0, "billede": False}; set_udkast = asyncio.Event()

    async def chat(route):   # AI'en: svarer først, når prøven har set udkastet – så er det sikkert, at væggene står der før navnene, også på en langsom maskine
        body = route.request.post_data or ""; hd = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if "Find alle rumnavne" not in body: return await route.fulfill(status=200, headers=hd, body=sse([{"text": "{}"}, {"done": {"finish": "stop"}}]))
        st["kald"] += 1; st["billede"] = "data:image" in body; await asyncio.wait_for(set_udkast.wait(), 60)
        await route.fulfill(status=200, headers=hd, body=sse([{"text": json.dumps(NAVNE, ensure_ascii=False)}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve); await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000)
    await page.evaluate("async () => { const c = await import('./core.js'); c.state.settings.cadModel = null; c.state.settings.cadPane = 'plan'; const a = await import('./app.js'); a.go('chat'); await new Promise(r => setTimeout(r, 200)); a.go('tegning'); }")
    await page.wait_for_selector("#cadPhotoFile", state="attached", timeout=60000); await page.wait_for_timeout(800)
    png = base64.b64decode(await page.evaluate(TEGN))
    if SHOTS: (SHOTS / "plan-til-upload.png").write_bytes(png)
    t0 = await page.evaluate("performance.now()")
    await page.set_input_files("#cadPhotoFile", {"name": "plantegning.png", "mimeType": "image/png", "buffer": png})
    # 1) Væggene står der, før AI'en har svaret: rummene har numre
    await page.wait_for_function("document.querySelector('#cadMsg')?.textContent.includes('Læser rumnavne')", timeout=90000)   # 3D ved siden af planen tegnes uden grafikkort og kan holde siden optaget i 10-20 sekunder
    t1 = await page.evaluate("performance.now()"); u = await page.evaluate(M)
    assert u and len(u["walls"]) >= 9 and any(l["text"].startswith("Rum ") for l in u["labels"]), (navn, "udkast", u and len(u["walls"]))
    assert st["kald"] == 1, (navn, "AI'en er spurgt, mens væggene blev målt", st)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{navn}-plan-1-udkast.png"))
    set_udkast.set()
    # 2) Navne og mål kommer på
    await page.wait_for_function("document.querySelector('#cadMsg')?.textContent.includes('Tegnet op efter billedet')", timeout=30000)
    m = await page.evaluate(M); msg = await page.evaluate("document.querySelector('#cadMsg').textContent")
    assert st["kald"] == 1 and st["billede"], (navn, st)
    assert sorted(l["text"] for l in m["labels"]) == ["Gang", "Kontor", "Køkken", "Soveværelse", "Stue", "Værelse"], (navn, [l["text"] for l in m["labels"]])
    xs = [v for wl in m["walls"] for v in (wl["x1"], wl["x2"])]; ys = [v for wl in m["walls"] for v in (wl["y1"], wl["y2"])]
    assert abs(max(xs) - min(xs) - 11680) <= 60 and abs(max(ys) - min(ys) - 7680) <= 60, (navn, "ydermål", max(xs) - min(xs), max(ys) - min(ys))
    ext = {wl["thickness"] for wl in m["walls"] if wl["type"] == "ext"}; inn = {wl["thickness"] for wl in m["walls"] if wl["type"] == "int"}
    assert all(abs(t - 320) <= 20 for t in ext) and all(abs(t - 120) <= 20 for t in inn), (navn, "vægtykkelser", ext, inn)
    d = [o for wl in m["walls"] for o in wl["openings"] if o["type"] == "door"]; v = [o for wl in m["walls"] for o in wl["openings"] if o["type"] == "window"]
    assert len(d) == 6 and sum(1 for o in d if o.get("open")) == 1 and not any(o.get("gaet") for o in d), (navn, "døre", d)
    assert all(abs(o["width"] - 900) <= 50 for o in d if not o.get("open")), (navn, "dørbredder", [o["width"] for o in d])
    assert sum(1 for o in d if o.get("hs") or o.get("vend")) >= 2, (navn, "dørenes slag er aflæst", d)
    assert sorted(round(o["width"] / 100) * 100 for o in v) == [1600, 1600, 2000, 3200], (navn, "vinduer", [o["width"] for o in v])
    assert m["meta"]["maalFra"] == "trykte mål" and "målt direkte på billedets vægge" in msg, (navn, m["meta"], msg)
    rap = await page.evaluate("import('./drawing-import.js').then(D => D.lastTraceReport())")
    assert rap["ms_vaegge"] < 2500 and rap["billede"] == "1400×1000", (navn, "væggene måles på under et par sekunder i fuld størrelse", rap["ms_vaegge"], rap["billede"])
    if SHOTS: await page.screenshot(path=str(SHOTS / f"{navn}-plan-2-faerdig.png"))
    assert not errors, (navn, errors)
    print("ok", navn, f"vægge målt på {rap['ms_vaegge']} ms, vist efter {round(t1 - t0)} ms, i alt {rap['ms_i_alt']} ms"); await ctx.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for navn, (w, h, touch) in SIZES.items(): await run(browser, navn, w, h, touch)
        await browser.close()

asyncio.run(main())
