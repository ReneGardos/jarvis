"""Browsertest: Lærred 9 – færdige ting, farve, tryk for at vælge, træk for at flytte og hjørnet for at skalere.

Falsk AI. Tjekker (computer og telefon, med mus og med finger):
  1. "Tegn et hus", "sæt et træ ved siden af huset", "tilføj en lille sol på himlen", "gør huset blåt" sker uden AI.
  2. Tryk på træet vælger det (stiplet ramme); "gør den større" virker så på træet.
  3. Træk flytter træet; træk i det blå hjørne gør det større; fortryd virker.
  4. "Tegn en blå bil med flammer" går til AI'en, som bruger biblioteket ("lib").
  6. Vælg flere med ☑︎: "gør dem mindre", træk dem samlet, "gruppér dem", "flyt gruppen".
  7. "Sæt himmel og græs" uden AI, og "del gruppen op" giver huset og slottet tilbage, hvor de står.
  8. "Tegn en blå bil der kører", "solen står op og fuglen flyver" uden AI; videoen bevæger sig, kan gemmes og stoppes.
  9. "Tegn en strand med en palme og en båd, og tegn to fugle" uden AI; ét fortryd tager det hele.
  10. 3D: landskabet er med, bilen kører rundt, og huset bliver stående.
  5. "Tegn tre stjerner på himlen", "kopiér huset", "læg den bagerst" uden AI, og drej-håndtaget drejer huset 90°.
Kør:  python lite/tests/sketch3_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, math, mimetypes, pathlib, struct, sys, tempfile, time, wave
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5194/"   # localhost = sikker adresse, så browseren giver adgang til mikrofonen
INK = "(() => { const c = document.querySelector('#skCanvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const seen = new Set(); for (let i = 0; i < d.length; i += 4 * 61) seen.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); return seen.size; })()"

CAR = {"title": "Bil", "lib": [{"kind": "bil", "name": "bil", "box": [40, 470, 300, 140], "color": "#1e88e5"}]}


def speech_wav(path):
    """Tale-lignende bidder (1,4 s) med korte tænkepauser (1,8 s) – som når man taler i halve sætninger."""
    rate = 48000
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        frames = bytearray()
        for i in range(int(rate * 3.2)):
            t = i / rate
            a = 0.0
            if 0.4 <= t < 1.8:
                u = (t - 0.4) % 0.24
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




async def run(p, name, viewport, touch):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block", has_touch=touch, is_mobile=touch)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    ai = []

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        msgs = json.dumps(body.get("messages", []), ensure_ascii=False)
        if "Du tegner på et lærred" not in msgs:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        ai.append(body["messages"][-1]["content"].split("Brugeren siger:")[-1].strip())
        assert '"lib"' in body["messages"][0]["content"] and "juletræ" in body["messages"][0]["content"]
        text = json.dumps(CAR, ensure_ascii=False)
        await route.fulfill(status=200, headers=h, body=sse([{"text": text[:40]}, {"text": text[40:]}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}")
                     if "/api/chat" not in r.request.url else r.fallback())
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("import('./app.js').then((m) => m.go('laerred'))")
    await page.wait_for_selector("#skCanvas", timeout=30000)
    await page.evaluate("import('./sketch-ui.js').then((m) => { window.__sk = m; })")
    await page.wait_for_function("window.__sk", timeout=10000)
    SN = "window.__sk.snapshot()"
    say = lambda t: page.evaluate(f"window.__sk.hear({json.dumps(t)})")

    # 1: færdige ting og farve uden AI
    for t in ["Tegn et hus.", "Sæt et træ ved siden af huset.", "Tilføj en lille sol på himlen.", "Gør huset blåt."]:
        await say(t)
    sc = await page.evaluate(f"{SN}.scene")
    assert set(sc["objects"]) == {"hus", "træ", "sol"}, sc["objects"]
    assert next(s for s in sc["shapes"] if s["id"] == "mur")["fill"] == "#1e88e5"
    assert not ai, ai
    if SHOTS: await page.screenshot(path=str(SHOTS / f"laerred3-ting-{name}.png"))

    # canvas-punkt → skærm-punkt
    async def screen(x, y):
        await page.locator("#skCanvas").scroll_into_view_if_needed()
        b = await page.locator("#skCanvas").bounding_box()
        return b["x"] + x / 1000 * b["width"], b["y"] + y / 700 * b["height"]
    async def tap(x, y):
        sx, sy = await screen(x, y)
        if touch: await page.touchscreen.tap(sx, sy)
        else: await page.mouse.click(sx, sy)
    async def drag(x0, y0, x1, y1):
        a = await screen(x0, y0); b = await screen(x1, y1)
        await page.mouse.move(*a); await page.mouse.down(); await page.mouse.move(*b, steps=8); await page.mouse.up()

    # 2: tryk på træet vælger det; "gør den større" virker på træet
    tr = sc["objects"]["træ"]
    await tap(tr["x"] + tr["w"] / 2, tr["y"] + tr["h"] * 0.3)
    await page.wait_for_function(f"{SN}.scene.last === 'træ'", timeout=5000)
    w0 = tr["w"]
    await say("Gør den større.")
    assert abs((await page.evaluate(f"{SN}.scene.objects['træ'].w")) - w0 * 1.3) < 1
    if SHOTS: await page.screenshot(path=str(SHOTS / f"laerred3-valgt-{name}.png"))

    # 3: træk flytter, hjørnet skalerer, fortryd
    f = await page.evaluate(f"{SN}.scene.objects['træ']")
    cx, cy = f["x"] + f["w"] / 2, f["y"] + f["h"] * 0.3
    await drag(cx, cy, cx - 150, cy - 40)
    f2 = await page.evaluate(f"{SN}.scene.objects['træ']")
    assert abs((f2["x"] - f["x"]) + 150) < 6 and abs((f2["y"] - f["y"]) + 40) < 6, (f, f2)
    bb = await page.evaluate("import('./sketch.js').then((m) => m.objectBounds(window.__sk.snapshot().scene, 'træ'))")
    await drag(bb["x1"] + 8, bb["y1"] + 8, bb["x1"] + 60, bb["y1"] + 60)
    f3 = await page.evaluate(f"{SN}.scene.objects['træ']")
    assert f3["w"] > f2["w"] * 1.1, (f2, f3)
    await page.locator('[data-sk="undo"]').click()
    assert abs((await page.evaluate(f"{SN}.scene.objects['træ'].w")) - f2["w"]) < 1, "fortryd"

    # 4: AI med biblioteket
    await say("Tegn en blå bil med flammer.")
    await page.wait_for_function(f"!!{SN}.scene.objects.bil", timeout=20000)
    assert len(ai) == 1 and "bil med flammer" in ai[0], ai
    car = await page.evaluate(f"{SN}.scene.shapes.find((s) => s.id === 'krop' && s.group === 'bil').fill")
    assert car == "#1e88e5", car
    if SHOTS:
        await page.wait_for_timeout(600)
        await page.screenshot(path=str(SHOTS / f"laerred3-bil-{name}.png"))
    # 5: flertal, kopi, lag og drej-håndtaget
    await say("Tegn tre stjerner på himlen.")
    stars = await page.evaluate(f"Object.keys({SN}.scene.objects).filter((n) => n.startsWith('stjerne'))")
    assert len(stars) == 3, stars
    await say("Kopiér huset.")
    assert await page.evaluate(f"!!{SN}.scene.objects.hus2")
    await say("Læg den bagerst.")
    assert await page.evaluate(f"{SN}.scene.shapes[0].group") == "hus2"
    assert len(ai) == 1, ai
    hb = await page.evaluate("import('./sketch.js').then((m) => m.objectBounds(window.__sk.snapshot().scene, 'hus'))")
    await tap(hb["cx"], hb["y0"] + hb["h"] * 0.75)
    await page.wait_for_function(f"{SN}.scene.last === 'hus'", timeout=5000)
    hb = await page.evaluate("import('./sketch.js').then((m) => m.objectBounds(window.__sk.snapshot().scene, 'hus'))")
    f = await page.evaluate(f"{SN}.scene.objects.hus")
    cx, cy = f["x"] + f["w"] / 2, f["y"] + f["h"] / 2
    # træk drej-prikken (over midten) en kvart omgang med uret: til højre for midten
    await drag(hb["cx"], hb["y0"] - 46, cx + 200, cy)
    rot = await page.evaluate(f"{SN}.scene.objects.hus.rot")
    assert abs(((rot % 360) + 360) % 360 - 90) < 0.5, rot
    if SHOTS: await page.screenshot(path=str(SHOTS / f"laerred3-drej-{name}.png"))
    # 6: vælg flere (knappen ☑︎), gør dem større, træk dem samlet, gruppér dem
    await say("Start forfra.")
    await page.wait_for_function(f"{SN}.scene.shapes.length === 0", timeout=5000)
    for t in ["Tegn et hus til venstre.", "Tegn et slot til højre.", "Tegn en ballon i midten."]:
        await say(t)
    assert set(await page.evaluate(f"Object.keys({SN}.scene.objects)")) == {"hus", "slot", "ballon"}
    await page.locator('[data-sk="multi"]').click()
    for n in ["hus", "slot"]:
        b = await page.evaluate(f"import('./sketch.js').then((m) => m.objectBounds(window.__sk.snapshot().scene, '{n}'))")
        await tap(b["cx"], b["y0"] + b["h"] * 0.75)
    await page.wait_for_function(f"({SN}.scene.sel || []).length === 2", timeout=5000)
    o0 = await page.evaluate(f"{SN}.scene.objects")
    await say("Gør dem mindre.")
    o1 = await page.evaluate(f"{SN}.scene.objects")
    assert o1["hus"]["w"] < o0["hus"]["w"] and o1["slot"]["w"] < o0["slot"]["w"] and o1["ballon"]["w"] == o0["ballon"]["w"], (o0, o1)
    if SHOTS: await page.screenshot(path=str(SHOTS / f"laerred3-flere-{name}.png"))
    hb = await page.evaluate("import('./sketch.js').then((m) => m.objectBounds(window.__sk.snapshot().scene, 'hus'))")
    await drag(hb["cx"], hb["y0"] + hb["h"] * 0.75, hb["cx"] + 40, hb["y0"] + hb["h"] * 0.75 - 60)
    o2 = await page.evaluate(f"{SN}.scene.objects")
    for n in ["hus", "slot"]:
        assert abs(o2[n]["x"] - o1[n]["x"] - 40) < 4 and abs(o2[n]["y"] - o1[n]["y"] + 60) < 4, (n, o1[n], o2[n])
    assert o2["ballon"]["x"] == o1["ballon"]["x"]
    await say("Gruppér dem.")
    assert set(await page.evaluate(f"Object.keys({SN}.scene.objects)")) == {"gruppe", "ballon"}
    await say("Flyt gruppen lidt ned.")
    # 7: baggrund (uden AI) ændrer billedet, og gruppen deles op igen, hvor den står
    px = "(() => { const c = document.querySelector('#skCanvas'); return [...c.getContext('2d').getImageData(8, c.height - 8, 1, 1).data].slice(0, 3); })()"
    await say("Sæt himmel og græs.")
    await page.wait_for_timeout(300)
    g = await page.evaluate(px)
    assert await page.evaluate(f"{SN}.scene.back") == "dag" and g[1] > g[0] + 30 and g[1] > g[2] + 30, g
    gone = await page.evaluate(f"{SN}.bounds")
    await say("Del gruppen op.")
    assert set(await page.evaluate(f"Object.keys({SN}.scene.objects)")) == {"hus", "slot", "ballon"}
    assert sorted(await page.evaluate(f"{SN}.scene.sel")) == ["hus", "slot"]
    now = await page.evaluate(f"{SN}.bounds")
    assert all(abs(now[k] - gone[k]) < 0.5 for k in now), (gone, now)
    if SHOTS:
        for i, t in enumerate(["Sæt himmel og græs.", "Gør det til nat.", "Skift baggrunden til solnedgang.", "Skift baggrunden til en strand.", "Skift baggrunden til hav.", "Skift baggrunden til sne.", "Skift baggrunden til rummet.", "Skift baggrunden til ørken.", "Skift baggrunden til by."]):
            await say(t); await page.wait_for_timeout(250)
            await page.locator("#skCanvas").screenshot(path=str(SHOTS / f"back{i}-{name}.png"))
        await page.locator('[data-skmode="3d"]').click(); await page.wait_for_timeout(1200)
        await page.screenshot(path=str(SHOTS / f"back3d-{name}.png"))
        await page.locator('[data-skmode="2d"]').click()
    # 8: bevægelse uden AI: sat i gang med stemmen, ses i videoen, kan gemmes og stoppes
    await say("Start forfra.")
    for t in ["Sæt himmel og græs.", "Tegn en blå bil der kører.", "Tegn en sol.", "Tegn en fugl til venstre."]:
        await say(t)
    assert await page.evaluate(f"{SN}.mode") == "video"
    await say("Solen står op og fuglen flyver.")
    assert sorted(await page.evaluate(f"{SN}.scene.acts.map((a) => a.name + ':' + a.act)")) == ["bil:kør", "fugl:flyv", "sol:op"]
    sig = "(() => { const c = document.querySelector('#skCanvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 401) s = (s * 31 + d[i]) % 1e9; return s; })()"
    a = await page.evaluate(sig); await page.wait_for_timeout(500); b = await page.evaluate(sig)
    assert a != b, "videoen står stille"
    if SHOTS:
        for i in range(4):
            await page.locator("#skCanvas").screenshot(path=str(SHOTS / f"move{i}-{name}.png")); await page.wait_for_timeout(1000)
    if not touch:
        async with page.expect_download(timeout=40000) as dl:
            await say("Gem den.")
        size = pathlib.Path(await (await dl.value).path()).stat().st_size
        assert size > 20000, size
    await say("Stop bevægelserne.")
    assert await page.evaluate(f"{SN}.mode") == "2d" and not await page.evaluate(f"{SN}.scene.acts")
    # 9: flere ønsker i én sætning, uden AI; ét fortryd tager det hele; hjulene drejer
    await say("Start forfra.")
    await say("Tegn en strand med en palme og en båd, og tegn to fugle.")
    assert set(await page.evaluate(f"Object.keys({SN}.scene.objects)")) == {"palme", "båd", "fugl", "fugl2"} and await page.evaluate(f"{SN}.scene.back") == "strand"
    if SHOTS: await page.wait_for_timeout(700); await page.locator("#skCanvas").screenshot(path=str(SHOTS / f"chain0-{name}.png"))
    await say("Fortryd.")
    assert await page.evaluate(f"{SN}.scene.shapes.length") == 0
    await say("Sæt himmel og græs, tegn et hus, en bil, et slot, et træ og en sol.")
    assert len(await page.evaluate(f"Object.keys({SN}.scene.objects)")) == 5
    if SHOTS: await page.wait_for_timeout(1500); await page.locator("#skCanvas").screenshot(path=str(SHOTS / f"chain1-{name}.png"))
    await say("Start forfra.")
    await say("Tegn en stor bil, en hund og en fugl, og få bilen til at køre og hunden til at gå og fuglen til at flyve.")
    assert await page.evaluate(f"{SN}.mode") == "video" and len(await page.evaluate(f"{SN}.scene.acts")) == 3
    if SHOTS:
        for i in range(2): await page.locator("#skCanvas").screenshot(path=str(SHOTS / f"chain{i + 2}-{name}.png")); await page.wait_for_timeout(330)
    # 10: 3D med landskab og bevægelse
    await say("Start forfra.")
    await page.locator('[data-skmode="2d"]').click()
    await say("Sæt himmel og græs, tegn et hus, en bil, et træ og en sol.")
    await page.locator('[data-skmode="3d"]').click()
    await page.wait_for_function("+document.querySelector('#sk3d').dataset.ready > 10", timeout=20000)
    p0 = await page.evaluate("window.__sk.bodies3d()")
    if SHOTS: await page.locator("#sk3d").screenshot(path=str(SHOTS / f"d3a-{name}.png"))
    await say("Bilen kører og solen står op.")
    assert await page.evaluate(f"{SN}.mode") == "3d", "vi bliver i 3D"
    await page.wait_for_function("window.__sk.bodies3d().bil && window.__sk.bodies3d().bil[2] < -200", timeout=20000)
    p1 = await page.evaluate("window.__sk.bodies3d()")
    assert p1["hus"] == p0["hus"] and p1["træ"] == p0["træ"] and p1["bil"] != p0["bil"], (p0, p1)
    if SHOTS: await page.locator("#sk3d").screenshot(path=str(SHOTS / f"d3b-{name}.png"))
    for i, t in enumerate(["Gør det til nat.", "Skift baggrunden til en strand.", "Skift baggrunden til by.", "Skift baggrunden til sne."] if SHOTS else []):
        await say(t); await page.wait_for_timeout(700); await page.locator("#sk3d").screenshot(path=str(SHOTS / f"d3{'cdef'[i]}-{name}.png"))
    if not touch:   # "gem" i 3D, mens noget bevæger sig, giver en film; "gem billedet" giver et billede
        async with page.expect_download(timeout=60000) as dl:
            await say("Gem den.")
        d = await dl.value; size = pathlib.Path(await d.path()).stat().st_size
        assert d.suggested_filename.split(".")[-1] in ("mp4", "webm") and size > 20000, (d.suggested_filename, size)
        if SHOTS: await d.save_as(str(SHOTS / ("film." + d.suggested_filename.split(".")[-1])))
        async with page.expect_download(timeout=30000) as dl:
            await say("Gem billedet.")
        assert (await dl.value).suggested_filename.endswith(".png")
    await say("Stop bevægelserne.")
    assert not await page.evaluate(f"{SN}.scene.acts")
    await page.locator('[data-skmode="2d"]').click()
    assert len(ai) == 1, ai
    w = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert w <= 1, f"vandret scroll {w}px"
    assert not errors, errors
    print("ok", name)
    await browser.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "computer", {"width": 1280, "height": 900}, False)
        await run(p, "telefon", {"width": 390, "height": 844}, True)

asyncio.run(main())
