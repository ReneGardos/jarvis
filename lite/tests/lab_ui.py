"""Browsertest: Jarvis Labs (ingeniørafdelingen) på computer, iPad og telefon – med rigtig 3D (WebGL i software) og falsk AI.

  1. Chat: "I want to design a mechanical gearbox." → siden åbner og spørger om de manglende tal → gearkassen konstrueres.
  2. 3D: samlingen vises, en del vælges, skilles ad på tidslinjen og samles igen, snit, mål, hologram/CAD, gearet kører.
  3. Ret et mål og ret med ord → ny revision; fortryd; umuligt mål afvises, og det gamle bliver stående.
  4. Tegninger (samling, snit, eksploderet, del), beregninger, simulering, stykliste og samlevejledning.
  5. Filer: STEP, PDF, Excel og hele projektet som ZIP. Projektfilen åbnes igen.
  7. Egen afdeling: Jarvis' top og bundlinje er væk, egen bundmenu, egen del i værktøjsmenuen, levende model og 3D-billeder på forsiden.
  8. Skydere bygger modellen om, mens man trækker, og giver én revision. 3D-styrke regnes i baggrunden. Optimering finder en lettere udgave.
  6. Godkendelse kræver et navn. AI-specialisten får de beregnede tal. Fri konstruktion fra AI bliver renset og vist.
Kør:  python lite/tests/lab_ui.py [mappe-til-skærmbilleder] [computer|ipad|telefon]
"""
import asyncio, io, json, mimetypes, pathlib, sys, zipfile
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://localhost:5231/"
BAENK = {"navn": "Havebænk", "svar": "En enkel bænk med to vanger", "dele": [{"navn": "Sæde", "form": "kasse", "maal": [1400, 380, 45], "at": [0, 0, 405], "mat": "c24"}, {"navn": "Vange", "form": "kasse", "maal": [45, 340, 405], "at": [-600, 0, 0], "antal": 2, "trin": [1200, 0, 0], "mat": "c24"}, {"form": "ond", "navn": "<img src=x onerror=alert(1)>"}]}


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


