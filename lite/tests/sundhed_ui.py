"""Browsertest – Health & Performance: Mere → modulet → profil → madplan → dagbog → indkøb → program → live pas → tilskud → forskning → chatten.

Serveren er falsk; testen viser, at siden virker, ikke at PubMed eller AI'en svarer rigtigt. Telefon, iPad og computer.
Kør:  python lite/tests/sundhed_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE, API = "https://jarvis.test/", "https://jarvis-backend-gilt-seven.vercel.app"
SIZES = {"telefon": (390, 844), "ipad": (820, 1180), "computer": (1440, 900)}
V = {"design": "meta", "design_navn": "Meta-analyse", "deltagere": 1863, "studier": 49, "population": "trænede", "periode": "12 uger", "kontrolgruppe": True, "effekt": {"type": "SMD", "value": 0.2, "low": 0.01, "high": 0.39}, "signifikans": "sikker", "relevans": "lille",
     "begraensninger": ["forfatterne efterlyser mere forskning"], "interessekonflikt": "ingen oplyst af forfatterne", "gentaget": "samler 49 studier", "score": 90, "niveau": "staerk", "niveau_navn": "Stærk evidens", "brug": "God grund til at se på planen igen."}
STUDIE = {"id": 1, "titel": "Test study title: a meta-analysis", "url": "https://pubmed.ncbi.nlm.nih.gov/1/", "tidsskrift": "Test Journal", "udgivet": "2026-12-20", "kontrolleret": "2026-12-27", "resume": "Abstract.", "doi": "", "dansk": "Studiet fandt en lille effekt.", "emne": "protein", "vurdering": V}
STATUS = {"overvaag": False, "emner": ["protein"], "sidst_dag": None, "sidst_uge": None, "sidst_maaned": None, "fejl": "", "modtager": False, "sidst_modtaget": None, "detaljer": False, "paamind": True, "sider": [], "alle_emner": [{"id": "protein", "navn": "Protein"}, {"id": "soevn", "navn": "Søvn"}]}


async def run(p, name, size):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={"width": size[0], "height": size[1]}, service_workers="block", has_touch=name != "computer", locale="da-DK", timezone_id="Europe/Copenhagen")
    await ctx.add_init_script("""localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x',name:'R'}));localStorage.setItem('jarvis_device_account','1');localStorage.setItem('jarvis_onboarded','1');""")
    page, errors, kald, status = await ctx.new_page(), [], [], dict(STATUS)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}

    async def serve(route):
        f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
        if not f.is_file():
            return await route.fulfill(status=404, body="")
        await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else mimetypes.guess_type(str(f))[0] or "application/octet-stream"})

    async def api(route):
        r, u = route.request, urlsplit(route.request.url).path
        if r.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        if u.startswith("/api/sync"):
            return await route.abort()
        body = {"items": []}
        if u.startswith("/api/sundhed"):
            kald.append((r.method, u))
            d = json.loads(r.post_data or "{}") if r.method in ("POST", "PUT") else {}
            if u.endswith("/status"):
                status.update(d)
                body = status
            elif u.endswith("/analyse"):
                body = {"status": "ready", "period_days": 7, "coverage": {"sleep_days": 4, "training_sessions": 4, "food_days": 3}, "metrics": {"average_sleep_hours": 5.5, "training_sessions": 4, "average_logged_protein_g": 120}, "observations": [{"id": "training_sleep_overlap", "title": "Træning og søvn bør ses samlet", "detail": "Test observation.", "source": "test", "confidence": "descriptive"}], "message": "Testoverblik."}
            elif u.endswith("/forskning"):
                body = {"q": d["q"], "soegt": "Kreatin", "bred": False, "samlet": "1 af 1 fandt en sikker effekt.", "studier": [STUDIE]}
            elif u.endswith("/feed"):
                body = {"studier": [STUDIE]}
            elif u.endswith("/rapporter"):
                body = {"rapporter": [{"id": 5, "titel": "Ugen til 2026-12-27", "dato": None, "studier": 1}]}
            elif u.endswith("/rapporter/5"):
                body = {"id": 5, "titel": "Ugen", "rapport": "## Ugens forskning\n\n- **Test**", "dato": None, "kilder": [STUDIE]}
            elif u.endswith("/noegle"):
                body = {"sti": "/api/sundhed/ind/1/hemmelig"}
        elif u in ("/api/auth/me", "/api/me"):
            body = {"id": 1, "email": "r@x", "role": "super_admin"}
        elif u in ("/api/jobs", "/api/agent-registry", "/api/custom-agents"):
            body = []
        await route.fulfill(status=200, headers=h, body=json.dumps(body))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, "blob:", "data:")) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)

    async def shot(n):
        await page.wait_for_function("!document.querySelector('.vt-enter')?.getAnimations().length")
        await page.wait_for_timeout(150)
        assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"{name}/{n}: siden kan rulles sidelæns"
        smaa = await page.evaluate("[...document.querySelectorAll('.sh button, .sh label.btn, .sh summary')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height < 27 }).map(e => e.className + ':' + e.textContent.trim().slice(0, 30))")
        assert not smaa, f"{name}/{n}: for små knapper {smaa}"
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"), full_page=True)

    async def side(k):
        await page.evaluate(f"import('./sundhed-ui.js').then(U => U.vis('{k}'))")
        await page.wait_for_function(f"document.querySelector('.sh-nav [data-side={k}][aria-current=page]') || ['overblik', 'profil', 'indstil'].includes('{k}')")

    H = "(await import('./core.js')).state.health"
    js = lambda s: page.evaluate(f"(async () => {s})()")  # noqa: E731

    await page.goto(BASE + "index.html")
    await page.wait_for_selector("#view")
    await page.wait_for_timeout(1200)
    # Mere → Health & Performance står som sit eget modul øverst
    await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
    await page.wait_for_selector("#sheet:not(.hidden) [data-tool=sundhed]")
    assert await page.evaluate("document.querySelector('#sheet .sheet-cat').textContent.trim()") == "Health & Performance"
    await page.wait_for_timeout(400)
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        await page.screenshot(path=str(SHOTS / f"{name}-0-mere.png"))
    await page.click("#sheet [data-tool=sundhed]")
    await page.wait_for_selector("#shRod .sh-kort")
    await page.wait_for_selector("#shIntel")
    await page.wait_for_function("document.querySelector('#shIntel')?.textContent.includes('Testoverblik.')")
    assert await page.locator("#shStart").count() == 1
    await shot("1-start")
    # Profil: forkerte tal afvises, rigtige giver et overblik
    await page.click("[data-do='side:profil']")
    await page.fill("[name=alder]", "33")
    await page.select_option("[name=koen]", "m")
    await page.select_option("[name=maal]", "byg")
    await page.fill("[name=hoejde]", "17")
    await page.click(".sh-gem")
    assert await js(f"!{H}.some(x => x.id === 'profil')")
    await page.fill("[name=hoejde]", "175")
    await page.fill("[name=vaegt]", "70")
    await page.fill("[name=undgaa]", "fisk, hytteost")
    await page.check("[name=ai]")
    await shot("2-profil")
    await page.click(".sh-gem")
    await page.wait_for_selector(".sh-ms")
    assert await page.locator("#shAi").get_by_role("button", name="Spørg Big AI").count() == 1
    assert ("PUT", "/api/sundhed/status") in kald
    # Madplan, skift, indkøb
    await side("madplan")
    await page.click("[data-do=nymadplan]")
    await page.wait_for_selector(".sh-uge")
    assert await page.locator(".sh-uge button").count() == 7
    await page.locator(".sh-main > .sh-ret > summary").first.click()
    foer = await page.locator(".sh-ret summary b").first.inner_text()
    await shot("3-madplan")
    await page.locator("[data-do^=skiftmad]").first.click()
    assert await page.locator(".sh-ret summary b").first.inner_text() != foer
    await page.click("[data-do=nymadplan]")                                # en plan mere er kun et forslag
    await page.wait_for_selector("[data-do='brugplan:kostplan']")
    await page.click("[data-do='brugplan:kostplan']")
    await page.click("[data-do=indkoebny]")
    await page.wait_for_selector(".sh-ind-v")
    await page.locator(".sh-ind-v").first.click()
    assert await js(f"{H}.find(x => x.id === 'indkoeb').varer.some(v => v.ok)")
    await page.click("[data-do=indkoebopg]")
    assert await js("(await import('./core.js')).state.tasks.some(t => t.title.startsWith('Køb ind'))")
    await shot("4-indkoeb")
    # Dagbog
    await side("kost")
    await page.fill("[name=tekst]", "200 g kylling, 80 g ris og en banan")
    await page.click("[data-form=spis] [type=submit]")
    assert await js(f"{H}.filter(x => x.slags === 'mad').length") == 3
    await page.fill("[data-input=soegmad]", "skyr")
    await page.wait_for_selector("#shFund form")
    await page.click("[data-do='vand:500']")
    await page.locator("[data-change^=gram]").first.fill("100")
    await page.locator("[data-change^=gram]").first.press("Tab")
    assert await js(f"{H}.filter(x => x.slags === 'mad').some(x => x.navn === 'Kyllingebryst' && x.g === 100 && Math.round(x.n[1]) === 24)")
    await shot("5-dagbog")
    # Program → live pas → rekord og historik
    await side("traening")
    await page.click("[data-do=nytprogram]")
    await page.wait_for_selector("[data-do^='startpas:p0']", state="attached")
    await shot("6-program")
    await js("{ const D = await import('./sundhed-data.js'), pr = D.hent('program'), o = pr.pas[0].o[0]; D.gem({ id: 't:gl', slags: 'traening', dato: '2026-12-20', navn: 'Før', min: 50, rpe: 7, oevelser: [{ id: o.id, saet: [{ kg: 50, reps: 8, ok: true }] }] }); }")
    await page.locator("[data-do='startpas:p0']").first.evaluate("e => e.click()")
    await page.wait_for_selector(".sh-saet")
    await page.locator("[data-change='sv:0:0:kg']").fill("60")
    await page.locator("[data-change='sv:0:0:kg']").press("Tab")
    await page.locator("[data-change='sv:0:0:reps']").fill("8")
    await page.locator("[data-do='saet:0:0']").click()
    await page.wait_for_selector("#shUr:not([hidden])")
    assert await page.locator("[data-change='sv:0:1:kg']").input_value() == "60"
    await shot("7-pas")
    await page.locator("[data-do=slutpas]").first.click()
    await page.click("[data-do='gempas:7']")
    await page.wait_for_selector("text=Nye rekorder")
    await shot("8-faerdig")
    await page.click("[data-do=slutluk]")
    # Øvelse med figur
    await js("{ const U = await import('./sundhed-ui.js'); U.DO.oevelse(['baenkpres']); }")
    await page.wait_for_selector(".sf")
    await page.wait_for_selector(".sh-motion")
    await shot("9-oevelse")
    await side("kampsport")
    await page.wait_for_selector(".sh-combat-scene")
    await page.click("[data-do='kampmode:mma']")
    await page.wait_for_selector("text=Forsvar mod nedtagning")
    await page.locator("[data-do^=kampvalg]").first.click()
    await page.wait_for_selector(".sh-combat-feedback.good")
    await page.click("[data-do=kampnaeste]")
    await page.wait_for_selector("text=Rejs dig fra gulvet")
    # Krop, søvn, udvikling
    await js("{ const D = await import('./sundhed-data.js'), R = await import('./sundhed-regn.js'); for (const [d, v] of [[24, 70], [17, 70.1], [9, 70], [3, 70.1]]) D.maal('krop', R.plusDage(R.dag(), -d), { vaegt: v }); for (const d of [0, 1, 2]) D.maal('soevn', R.plusDage(R.dag(), -d), { timer: 5.5, energi: 2, traethed: 4 }); }")
    await side("krop")
    await page.wait_for_selector(".sh-graf polyline")
    await shot("10-krop")
    await side("ro")
    await page.wait_for_selector(".sh-ro")
    await shot("11-ro")
    await side("udvikling")
    await page.wait_for_selector("text=Vægten står stille")
    await shot("12-udvikling")
    await page.locator("[data-do^='godkend:justering']").first.click()
    assert await js(f"{H}.find(x => x.id === 'profil').justering") == 150
    # Tilskud
    await side("tilskud")
    for n, d, e in (("PWO med koffein", "300", "mg"), ("Koffeinpiller", "0,2", "g")):
        await page.fill("[data-form=tilskud] [name=navn]", n)
        await page.fill("[data-form=tilskud] [name=dosis]", d)
        await page.select_option("[data-form=tilskud] [name=enhed]", e)
        await page.click("[data-form=tilskud] [type=submit]")
    await page.wait_for_selector("text=For meget koffein")
    await page.fill("[data-form=produkt] [name=tekst]", "Creatine monohydrate 1 g, caffeine 200 mg")
    await page.click("[data-form=produkt] [type=submit]")
    await page.wait_for_selector(".sh-tabel")
    await shot("13-tilskud")
    # Forskning
    await side("forskning")
    await page.wait_for_selector("[data-change=overvaag]")
    await page.fill("[data-form=forsk] [name=q]", "kreatin")
    await page.click("[data-form=forsk] [type=submit]")
    await page.wait_for_selector("text=Resultat: Kreatin")
    await page.locator(".sh-st > summary").first.click()
    await shot("14-forskning")
    await page.click("[data-do='rapport:5']")
    await page.wait_for_selector(".sh-rap")
    # Tilbage går gennem modulets sider
    await page.click("[data-nav=tilbage]")
    await page.wait_for_selector(".sh-nav [data-side=tilskud][aria-current=page]", state="attached")
    # Indstillinger og adresse til Genveje
    await side("indstil")
    await page.click("[data-do=noegle]")
    await page.wait_for_selector("#shAdr input")
    assert "/api/sundhed/ind/1/hemmelig" in await page.input_value("#shAdr input")
    await shot("15-indstillinger")
    # Chatten uden AI
    await page.evaluate("document.dispatchEvent(new CustomEvent('jarvis-ask', { detail: 'Undersøg, om min nuværende kost indeholder nok protein' }))")
    await page.wait_for_selector("text=mangler mindst to dage", timeout=15000)
    await page.evaluate("document.dispatchEvent(new CustomEvent('jarvis-ask', { detail: 'Lav en kostplan til muskelopbygning' }))")
    await page.wait_for_selector(".shk [data-sh='brug:kostplan']", timeout=15000)
    await page.wait_for_timeout(500)
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"{name}-16-chat.png"))
    # Slukkede tal ved spiseforstyrrelse, og fuld sletning
    await js("{ (await import('./sundhed-data.js')).gem({ id: 'profil', saerligt: ['spis'] }); document.dispatchEvent(new CustomEvent('jarvis-go', { detail: 'sundhed' })); }")
    await page.wait_for_selector("#shRod")
    for k in ("overblik", "kost", "madplan", "udvikling", "krop"):
        await side(k)
        txt = await page.inner_text(".sh-main")
        assert "lmsos.dk" in txt and "kcal" not in txt, f"{name}/{k}: viser tal"
    await side("indstil")
    await page.click("[data-do=sletalt]")
    await page.wait_for_function("(async () => (await import('./core.js')).state.health.length === 0)()")
    assert ("DELETE", "/api/sundhed/data") in kald
    assert not errors, f"{name}: {errors}"
    await b.close()
    print("ok", name)


async def main():
    async with async_playwright() as p:
        for n, s in SIZES.items():
            await run(p, n, s)

asyncio.run(main())
