"""Browsertest: rigtige 3D-modeller på Bordet, der kan rettes med ord og printes.

Falsk AI. Computer og telefon:
  1. "Lav en 3D-model af en dinosaur på 12 cm" → færdig model uden AI; farve, fod og navn med ord.
  2. "Print den" → en gyldig 3MF; "gem som STL" → en lukket STL i mm.
  3. En ukendt ting formes af AI'en, mens man ser på, hæftes sammen og finpudses; "sæt en hat på" retter den.
  4. "Tegn en raket", "lav den om til 3D" → en rigtig model ved siden af tegningen.
  6. Alt kan laves om til alt: mål på en tegning, hologram, en anden ting, plakat, graf – også når AI'ens første svar er ubrugeligt.
  5. Bogstaver, AI'en selv finder på, kommer ikke med på tegningen. Modellen kan sættes ind i en PDF.
Kør:  python lite/tests/form3d_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, io, json, mimetypes, pathlib, re, struct, sys, zipfile
from playwright.async_api import async_playwright
from pypdf import PdfReader

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5219/"
DRAGE = {"navn": "Drage", "svar": "Her er dragen", "parts": [
    {"name": "krop", "type": "ball", "size": [36, 60, 38], "at": [0, 0, 32], "color": "#7a3fb0"}, {"name": "mave", "type": "ball", "size": [26, 40, 28], "at": [0, -8, 27], "color": "#e8d9a0", "blend": 2},
    {"name": "hals", "type": "pill", "a": [0, -20, 40], "b": [0, -34, 64], "r": 9, "r2": 7, "color": "#7a3fb0", "blend": 6}, {"name": "hoved", "type": "ball", "size": [22, 30, 19], "at": [0, -40, 70], "color": "#7a3fb0", "blend": 4},
    {"name": "øje", "type": "ball", "size": [4, 4, 5], "at": [7, -46, 75], "color": "#ffd23f", "mirror": "x"}, {"name": "horn", "type": "cyl", "r": 2.4, "r2": 0.4, "h": 12, "at": [5, -31, 83], "color": "#f2ecd8", "mirror": "x"},
    {"name": "vinge", "type": "plate", "points": [[0, 0], [40, 26], [44, 8], [34, 4], [30, -8], [20, -4], [12, -12]], "h": 3, "at": [14, 4, 48], "rot": [20, -18, 0], "color": "#a96fe0", "mirror": "x", "r": 1},
    {"name": "hale", "type": "tube", "points": [[0, 24, 30], [0, 44, 18], [6, 62, 12], [18, 74, 14]], "r": 9, "r2": 1.6, "color": "#7a3fb0", "blend": 5}, {"name": "ben", "type": "pill", "a": [11, -12, 22], "b": [13, -14, 4], "r": 6, "color": "#7a3fb0", "mirror": "x", "blend": 3},
    {"name": "ben", "type": "pill", "a": [11, 14, 22], "b": [13, 14, 4], "r": 6, "color": "#7a3fb0", "mirror": "x", "blend": 3}, {"name": "ild", "type": "cyl", "r": 1, "r2": 6, "h": 16, "at": [0, -70, 68], "rot": [90, 0, 0], "color": "#f58220"}, {"name": "tekst", "type": "text", "text": "DRAGE", "at": [0, 0, 60]}]}


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


def sse(text):
    n = max(1, len(text) // 6)
    return "".join("data: " + json.dumps(p, ensure_ascii=False) + "\n\n" for p in [{"text": text[i:i + n]} for i in range(0, len(text), n)] + [{"done": {"finish": "stop"}}])


async def run(p, name, viewport, touch):
    browser = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
    ctx = await browser.new_context(viewport=viewport, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));delete Navigator.prototype.share;delete Navigator.prototype.canShare;")
    page = await ctx.new_page(); errors, ai = [], []; page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        m = json.loads(route.request.post_data or "{}").get("messages", []); s, u = str(m[0].get("content")), str(m[-1].get("content")); out = '{"memories":[]}'
        if "dygtig 3D-modellør" in s:
            if "Se den efter" in u: ai.append("finpuds"); out = json.dumps({"add": [{"name": "pig", "type": "cyl", "r": 3, "r2": 0.4, "h": 8, "at": [0, 0, 53], "color": "#f2ecd8"}], "svar": "Flere detaljer"})
            elif "hat på" in u: ai.append("ret"); out = json.dumps({"add": [{"name": "hat", "type": "cyl", "r": 7, "h": 12, "at": [0, -40, 83], "color": "#22252a"}], "svar": "Dragen har fået hat på"}, ensure_ascii=False)
            else: ai.append("ny"); out = json.dumps(DRAGE, ensure_ascii=False)
        elif "dygtig grafisk designer" in s:
            ai.append("design"); out = "øh, det ved jeg ikke" if ai.count("design") == 1 else json.dumps({"title": "Raket", "format": "a4", "pages": [{"bg": "#0b2545", "els": [{"id": "titel", "type": "text", "x": 60, "y": 60, "w": 670, "h": 110, "text": "Raketten kommer", "size": 72, "color": "#ffffff"}, {"id": "under", "type": "text", "x": 60, "y": 1000, "w": 670, "h": 50, "text": "Se den i dag", "size": 32, "color": "#ffd23f"}]}]}, ensure_ascii=False)
        elif "Find tallene i teksten" in s: ai.append("tal"); out = json.dumps({"type": "bar", "title": "Priser", "unit": "kr.", "items": [["Vinduer", 500], ["Gulv", 800]]})
        elif "færdigt dokument" in s: ai.append("dok"); out = json.dumps({"title": "Priser", "sections": [{"title": "Priser", "items": ["Vinduer 500 kr.", "Gulv 800 kr."]}]}, ensure_ascii=False)
        elif "Du tegner på et lærred" in s:
            ai.append("tegn"); out = json.dumps({"title": "Giraf", "objects": [{"name": "giraf", "box": [300, 80, 300, 540]}], "add": [{"group": "giraf", "id": "krop", "kind": "polygon", "smooth": True, "points": [[10, 60], [50, 50], [90, 60], [85, 80], [15, 80]], "fill": "#e9b44c"}, {"group": "giraf", "id": "hals", "kind": "polygon", "points": [[70, 60], [80, 5], [90, 5], [88, 62]], "fill": "#e9b44c"}, {"group": "giraf", "id": "øje", "kind": "circle", "cx": 84, "cy": 8, "r": 2, "fill": "#111111"}, {"group": "giraf", "id": "navn", "kind": "text", "text": "GIRAF", "x": 50, "y": 95, "size": 10}]}, ensure_ascii=False)
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body=sse(out))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    B = lambda: page.evaluate("window.__bd.snapshot().board")
    say = lambda t: page.evaluate("(t) => window.__bd.hear(t)", t)
    said = lambda: page.inner_text("#bdSay")
    fine = lambda: page.wait_for_function("[...document.querySelectorAll('.bd-panel.active .bd-3d')].some((x) => x.dataset.fine)", timeout=90000)
    async def shot(n):
        if SHOTS: await page.wait_for_timeout(1500); await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))

    # 1 – fra chatten, uden AI
    await page.evaluate("Promise.all([import('./bord-ui.js'), import('./app.js')]).then(([b, a]) => { window.__bd = b; a.go('chat'); })"); await page.wait_for_selector("#input", timeout=20000)
    await page.fill("#input", "Lav en 3D-model af en dinosaur på 12 cm"); await page.press("#input", "Enter"); await page.wait_for_selector('.bd-panel[data-kind="model"] .bd-3d canvas', timeout=40000); await fine(); await shot("1-dino")
    b = await B(); assert b["panels"][0]["title"] == "Dinosaur" and not ai, (b, ai)
    await say("gør den lilla"); await say("sæt en fod på"); await say("skriv René på den"); f = (await B())["panels"][0]["form"]; assert any(q["type"] == "text" and q["text"] == "René" for q in f["parts"]) and not ai; assert "løse" not in await said(), await said(); await fine(); await shot("2-rettet")
    # 2 – filer til printeren
    async with page.expect_download(timeout=60000) as dl: await say("print den")
    d = await dl.value; assert d.suggested_filename.endswith(".3mf"); z = zipfile.ZipFile(await d.path()); assert z.testzip() is None; x = z.read("3D/3dmodel.model").decode(); assert 'unit="millimeter"' in x and x.count("<triangle ") > 20000 and x.count("<base ") >= 3; size = pathlib.Path(await d.path()).stat().st_size; assert size < 4_000_000, size
    async with page.expect_download(timeout=60000) as dl: await say("gem som stl")
    raw = pathlib.Path(await (await dl.value).path()).read_bytes(); n = struct.unpack("<I", raw[80:84])[0]; assert len(raw) == 84 + 50 * n and n > 20000
    edges = {}   # hver kant skal bruges lige mange gange i hver retning
    for i in range(n):
        v = struct.unpack("<9f", raw[84 + i * 50 + 12:84 + i * 50 + 48]); q = [v[0:3], v[3:6], v[6:9]]
        for k in range(3): a, c = q[k], q[(k + 1) % 3]; key = (a, c) if a < c else (c, a); edges[key] = edges.get(key, 0) + (1 if a < c else -1)
    assert not any(edges.values()), "STL'en er ikke lukket"
    # 3 – AI'en former noget nyt
    await say("luk alt"); await say("lav en 3D-model af en drage der spyr ild"); b = await B(); f = b["panels"][0]["form"]; assert ai == ["ny", "finpuds"] and f["navn"] == "Drage" and any(q.get("name") == "pig" for q in f["parts"]) and not any(q["type"] == "text" for q in f["parts"]), (ai, f)
    assert "løse" not in await said(), await said(); await fine(); await shot("3-drage"); await say("sæt en hat på den"); assert ai[-1] == "ret" and (await B())["panels"][0]["form"]["parts"][-1]["name"] == "hat"; await say("fortryd"); assert (await B())["panels"][0]["form"]["parts"][-1].get("name") != "hat"
    # 4 – fra tegning til model
    await say("luk alt"); ai.clear(); await say("tegn en blå raket"); await shot("4-tegning"); await say("lav den om til 3D"); b = await B(); assert [q["kind"] for q in b["panels"]] == ["tegning", "model"] and b["panels"][1]["form"]["kind"] == "raket" and not ai, (b, ai); await fine(); await shot("5-frategning")
    await say("gem modellen som billede") ; await say("lav en pdf af det hele"); await page.wait_for_timeout(6000); await shot("6-pdf")
    async with page.expect_download(timeout=60000) as dl: await say("gem pdf'en")
    assert sum(len(q.images) for q in PdfReader(io.BytesIO(pathlib.Path(await (await dl.value).path()).read_bytes())).pages) >= 2
    # 5 – ingen bogstaver, ingen har bedt om
    await say("luk alt"); ai.clear(); await say("tegn en giraf"); s = (await B())["panels"][0]["scene"]["shapes"]; assert ai[0] == "tegn" and not any(q["kind"] == "text" for q in s) and any(q.get("smooth") for q in s), (ai, s)
    # 6 – lav om, uden at skulle sige det på en bestemt måde
    K = lambda b: [q["kind"] for q in b["panels"]]
    await say("luk alt"); ai.clear(); await say("tegn en raket"); await say("den skal være 10 cm høj"); b = await B(); assert K(b) == ["tegning", "model"] and not ai, (K(b), ai); assert "10 cm" in await said(), await said()
    await say("vis den som hologram"); b = await B(); assert b["panels"][1]["holo"] is True; await fine(); await shot("7-hologram")
    await say("jeg vil gerne have den som en tegning"); b = await B(); assert K(b) == ["tegning", "model"] and b["focus"] == "p1" or b["active"] == b["panels"][0]["id"], b
    await say("vis det hele"); await say("lav en plakat ud af den"); b = await B(); d = b["panels"][-1]["design"]; assert ai == ["design", "design"] and any(e["type"] == "image" and e["src"].startswith("data:") for e in d["pages"][0]["els"]), (ai, K(b)); await shot("8-plakat")
    await say("luk alt"); await say("tegn en raket"); await say("lav den om til en hund"); b = await B(); assert K(b) == ["tegning"] and "hund" in b["panels"][0]["scene"]["objects"] and "raket" not in b["panels"][0]["scene"]["objects"], b["panels"][0]["scene"]["objects"]
    await say("luk alt"); ai.clear(); await say("skriv et dokument om priser"); await say("lav det om til en graf"); b = await B(); assert ai == ["dok", "tal"] and K(b) == ["dok", "graf"] and [i["value"] for i in b["panels"][1]["chart"]["items"]] == [500, 800], (ai, K(b))
    sw = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert sw[0] <= sw[1] + 1, sw
    assert not errors, errors
    print("ok", name); await browser.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "computer", {"width": 1360, "height": 860}, False)
        await run(p, "telefon", {"width": 390, "height": 844}, True)

asyncio.run(main())