async def run(p, name, viewport, touch):
    browser = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])
    ctx = await browser.new_context(viewport=viewport, service_workers="block", has_touch=touch, is_mobile=touch, accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); errors, ai = [], []; page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        m = json.loads(route.request.post_data or "{}").get("messages", []); s = str(m[0].get("content")) if m else ""; out = '{"memories":[]}'
        if "hvilke dele den altid har" in s and "vindm" in str(m[-1]["content"]).lower(): ai.append("plan"); out = json.dumps({"ting": "Vindmølle", "soeg": ["wind turbine"], "dele": ["Tårn", "Nacelle", "Rotorblad"], "maal": [None, None, 1500], "moduler": [{"navn": "Tårn", "dele": ["Tårn"], "boks": [-60, -60, 0, 60, 60, 1000]}, {"navn": "Rotor", "dele": ["Nacelle", "Rotorblad"], "boks": [-400, -120, 650, 400, 80, 1500]}]})
        elif "Du er erfaren konstruktør" in s and 'KUN MODULET "Tårn"' in str(m[-1]["content"]): ai.append("modul"); out = json.dumps({"navn": "T", "dele": [{"navn": "Fod", "form": "plade", "punkter": [[-110, -110, 20], [110, -110, 20], [110, 110, 20], [-110, 110, 20]], "h": 12, "huller": [{"x": x, "y": y, "d": 14} for x in (-85, 85) for y in (-85, 85)], "at": [0, 0, 0]}, {"navn": "Tårn", "form": "kegle", "d": 120, "d2": 70, "h": 988, "t": 4, "at": [0, 0, 12]}]})
        elif "Du er erfaren konstruktør" in s and 'KUN MODULET "Rotor"' in str(m[-1]["content"]): ai.append("modul"); rot = {"akse": [0, 1, 0], "om": [0, 0, 1040], "fart": 2}; out = json.dumps({"navn": "R", "dele": [{"navn": "Nacelle", "form": "beholder", "w": 80, "h2": 80, "L": 190, "t": 3, "akse": "y", "at": [0, -90, 1040]}, {"navn": "Nav", "form": "drejet", "profil": [[0, 0], [34, 0], [30, 24], [0, 44]], "akse": "-y", "at": [0, -90, 1040], "roterer": rot}] + [{"navn": "Rotorblad", "form": "plade", "punkter": [[-14, 30], [14, 30], [22, 90], [5, 400, 4], [-5, 400, 4]], "h": 5, "akse": "-y", "drej": g, "at": [0, -98, 1040], "roterer": rot} for g in (0, 120, 240)]})
        elif "hvilke dele den altid har" in s: ai.append("plan"); out = json.dumps({"ting": "Havebænk", "soeg": ["garden bench dimensions"], "dele": ["Sæde", "Vange"], "maal": [1400, 380, 450], "spoergsmaal": [{"spg": "Hvor skal bænken stå?", "valg": ["Inde", "Ude i al slags vejr"], "valgt": "Inde"}]})
        elif "Du læser kilder til en konstruktør" in s: ai.append("fakta"); out = json.dumps({"opbygning": "To vanger bærer sædet.", "fakta": [{"navn": "Sædehøjde", "vaerdi": "45 cm", "kilde": 1, "citat": "seat height is 45 cm"}, {"navn": "Opdigtet", "vaerdi": "99 cm", "kilde": 1, "citat": "99 cm"}]})
        elif "Du er overingeniør og" in s: ai.append("ing"); moelle = "Tårn" in str(m[-1]["content"]); out = json.dumps({"krav": ["Tåler to voksne på bænken"] if not moelle else ["Tåler storm uden at vælte"], "antagelser": ["Står på fast grund"], "beregninger": [{"type": "bjaelke", "for": "Sæde", "tal": {"L": 1200, "F": 1600, "b": 380, "h": 45}, "hvorfor": "To voksne midt på sædet"}] if not moelle else [{"type": "vaelt", "for": "Vindmølle", "tal": {"m": 40, "arm": 110, "F": 20, "H": 1000}, "hvorfor": "Vindstød på rotoren"}], "kritik": [{"alvor": 1, "tekst": "Rund kanterne, så de ikke flosser."}], "fremstilling": [{"del": "Sæde", "metode": "Saves til og slibes"}], "forslag": [{"knap": "Gør den bredere", "ordre": "Gør sædet 1600 mm langt"}, {"knap": "Lav den i lærk", "ordre": "Skift træ"}]})
        elif "Du retter en eksisterende konstruktion" in s: ai.append("friret"); out = json.dumps({"ret": [{"nr": 1, "mat": "alu"}], "svar": "Sædet er nu i aluminium"})
        elif "Du ser en 3D-model fra fire sider" in s: ai.append("se"); u = m[1]["content"][1]["image_url"]["url"]; assert u.startswith("data:image/jpeg") and len(u) > 15000, len(u); (SHOTS and (SHOTS / f"{name}-set.jpg").write_bytes(__import__("base64").b64decode(u.split(",")[1]))); out = json.dumps({"ser": "En bænk med to ben", "ligner": 82, "fejl": []})
        elif "Skriv 2 korte engelske søgninger" in s: ai.append("opslag"); out = '{"soeg":["BMW M54B30 displacement"]}'
        elif "Find tallene i kilderne" in s: out = json.dumps({"tal": [{"k": "Vd", "vaerdi": 2979, "kilde": 1, "citat": "Displacement 2,979 cc"}, {"k": "cyl", "vaerdi": 6, "kilde": 1, "citat": "6 cylinders"}]})
        elif "Du er erfaren konstruktør" in s: ai.append("fri"); out = json.dumps(BAENK, ensure_ascii=False)
        elif "Jarvis Labs. Dit område" in s: ai.append(s); out = "Lejerne har stor reserve. Det svageste er fladetrykket på tænderne."
        elif "Du retter parametre" in s: ai.append("ret"); out = '{"patch":{"KA":1.5},"svar":"Stødfaktoren er sat op"}'
        await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"}, body="data: " + json.dumps({"text": out}, ensure_ascii=False) + "\n\ndata: " + json.dumps({"done": {"finish": "stop"}}) + "\n\n")
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
    # Serveren husker samlingerne ligesom den rigtige. Svarede den altid tomt, ville synkroniseringen tro, at projekterne var slettet på en anden enhed.
    lager = {}
    async def sync(route):
        k = route.request.url.split("/api/sync/")[1].split("?")[0]; q = lager.setdefault(k, {"rev": 0, "data": []}); put = route.request.method == "PUT"
        if put: q["data"] = json.loads(route.request.post_data)["data"]; q["rev"] += 1
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-methods": "*", "access-control-allow-headers": "*"}, body=json.dumps(q))
    await page.route("**/api/sync/**", sync)
    await page.route("**/api/chat", chat)
    await page.route("**/api/search**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*"}, body=json.dumps({"answer": "", "sources": [{"title": "Fakta", "url": "https://eksempel.dk/a", "snippet": "The seat height is 45 cm. Displacement 2,979 cc, 6 cylinders."}, {"title": "Mere", "url": "https://eksempel.dk/b", "snippet": "Bench with two legs"}]})))
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.evaluate("Promise.all([import('./app.js'), import('./lab-ui.js')]).then(([a, l]) => { window.__go = a.go; window.__lab = l._lab; a.go('chat'); })"); await page.wait_for_selector("#input", timeout=30000)
    press = lambda sel: page.locator(sel).first.tap() if touch else page.locator(sel).first.click()
    async def sek(k):   # på telefon og iPad gennem bundmenuens "Alt" og "Hjem", på computer i siden
        if not touch: return await press(f".lb-nav [data-sek='{k}']")
        if k == "oversigt": return await press("[data-dock='Hjem']")
        if k == "ny": return await press("[data-dock='Ny']")
        await press("[data-dock='Alt']"); await press(f".lb-afd [data-sek='{k}']")
    klar = lambda: page.wait_for_selector("#lb3d[data-klar='1'] canvas", timeout=90000)
    akt = lambda: page.evaluate("import('./core.js').then(({ state }) => { const p = state.lab.find((x) => x.id === state.settings.labAktiv); return { ...p, nu: p.ver[p.cur].param }; })")
    async def shot(n):
        await page.wait_for_timeout(450); await page.wait_for_function("!document.querySelector('.vt-enter')?.getAnimations().some((a) => a.playState === 'running')", timeout=20000, polling=100)   # sideskiftets bevægelse skal være slut
        w = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert w[0] <= w[1] + 1, (name, n, w, await page.evaluate("[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right))"))
        if SHOTS: await page.wait_for_timeout(700); await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"))
    async def hent(sel, ms=90000):
        async with page.expect_download(timeout=ms) as d: await press(sel)
        v = await d.value; return v.suggested_filename, pathlib.Path(await v.path()).read_bytes()

    # 1 – fra chatten: den spørger om det, der mangler
    await page.fill("#input", "I want to design a mechanical gearbox."); await page.press("#input", "Enter"); await page.wait_for_selector("[data-form='mangler']", timeout=30000); await shot("1-mangler")
    assert await page.locator("[data-form='mangler'] input").count() == 3 and not ai
    await page.fill("[data-form='mangler'] [data-p='P']", "2.2"); await press("[data-form='mangler'] .prim"); await klar(); p1 = await akt(); assert p1["nu"]["P"] == 2.2 and p1["type"] == "gearkasse", p1
    assert int(await page.get_attribute("#lb3d", "data-dele")) > 30; await shot("2-hologram")
    # 2 – vælg, skil ad, saml, snit, CAD, kør
    await press("[data-g='fane'][data-v='traeet']"); await press(".lb-trae [data-g='vaelg'] >> nth=7"); await page.wait_for_selector(".lb-panel h4"); await shot("3-del")
    f0 = await page.evaluate("[...window.__lab.view.V.K[5].m.matrix.elements]")
    await press("[data-g='spil']"); await page.wait_for_function("document.querySelector('#lbTid').textContent === 'Skilt ad'", timeout=60000); await page.wait_for_timeout(900); await shot("4-skilt")
    f1 = await page.evaluate("[...window.__lab.view.V.K[5].m.matrix.elements]"); assert f0 != f1
    ud = await page.evaluate("""() => { const v = window.__lab.view.V, s = v.s, A = v.A; let n = 0; const B = s.komp.map((k, i) => [k.lo.map((x, j) => x + A.offset[i][j]), k.hi.map((x, j) => x + A.offset[i][j])]); return [A.laast.length, A.offset.filter((o) => Math.hypot(...o) > 1).length, s.komp.length]; }"""); assert ud[0] == 0 and ud[1] == ud[2] - 1, ud
    await page.locator("[data-tid]").evaluate("(e) => { e.value = 0.5; e.dispatchEvent(new Event('input', { bubbles: true })); }"); assert "Trin" in await page.inner_text("#lbInfo")
    await press("[data-g='spil']"); await page.wait_for_function("['Samlet', 'Skilt ad'].includes(document.querySelector('#lbTid').textContent)", timeout=60000)
    await page.locator("[data-tid]").evaluate("(e) => { e.value = 0; e.dispatchEvent(new Event('input', { bubbles: true })); }")
    await press("[data-g='holo']"); await press("[data-g='snit']"); await page.wait_for_timeout(500); await shot("5-cad-snit"); assert await page.evaluate("window.__lab.view.V.holo") is False
    await press("[data-g='koer']"); await page.wait_for_timeout(400); assert await page.evaluate("window.__lab.view.V.vinkel") > 0; await press("[data-g='koer']")
    for _ in range(3): await press("[data-g='snit']")
    await press("[data-g='maal']"); b = await page.locator("#lb3d canvas").bounding_box()
    for dx in (-0.12, 0.1): await (page.touchscreen.tap if touch else page.mouse.click)(b["x"] + b["width"] * (0.5 + dx), b["y"] + b["height"] * 0.5); await page.wait_for_timeout(150)
    assert await page.evaluate("window.__lab.view.V.punkter.length") == 2; await press("[data-g='maal']"); await press("[data-g='maal']")
    # 3 – ret
    await press("[data-g='fane'][data-v='param']"); i = page.locator(".lb-panel [data-p='i']"); await i.fill("5"); await i.press("Tab"); await page.wait_for_function("document.querySelector('.lb-navn').textContent.includes('rev. B')"); assert (await akt())["nu"]["i"] == 5
    await page.fill("[data-form='ret'] input", "udveksling 3 og indsatshærdede tandhjul"); await page.press("[data-form='ret'] input", "Enter"); await page.wait_for_function("document.querySelector('.lb-navn').textContent.includes('rev. C')"); q = await akt(); assert q["nu"]["i"] == 3 and q["nu"]["hjul"] == "18crnimo" and not ai, q["nu"]
    await press("[data-g='fortryd']"); await klar(); assert (await akt())["nu"]["i"] == 5
    await page.evaluate("document.querySelector('.lb-panel details').open = true"); m = page.locator(".lb-panel [data-p='m']"); await m.fill("0.5"); await m.press("Tab"); await page.wait_for_timeout(500); assert (await akt())["nu"]["m"] == 0
    await page.fill("[data-form='ret'] input", "der kommer mange slag"); await page.press("[data-form='ret'] input", "Enter"); await page.wait_for_function("document.querySelector('.lb-svar')?.textContent.includes('Stødfaktoren')", timeout=30000); assert (await akt())["nu"]["KA"] == 1.5 and ai == ["ret"]
    # 4 – tegninger, beregning, simulering, dele
    await sek("tegninger")
    for t in ["samling", "snit", "eksploderet", "del-aksel1", "del-hjul2"]:
        await page.select_option("[data-tegn]", t); await page.wait_for_selector(f"#lbArk[data-klar='{t}'] svg", timeout=60000); assert await page.locator("#lbArk svg path").count() >= 2; await shot(f"6-{t}")
    await sek("beregning"); assert await page.locator(".lb-calc").count() >= 9; assert await page.locator(".lb-calc.nej").count() == 0; await page.evaluate("document.querySelector('.lb-calc:nth-child(2) details').open = true"); await shot("7-beregning")
    await sek("simulering"); assert await page.locator(".lb-sim polyline").count() >= 3; await shot("8-simulering")
    await sek("dele"); assert await page.locator(".lb-tabel tbody tr").count() >= 12; assert "Læg" in await page.inner_text(".lb-saml"); assert "Kan ikke samles" not in await page.inner_text(".lb-saml"); await shot("9-dele")
    await sek("leder"); await page.wait_for_selector(".lb-trin .ok"); assert await page.locator(".lb-trin .nej").count() == 0, await page.inner_text(".lb-trin")
    await page.fill("[data-form='spec'] input", "Hvad er det svageste punkt?"); await page.press("[data-form='spec'] input", "Enter"); await page.wait_for_function("document.querySelector('.lb-chat')?.textContent.includes('fladetrykket')", timeout=30000); assert "Tandhjul – fladetryk" in ai[-1] and "Find aldrig selv på" in ai[-1]; await shot("10-leder")
    # 5 – filer
    await sek("filer"); n, d = await hent("[data-g='step']"); assert n.endswith(".step") and d.startswith(b"ISO-10303-21") and d.count(b"MANIFOLD_SOLID_BREP") > 20 and d.count(b"NEXT_ASSEMBLY_USAGE") > 30
    n, d = await hent("[data-g='pdf']"); assert d.startswith(b"%PDF") and len(d) > 20000
    n, d = await hent("[data-g='zip']"); z = zipfile.ZipFile(io.BytesIO(d)); assert z.testzip() is None; N = z.namelist(); assert all(any(x.endswith(e) for x in N) for e in (".step", ".glb", ".stl", ".obj", ".pdf", ".dxf", ".svg", ".xlsx", ".csv", ".json", ".txt")), N; await shot("11-filer")
    pf = pathlib.Path("/tmp/lab-projekt.json"); pf.write_bytes(z.read("kilde/projekt.json"))
    # 6 – status, projektfil, materialer, regnelab, fri konstruktion
    await sek("projekt"); await page.select_option("[data-form='status'] select", "godkendt"); await press("[data-form='status'] button"); await page.wait_for_timeout(300); assert (await akt())["status"] == "foreloebig"
    await page.fill("[data-form='status'] input", "Ing. Prøve"); await press("[data-form='status'] button"); await page.wait_for_timeout(300); assert (await akt())["status"] == "godkendt"; await shot("12-projekt")
    await sek("oversigt"); await page.set_input_files("[data-fil]", str(pf)); await klar(); q = await akt(); assert q["status"] == "foreloebig" and q["nu"]["KA"] == 1.5 and len(q["ver"]) >= 2, q
    await sek("materialer"); await page.fill("[data-matq]", "træ"); await page.wait_for_timeout(200); assert await page.locator(".lb-mat").count() == 4; await shot("13-materialer")
    await sek("regnelab"); await page.fill("[data-calc='kabel'] [data-c='L']", "100"); await page.wait_for_timeout(200); assert "Ikke opfyldt" in await page.inner_text("[data-calc='kabel']"); await shot("14-regnelab")
    await sek("oversigt"); await page.fill("[data-form='nyt'] input", "en havebænk til to personer"); await page.press("[data-form='nyt'] input", "Enter"); await klar(); q = await akt(); assert "se" in ai and q["viden"]["ligner"] == 82 and "82 %" in await page.inner_text(".lb-panel"); t = await page.text_content(".lb-panel"); assert "Næste skridt" in t and "Tåler to voksne" in t and "Rund kanterne" in t, t; assert await page.evaluate("window.__lab.B.s.regn.length") == 1 and await page.evaluate("window.__lab.B.s.regn[0].ok") is True; assert [f["vaerdi"] for f in q["viden"]["fakta"]] == ["45 cm"] and "eksempel.dk" in await page.inner_text(".lb-panel"), q.get("viden"); assert q["type"] == "fri" and len(q["nu"]["model"]["dele"]) == 2 and await page.get_attribute("#lb3d", "data-dele") == "3", q; await shot("15-fri")
    for t, k in [("Lav et gitterspær med 9 m spænd og 30 graders hældning", "spaer"), ("Konstruer en løftebuk til 800 kg, 3 m bred og 2,8 m høj", "loeftebuk"), ("Design et kabinet på 140 x 90 x 50 mm", "kabinet"), ("byg en stålbjælke IPE240 på 5 m, egenlast 2 kN/m og nyttelast 5 kN/m", "bjaelke")]:
        await page.evaluate("window.__go('chat')"); await page.wait_for_selector("#input"); await page.fill("#input", t); await page.press("#input", "Enter"); await klar(); q = await akt(); assert q["type"] == k, (t, q["type"]); await shot(f"16-{k}"); await sek("tegninger"); await page.wait_for_selector("#lbArk svg", timeout=60000)
    await sek("oversigt"); 
    try: await page.wait_for_function("document.querySelectorAll('.lb-liste li').length === 7", timeout=30000, polling=250)
    except Exception: raise AssertionError(await page.evaluate("import('./core.js').then(({ state }) => ({ side: document.querySelector('#labRod')?.dataset.side, fane: document.body.dataset.tab, li: document.querySelectorAll('.lb-liste li').length, p: state.lab.map((x) => [x.nr, x.type, x.beskrivelse, x.createdAt]) }))"))
    await page.wait_for_selector("#lbHero[data-klar='1'] canvas", timeout=60000); y0 = await page.evaluate("window.__lab.view.V.yaw"); await page.wait_for_timeout(500); assert await page.evaluate("window.__lab.view.V.yaw") != y0
    await page.wait_for_function("document.querySelectorAll('.lb-mini img').length >= 12", timeout=90000); await shot("17-oversigt"); await page.evaluate("scrollTo(0, 700)"); await shot("18-oversigt-2"); await page.evaluate("scrollTo(0, 0)")
    # 7 – egen afdeling: Jarvis' egen top og bundlinje er væk, og Labs har sin egen del i menuen
    assert not await page.locator(".top").is_visible() and not await page.locator("#tabs").is_visible() and await page.locator(".lb-dock").is_visible() == touch
    if touch: await press("[data-dock='Alt']"); await shot("19-alt"); await press("[data-dock='Ny']"); await page.wait_for_selector(".lb-skab"); await shot("20-ny")
    else: await sek("ny")
    # 8 – skyder: modellen bygges om, mens man trækker; én revision, når den slippes
    await press("[data-g='skabelon'][data-v='konsol']"); await page.fill("[data-form='mangler'] [data-p='F']", "800"); await press("[data-form='mangler'] .prim"); await klar(); await shot("21-konsol")
    v0 = await page.evaluate("[window.__lab.view.V.s.masse, document.querySelector('#lbLive').textContent]"); sk = page.locator("[data-pl='t']")
    await sk.evaluate("(e) => { e.value = 20; e.dispatchEvent(new Event('input', { bubbles: true })); }"); await page.wait_for_function("(m) => window.__lab.view.V.s.masse > m * 1.2", arg=v0[0]); assert (await akt())["nu"]["t"] == 15 and await page.inner_text("#lbLive") != v0[1]
    await sk.evaluate("(e) => e.dispatchEvent(new Event('change', { bubbles: true }))"); q = await akt(); assert q["nu"]["t"] == 20 and len(q["ver"]) == 2, q
    await press("[data-g='fortryd']"); await klar(); assert (await akt())["nu"]["t"] == 15
    # 9 – 3D-styrke i baggrunden, tryk på en flade, farvekort
    await sek("styrke"); await klar(); assert await page.locator(".lb-chip").count() == 2; await shot("22-styrke")
    b = await page.locator("#lb3d canvas").bounding_box(); await (page.touchscreen.tap if touch else page.mouse.click)(b["x"] + b["width"] * 0.5, b["y"] + b["height"] * 0.42); await page.wait_for_timeout(300); assert await page.locator(".lb-chip").count() in (1, 2, 3)
    await sek("beregning"); await page.evaluate("import('./lab-styrke.js').then((s) => s.nulstil())"); await sek("styrke"); await klar(); await press("[data-g='st-koer']"); await page.wait_for_selector(".lb-calc", timeout=240000); r = await page.evaluate("import('./lab-styrke.js').then((s) => { const R = s._styrke.S.res; return [R.maksU, R.maksS, R.elementer]; })"); assert 0.6 < r[0] < 0.95 and 36 < r[1] < 65, r; await shot("23-farvekort")
    await press("[data-g='st-vis'][data-v='flyt']"); await press("[data-g='st-liv']"); await page.wait_for_timeout(500); assert await page.evaluate("window.__lab.view.V.F.uk.value") != await page.evaluate("new Promise((r) => setTimeout(() => r(window.__lab.view.V.F.uk.value), 300))"); await press("[data-g='st-liv']")
    # 10 – optimering: en lettere eller lovlig udgave, som bliver en revision
    await sek("optimer"); await press("[data-g='op-koer']"); await page.wait_for_selector(".lb-punkt", timeout=240000); await shot("24-optimering"); await press("[data-g='op-brug'][data-v='0']"); await klar(); q = await akt(); assert len(q["ver"]) == 2 and await page.locator(".lb-vaerst.ok").count() == 1, q
    for t in ["planetgear", "flange"]: await sek("ny"); await press(f"[data-g='skabelon'][data-v='{t}']"); await press("[data-form='mangler'] .prim"); await klar(); await shot(f"25-{t}")
    await sek("oversigt"); await press("[data-g='ud']:visible"); await page.wait_for_function("document.body.dataset.tab === 'home'"); assert await page.locator(".top").is_visible(); await page.evaluate("document.querySelector(\"#tabs [data-tab=menu]\").click()"); await page.wait_for_selector("#sheet [data-tool='labstyrke']"); await page.evaluate("document.querySelector('#sheet [data-tool=lab]').closest('.sheet-grid').previousElementSibling.scrollIntoView()"); await shot("26-menu"); await press("#sheet [data-tool='labopt']"); await page.wait_for_selector("[data-g='op-koer'], .lb-tom")
    # 10b – Jarvis slår selv op: udstødning til en bestemt bil, og en fri ting med viden og kilder
    await sek("ny"); await page.fill("[data-form='nyt'] input", "udstødning til BMW E46 330i"); await page.press("[data-form='nyt'] input", "Enter"); await page.wait_for_selector("[data-form='mangler']"); await page.wait_for_selector(".lb-spm .lb-fakta a", timeout=30000); assert await page.input_value("[data-form='mangler'] [data-p='Vd']") == "2979" and await page.input_value("[data-form='mangler'] [data-p='cyl']") == "6"; await shot("25-opslag")
    await press("[data-form='mangler'] .prim"); await klar(); q = await akt(); assert q["type"] == "udstoedning" and q["nu"]["Vd"] == 2979 and q["viden"]["fakta"], q; await shot("25-udstoedning"); await press("[data-g='fane'][data-v='viden']"); assert "eksempel.dk" in await page.inner_text(".lb-panel")
    await sek("tegninger"); await page.select_option("[data-tegn]", index=1); await page.wait_for_selector("#lbArk svg", timeout=60000); await shot("25-udst-tegning")
    await sek("ny"); await page.fill("[data-form='nyt'] input", "udstødning til en V8 på 5,0 l"); await page.press("[data-form='nyt'] input", "Enter"); await klar(); q = await akt(); assert q["type"] == "udstoedning" and q["nu"]["cyl"] == 8 and str(q["nu"]["raekker"]) == "2", q["nu"]; await page.wait_for_timeout(900); await shot("25-v8")
    # 10c – biblioteket: bænken er gemt, og næste gang bygges den uden AI. Den kan også hentes og glemmes
    n = len(ai); await sek("ny"); assert await page.locator("[data-g='bib']").count() >= 2; await shot("25-bibliotek"); await page.fill("[data-form='nyt'] input", "en havebænk"); await page.press("[data-form='nyt'] input", "Enter"); await klar(); q = await akt(); assert q["type"] == "fri" and len(ai) == n and q["viden"]["fakta"], (ai[n:], q)
    await page.evaluate("window.__go('chat')"); await page.wait_for_selector("#input"); await page.fill("#input", "byg en havebænk"); await page.press("#input", "Enter"); await klar(); assert len(ai) == n and (await akt())["navn"] == "Havebænk"
    await sek("bibliotek"); await page.wait_for_selector("[data-g='bib-slet']"); b0 = await page.locator("[data-g='bib-slet']").count(); await shot("25-bibliotek-side"); await page.evaluate("window.confirm = () => true"); await press("[data-g='bib-slet']"); await page.wait_for_function("(n) => document.querySelectorAll(\"[data-g='bib-slet']\").length === n", arg=b0 - 1)
    # 10c2 – et forslag udføres med ét tryk og bliver en revision
    await sek("oversigt"); await press("[data-g='aabn']"); await klar(); await press("[data-g='fane'][data-v='viden']"); v0 = len((await akt())["ver"]); n = len(ai); await press("[data-g='forslag'][data-v='0']"); await page.wait_for_function("() => !document.querySelector('.lb-byg')", timeout=60000); await klar(); q = await akt(); assert ai[n:] in ([], ["friret"]) and len(q["ver"]) == v0 + 1, (ai[n:], len(q["ver"]), v0)
    # 10c3 – prøvestand, valg med ét tryk, og Jarvis lærer en regel i chatten og bruger den
    await press("[data-g='fane'][data-v='viden']"); side = await page.inner_text(".lb-side"); assert "Prøvestand" in side and "gange lasten" in side, side[:600]; assert await page.locator("[data-g='lettere'],[data-g='maalret']").count() == 1
    n = len(ai); v0 = len((await akt())["ver"]); await press("[data-g='spoerg'][data-v='0:1']"); await page.wait_for_function("() => document.querySelector('[data-g=spoerg][data-v=\"0:1\"]')?.getAttribute('aria-pressed') === 'true'", timeout=30000); assert ai[n:] == ["friret"], ai[n:]; await shot("10c3-valg")
    if await page.locator("[data-g='last'][aria-pressed]").count():   # belastningsprøven: farver, tekst og den del, der giver efter først
        await press(".lb-vaerk [data-g='last']"); await klar(); await page.wait_for_selector("[data-last]"); B1 = await page.evaluate("Object.values(window.__lab.view.V.B)"); await page.evaluate("() => { const r = document.querySelector('[data-last]'); r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })); }"); B2 = await page.evaluate("Object.values(window.__lab.view.V.B)"); i = await page.inner_text("#lbInfo"); o = await page.inner_text("#lbLast"); assert B1 and B1 != B2 and "× last" in o, (B1, B2, o); assert "giver efter ved" in i or "hårdest belastet" in i, i; await page.wait_for_timeout(300); await shot("10d-last"); await press(".lb-vaerk [data-g='last']"); await klar(); assert await page.evaluate("window.__lab.view.V.B") is None; await press("[data-g='fane'][data-v='viden']")
    else: assert False, "Belast mangler"
    svag = await page.get_attribute("[data-g='svagest3d']", "data-v"); await press("[data-g='svagest3d']"); await page.wait_for_selector("#lbStyrke [data-st='del']", timeout=60000); valgt = await page.evaluate("() => { const e = document.querySelector('#lbStyrke [data-st=del]'); return e.selectedOptions[0].textContent; }"); assert svag in valgt, (svag, valgt); await shot("10c3-svagest"); await sek("model"); await klar()
    await page.evaluate("async () => { const M = await import('/lab-makker.js'); await M.send('husk at alt skal kunne skilles ad'); }"); L1 = await page.evaluate("async () => (await import('/core.js')).state.labLaert.map((x) => [x.slags, x.tekst])"); assert ["regel", "Alt skal kunne skilles ad"] in L1, L1; await sek("bibliotek"); t = await page.inner_text(".lb-laert"); assert "Alt skal kunne skilles ad" in t, t; await page.locator(".lb-laert").scroll_into_view_if_needed(); await shot("10c4-laert"); await page.locator("[data-g='glem']").first.click(); await page.wait_for_timeout(200); assert "Alt skal kunne skilles ad" not in await page.inner_text(".lb-laert")
    # 10d – en stor ting bygges modul for modul, og rotoren drejer
    n = len(ai); await sek("ny"); await page.fill("[data-form='nyt'] input", "en vindmølle til haven"); await page.press("[data-form='nyt'] input", "Enter"); await klar(); q = await akt(); assert ai[n:].count("modul") >= 2 and q["viden"]["moduler"] == ["Tårn", "Rotor"], (ai[n:], q["viden"]); assert await page.get_attribute("#lb3d", "data-dele") == "7"
    m0 = await page.evaluate("[...window.__lab.view.V.K[4].m.matrix.elements]"); await press("[data-g='koer']"); await page.wait_for_timeout(700); assert m0 != await page.evaluate("[...window.__lab.view.V.K[4].m.matrix.elements]"); await shot("25-moelle"); await press("[data-g='koer']")
    # 11 – skitse til 3D: tegn omrids, hul og lomme med fingeren; det umulige gemmes ikke
    await page.evaluate("window.__go('labskitse')"); await page.wait_for_selector("#lbLille[data-klar='1'] canvas", timeout=60000); q = await akt(); assert q["type"] == "skitse" and len(q["nu"]["model"]["former"]) == 4, q; await shot("27-skitse")
    await press("[data-g='sk-ryd']"); b = await page.locator("#lbTegn").bounding_box(); cx, cy = b["x"] + b["width"] / 2, b["y"] + b["height"] * 0.56
    async def traek(x0, y0, x1, y1): await page.evaluate("""([x0, y0, x1, y1]) => { const s = document.querySelector('#lbTegn'), f = (t, x, y) => s.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 7, bubbles: true, isPrimary: true })); s.setPointerCapture = () => {}; f('pointerdown', x0, y0); for (let i = 1; i <= 6; i++) f('pointermove', x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6); f('pointerup', x1, y1); }""", [x0, y0, x1, y1])
    r0 = len((await akt())["ver"]); 
    for x, y in [(-110, 60), (110, 60), (110, 0), (30, 0), (30, -60), (-110, -60), (-110, 60)]: await traek(cx + x, cy + y, cx + x, cy + y)
    q = await akt(); assert len(q["ver"]) == r0 + 1 and len(q["nu"]["model"]["former"]) == 1 and len(q["nu"]["model"]["former"][0]["P"]) == 6, q["nu"]["model"]
    m0 = await page.evaluate("window.__lab.B.s.masse"); await press("[data-g='sk-tool'][data-v='cirkel']"); await traek(cx - 60, cy + 25, cx - 45, cy + 25); q = await akt(); assert len(q["nu"]["model"]["former"]) == 2 and await page.evaluate("window.__lab.B.s.masse") < m0, q["nu"]["model"]
    await press("[data-g='sk-tool'][data-v='rekt']"); await traek(cx + 40, cy + 15, cx + 85, cy + 45); m = page.locator("[data-sk='m']"); await m.fill("4"); await m.press("Tab"); q = await akt(); assert q["nu"]["model"]["former"][2]["m"] == 4 and q["nu"]["model"]["former"][2]["t"] == "rekt"; await shot("28-tegnet")
    n = len(q["ver"]); await traek(cx - 60, cy + 25, cx - 110, cy + 25); f = await page.inner_text("#lbInfo")
    assert "kanten" in f and len((await akt())["ver"]) == n, f; await shot("29-fejl"); await traek(cx - 110, cy + 25, cx - 60, cy + 25); assert "kanten" not in await page.inner_text("#lbInfo")
    await press(".lb-lille"); await klar(); await shot("30-skitse-3d"); await sek("tegninger"); await page.wait_for_selector("#lbArk svg", timeout=60000); await sek("styrke"); await klar()
    await sek("ny")
    smaa = await page.evaluate("[...document.querySelectorAll('.lab button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height < 38 && !e.closest('.lb-kube') && !e.matches('.lb-greb'); }).map((e) => e.textContent.slice(0, 30))"); assert not smaa, smaa
    assert not errors, errors
    print("ok", name); await browser.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        for n, w, h, t in [("computer", 1366, 860, False), ("ipad", 834, 1194, True), ("telefon", 390, 844, True)]:
            if len(sys.argv) < 3 or sys.argv[2] == n: await run(p, n, {"width": w, "height": h}, t)

asyncio.run(main())
import bygselv_ui   # byg selv i træ kører i samme job
asyncio.run(bygselv_ui.main())
