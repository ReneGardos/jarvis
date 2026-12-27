"""Browsertest: forretningsmotoren i den almindelige chat, på telefon og computer. Falsk AI, falsk søgning, intet netværk.
Idéer → ændret budget → udvikl nr. 1 → hvad hvis → graf, skydere og periode → krigsrum → genindlæsning og fortsæt.
Kør:  python lite/tests/forretningsmotor_ui.py [mappe-til-skærmbilleder]"""
import asyncio, json, mimetypes, os, pathlib, re, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
H = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
KRIT = ["efterspoergsel", "problem", "konkurrence", "indtjening", "enkelhed", "hurtig", "teknik", "skalering", "automatisering", "regler"]
KILDER = [{"title": "Tagrenderens: priser i Danmark", "url": "https://priser.dk/tagrender", "snippet": "Rens af tagrender koster typisk 1.200 kr pr. gang. Tagrens Midt tager 995 kr for et parcelhus. En annonce koster 180 kr pr. ny kunde.", "verification": "single"},
          {"title": "Husejernes vaner", "url": "https://hus.dk/vaner", "snippet": "Rens af tagrender koster i snit 1.200 kr, og hver tredje husejer glemmer det.", "verification": "single", "published": "2026-05-01"}]


def ai(body):
    m = body.get("messages") or []
    s, b = m[0].get("content", "") if m else "", m[-1].get("content", "") if m else ""
    if "Arbejdsgang: " in b: return {"navn": "Velkomst", "formaal": "Nye kunder får en mail.", "start": "webhook", "trin": [{"type": "mail", "navn": "Send velkomst", "til": "{email}", "emne": "Velkommen", "tekst": "Hej {navn}"}]}
    if '"ideer":[' in b:
        def ide(navn, pris, n, tekst): return {"navn": navn, "beskrivelse": tekst, "kunde": "Husejere i Midtjylland", "problem": "De glemmer det", "model": "abonnement", "indtaegt": "249 kr pr. måned", "startpris": pris, "foerste_skridt": "Ring til ti husejere", "risiko": "Vejret", "point": {k: n for k in KRIT}, "fund": [{"tekst": "Rens af tagrender koster 1.200 kr", "kilde": [1, 2], "citat": "Rens af tagrender koster"}]}
        return {"ideer": [ide("Tagrenderens på abonnement", 7000, 8, "Fast rens to gange om året, så ejeren ikke skal huske det."), ide("Vinterklar have", 9000, 6, "Haven gøres klar til vinter for en fast pris."), ide("Mobil bilpleje til firmaer", 45000, 7, "Biler gøres rene på firmaets egen parkeringsplads.")]}
    if '"svar":"Ja|' in b: return {"svar": "Ja", "begrundelse": "Prisen passer med markedet, men efterspørgslen er ikke bevist.", "betingelser": ["Ti husejere skal betale forud"], "alternativer": ["Sælg det gennem ejendomsmæglere"], "skridt": ["Ring til ti husejere"]}
    if "som kunder køber mere af" in s: return {"emner": [{"navn": "Tagrenderens", "opslag": "tagrende", "hvorfor": "Flere glemmer det, og skaderne er dyre.", "kunde": "Husejere", "tekst": "Tagrens Midt tager 995 kr", "kilde": [1, 2, 3], "citat": "Tagrens Midt tager 995 kr"}, {"navn": "Havearbejde på abonnement", "opslag": "have", "hvorfor": "Travle familier køber sig til tid.", "kunde": "Børnefamilier"}]}
    if "Du lukker huller" in s: return {"paastande": [{"tekst": "Tagrens Midt tager 995 kr", "kilde": [1, 2, 3], "citat": "Tagrens Midt tager 995 kr"}], "tal": [{"felt": f, "tal": 180 if f == "cac" else 995, "kilde": n, "citat": "En annonce koster 180 kr pr. ny kunde" if f == "cac" else "Tagrens Midt tager 995 kr"} for n in (1, 2, 3) for f in ("cac", "vareforbrug_pct", "faste_md")], "risici": [{"tekst": "For lille marked", "type": "marked", "alvor": 3, "sands": 3}], "mangler": ["Hvor mange der stopper"]}
    if '"holdning"' in b: return {"holdning": "imod" if "Risikoansvarlig" in s else "for", "vurdering": "Det kan lade sig gøre med en lille start.", "paastande": [{"tekst": "Tagrens Midt tager 995 kr", "kilde": [1], "citat": "Tagrens Midt tager 995 kr"}], "antagelser": ["Folk vil have en fast aftale"], "risici": [{"tekst": "Fald fra stige", "type": "drift", "alvor": 5, "sands": 3, "modtraek": "Brug udstyr fra jorden"}], "mangler": ["Hvor mange der siger ja"], "alternativ": "Start med erhverv"}
    if "Trin: " in b:
        form = json.loads(re.sub(r":0-9|1-5", ":1", b[b.index("Form: ") + 6:]))
        ud = {k: (["Første punkt", "Andet punkt"] if isinstance(v, list) else "En kort og klar sætning.") for k, v in form.items() if k not in ("paastande", "konkurrenter", "antagelser", "milepaele", "risici", "model", "beslutning")}
        if "antagelser" in form: ud |= {"model": "abonnement", "antagelser": {"pris": 249, "nye_kunder_md": 8, "vaekst_pct_md": 3, "churn_pct_md": 2, "vareforbrug_pct": 15, "cac": 250, "marketing_fast_md": 1000, "loen_md": 0, "faste_md": 2500, "startinvestering": 7000}}
        if "konkurrenter" in form: ud |= {"konkurrenter": [{"navn": "Tagrens Midt", "pris": "995 kr", "styrker": "Kendt", "svagheder": "Ingen fast aftale"}, {"navn": "Findes Ikke ApS"}], "paastande": [{"tekst": "Rens koster 1.200 kr", "kilde": [1, 2], "citat": "Rens af tagrender koster"}]}
        if "milepaele" in form: ud |= {"milepaele": [{"tekst": "Ti betalende kunder", "uge": 4}]}
        return ud | {"risici": [{"tekst": "Regnvejr aflyser arbejdet", "type": "drift", "alvor": 3, "sands": 4, "modtraek": "Hold en dag fri om ugen"}], "beslutning": "Start i Viborg"}
    return None


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix == ".js" else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})


async def run(b, name, vp):
    ctx = await b.new_context(viewport=vp, service_workers="block", has_touch=name == "telefon")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page(); errs = []; page.on("pageerror", lambda e: errs.append(str(e))); kald = {"ai": 0, "soeg": 0}

    async def chat(route):
        r = ai(json.loads(route.request.post_data or "{}")); kald["ai"] += r is not None
        await route.fulfill(status=200, headers=H, body="data: " + json.dumps({"text": json.dumps(r) if r else '{"memories":[]}'}) + "\n\ndata: [DONE]\n\n")

    async def server(route):
        u = route.request.url; ud = {}
        if "/api/testsider" in u:
            m = route.request.method; kald["side"] = kald.get("side", []) + [(m, route.request.post_data or "")]
            return await route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}, body=json.dumps({"id": "abcdefghjkmn", "url": "https://jarvis.test/t/abcdefghjkmn", "besoeg": 400, "tilmeldte": 40, "mails": ["anna@eksempel.dk"], "ok": True}))
        if "/api/intel/search" in u: kald["soeg"] += 1; ud = {"results": [{"provider": "ted", "title": "Danmark – Rengøring af skoler", "url": "https://ted.europa.eu/da/notice/-/detail/2-2026", "meta": {"buyer": "Viborg Kommune", "deadline": "2999-02-01"}}] if '"ted"' in (route.request.post_data or "") else KILDER}
        elif "/api/sync" in u: return await route.abort()
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*"}, body=json.dumps(ud))

    await page.route("**/*", lambda r: r.abort() if not (r.request.url.startswith(BASE) or "/api/" in r.request.url) else r.fallback())
    await page.route("**/api/**", server); await page.route("**/api/chat", chat); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab=chat]", state="attached", timeout=90000); await page.wait_for_timeout(1500)
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#composer")

    async def send(t):
        await page.wait_for_function("!document.querySelector('#composer')?.classList.contains('sending')", timeout=60000)
        await page.evaluate("(t) => { const i = document.querySelector('#input'); i.value = t; i.dispatchEvent(new Event('input')); document.querySelector('#composer').requestSubmit(); }", t)

    async def kort(n):   # vent på kort nr. n i samtalen
        await page.wait_for_function("(n) => document.querySelectorAll('#chat .ec.bz').length >= n", arg=n, timeout=60000); return page.locator("#chat .ec.bz").nth(n - 1)

    async def foto(k, navn):
        if SHOTS: await k.scroll_into_view_if_needed(); await k.screenshot(path=str(SHOTS / f"{navn}-{name}.png"))

    async def bredde(hvor): assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"siden er for bred: {hvor}"

    await send("Find en forretning, jeg kan starte for 10.000 kr"); k = await kort(1); t = await k.inner_text()
    assert "Tagrenderens på abonnement" in t and "Koster mere at starte" in t and "2 kilder" in t, t
    assert t.index("Tagrenderens") < t.index("Mobil bilpleje"), "for dyre idéer står sidst"; await k.locator("details").first.evaluate("d => d.open = true"); assert "Bekræftet" in await k.inner_text(), await k.inner_text(); await foto(k, "1-ideer"); await bredde("idéer")
    foer = kald["ai"]; await send("Sammenlign de første tre idéer"); k = await kort(2); await foto(k, "2-sammenlign"); await bredde("sammenligning"); assert kald["ai"] == foer, "sammenligning bruger ikke AI"
    await send("Udvikl idé nummer 1"); k = await kort(3); t = await k.inner_text(); assert "4 af 9 trin" in t and "kvalitetskontrol" in t.lower(), t
    await page.wait_for_timeout(600); await k.locator("summary", has_text="Undersøgelse").click(); t = await k.inner_text(); assert "Tagrens Midt" in t and "Findes Ikke" not in t, t; await foto(k, "3-projekt"); await bredde("projekt")
    foer = kald["ai"]; await send("Beregn budgettet over 36 måneder"); k = await kort(4); t = await k.inner_text(); assert "Penge i kassen" in t and "Forsigtig" in t and "det betyder mest" in t.lower(), t; await foto(k, "4-budget"); await bredde("budget"); assert kald["ai"] == foer, "budgettet bruger ikke AI"
    svg = k.locator(".bz-graf svg"); await svg.evaluate("e => e.scrollIntoView({ block: 'center', behavior: 'instant' })"); await page.wait_for_timeout(400); bb = await svg.bounding_box(); assert await page.evaluate("([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-bzgraf]')", [bb['x'] + bb['width'] * .6, bb['y'] + 60]), 'grafen er dækket'; await page.mouse.move(bb["x"] + bb["width"] * .6, bb["y"] + 60); await page.wait_for_function("document.querySelector('.bz-tip').textContent.startsWith('Måned')", timeout=8000)
    await k.locator("summary", has_text="Prøv dig frem").click(); gl = await k.locator(".ec-kpis .big b").inner_text(); await k.locator("[data-bzk=pris]").evaluate("i => { i.value = 500; i.dispatchEvent(new Event('input', { bubbles: true })); }"); await page.wait_for_function("(g) => { const x = document.querySelectorAll('#chat .ec.bz')[3].querySelector('.ec-kpis .big b'); return x && x.textContent !== g; }", arg=gl, timeout=8000)
    assert "+" in await k.locator(".ec-kpis .big small").inner_text(); await foto(k, "5-skydere"); await k.locator("[data-bz=gem]").click(); await page.wait_for_function("import('./core.js').then(({ state }) => state.biz.find((x) => x.slags === 'projekt').antagelser.pris === 500)", timeout=8000)
    await page.locator("#chat .ec.bz").nth(3).locator("[data-bz='md:60']").click(); await page.wait_for_function("document.querySelectorAll('#chat .ec.bz')[3].textContent.includes('60 måneder')", timeout=8000)
    await send("Hvad hvis prisen falder med 20 %?"); k = await kort(5); t = await k.inner_text(); assert "500 → 400" in t and "Brug ændringen" in t, t; await foto(k, "6-hvadhvis")
    await send("Krigsrum: Skal vi gå videre med Tagrenderens på abonnement?"); k = await kort(6); t = await k.inner_text(); assert "uenige" in t and "Ja, hvis" in t and "Risikoansvarlig" in t, t; await foto(k, "7-krigsrum"); await bredde("krigsrum")
    await page.wait_for_timeout(700); await page.reload(); await page.wait_for_selector("[data-tab=chat]", state="attached", timeout=90000); await page.wait_for_timeout(1500); await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#composer")
    n = await page.locator("#chat .ec.bz").count(); await send("Fortsæt projektet"); k = await kort(n + 1); assert "7 af 9 trin" in await k.inner_text(), await k.inner_text()
    # Tale: samme opgave sagt højt lægger kortet i samtalen én gang og giver tekst til oplæsning
    await page.wait_for_timeout(800); foer = kald["ai"]; t = await page.evaluate("import('./app.js').then((m) => m.stemmeForretning('Regn med moms i kassen'))"); assert "Moms i kassen: 25 %" in t and "Gemt" in t, t
    n = await page.evaluate("import('./core.js').then(({ state }) => state.biz.find((x) => x.slags === 'projekt').ver.length)"); await page.evaluate("import('./app.js').then((m) => { m.go('home'); m.go('chat'); })"); await page.wait_for_timeout(1500)
    assert "Moms i kassen" in await page.locator("#chat .ec.bz").last.locator("..").inner_text() or "moms" in (await page.locator("#chat").inner_text()).lower(); assert n == await page.evaluate("import('./core.js').then(({ state }) => state.biz.find((x) => x.slags === 'projekt').ver.length)"), "chatten kørte den igen"; assert kald["ai"] == foer
    assert "tryk Udfør" in await page.evaluate("import('./app.js').then((m) => m.stemmeForretning('Slet forretningsprojektet Tagrenderens på abonnement'))"); assert await page.evaluate("import('./core.js').then(({ state }) => state.biz.some((x) => x.slags === 'projekt'))"), "sletning må ikke ske med stemmen alene"
    # Udbud og n8n-forløb: kortene vises, og filen kan hentes
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#composer"); n = await page.locator("#chat .ec.bz").count(); await send("Find offentlige udbud om rengøring"); k = await kort(n + 1); assert "Viborg Kommune" in await k.inner_text(), await k.inner_text(); await foto(k, "8-udbud"); await bredde("udbud")
    await send("Lav et n8n-forløb, der sender en velkomstmail til nye kunder"); k = await kort(n + 2); assert "Hent filen til n8n" in await k.inner_text(); await foto(k, "9-n8n")
    async with page.expect_download() as d: await k.locator("[data-bz^='n8n:']").click()
    f = json.loads(pathlib.Path(await (await d.value).path()).read_text()); assert f["active"] is False and len(f["nodes"]) == 3, f
    # Opfølgning: budgettet mod Firma, hold øje med udbud, og en milepæl over tiden i "Venter på dig" – alt uden AI
    foer = kald["ai"]; await page.evaluate("""import('./core.js').then(({ state, save }) => { const d = new Date(), m = (k) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k, 5)).toISOString().slice(0, 10), b = (state.business ||= {}), f = b.companies?.[0]?.id || 'main';
      b.companies ||= [{ id: f, navn: 'Rent Glas' }]; b.invoices = [3, 2, 1, 0].map((k) => ({ id: 'i' + k, nr: 10 + k, firma: f, dato: m(k), status: 'betalt', linjer: [{ tekst: 'x', antal: 1, pris: 3000 + k * 500 }] })); b.expenses = [{ id: 'e1', firma: f, dato: m(1), tekst: 'Sæbe', beloeb: 1250, moms: 250 }]; save('business');
      const p = state.biz.find((x) => x.slags === 'projekt'); p.milepaele = [{ id: 'm1', tekst: 'Første ti kunder', dato: '2026-01-10', klar: false }]; save('biz'); })""")
    n = await page.locator("#chat .ec.bz").count(); await send("Hvordan går det i forhold til budgettet?"); k = await kort(n + 1); t = await k.inner_text(); assert "Budget mod virkelighed" in t and "3 hele måneder" in t and "12.000 kr" in t and "ikke slut" in t, t; await foto(k, "10-mod-budget"); await bredde("mod budget")
    await send("Hold øje med udbud om rengøring"); k = await kort(n + 2); assert "Viborg Kommune" in await k.inner_text()
    await page.evaluate("import('./core.js').then(({ state, save }) => { const v = state.settings.bizVagt[0]; v.nye = [{ titel: 'Rengøring af skoler', url: 'https://ted.europa.eu/1', koeber: 'Viborg Kommune', frist: '2999-01-01' }]; save('settings'); })")
    t = await page.evaluate("import('./waiting.js').then(async (W) => (await W.waitingTool({}, {})).html)"); assert "nyt udbud om rengøring" in t and "Første ti kunder" in t, t
    await send("Vis nye udbud om rengøring"); k = await kort(n + 3); assert "Rengøring af skoler" in await k.inner_text(); await send("Milepælen første ti kunder er nået"); k = await kort(n + 4); assert "✓ Første ti kunder" in await k.inner_text(), await k.inner_text(); assert kald["ai"] == foer, "opfølgning bruger ikke AI"
    # Luk hullerne: målrettet søgning, tal med citat, som først sættes ind ved et tryk. Og alle data kan hentes som fil
    await send("Luk hullerne i analysen"); k = await kort(n + 5); t = await k.inner_text(); assert "Huller i analysen" in t and "Tagrens Midt tager 995 kr" in t and "Mangler stadig" in t.replace("MANGLER STADIG", "Mangler stadig"), t; await foto(k, "12-huller"); await bredde("huller")
    assert await k.locator("[data-bz^='tal:']").count() == 1, "kun tallet, der hører til feltet, må foreslås"
    tal = k.locator("[data-bz^='tal:']").first; await tal.click(); await page.wait_for_function("[...document.querySelectorAll('#chat [data-bz^=\"tal:\"]')].some((b) => b.disabled && b.textContent === 'Sat ind')", timeout=8000)
    await send("Hvad er det vigtigste i mine forretningsprojekter?"); k = await kort(n + 6); assert "Det vigtigste nu" in await k.inner_text(); await foto(k, "14-naeste"); await bredde("næste")
    await send("Hent alle mine forretningsdata"); k = await kort(n + 7); await foto(k, "13-data")
    async with page.expect_download() as d: await k.locator("[data-bz=data]").click()
    f = json.loads(pathlib.Path(await (await d.value).path()).read_text()); assert any(x["slags"] == "projekt" for x in f["biz"]), list(f)
    # Trin 5: kom i gang, test hos kunder med felter, markedsradar
    await send("Hjælp mig i gang med en forretning"); k = await kort(n + 8); assert await k.locator(".bz-vk").count() >= 5; await foto(k, "15-start"); await bredde("start"); foer = kald["ai"]
    await k.locator(".bz-vk", has_text="Test min egen idé").click(); await page.wait_for_function("/Skriv idéen i én sætning/.test(document.querySelector('#chat').textContent)", timeout=15000)
    await send("Test idéen hos kunder: vask af skraldespande på abonnement"); k = await kort(n + 9); assert "Tal med kunder" in await k.inner_text(); await foto(k, "16-test"); await bredde("test")
    f = k.locator("[data-trin=samtaler] input"); await f.nth(0).fill("8"); await f.nth(1).fill("6"); await k.locator("[data-trin=samtaler] [data-bz^='test:']").click(); await page.wait_for_function("[...document.querySelectorAll('#chat .ec.bz')].at(-1).textContent.includes('Næste: vis en side')", timeout=8000); k = page.locator("#chat .ec.bz").last; assert await k.locator("[data-trin=side][open]").count() == 1; await foto(k, "17-test-efter"); assert kald["ai"] == foer, "testen bruger ikke AI"
    # Testsiden på nettet: intet sendes før trykket, tallene kommer ind af sig selv, og lukning kræver to tryk
    sk = page.locator("#chat .ec.bz").last; await sk.locator("[data-bz^='sideform:']").click(); sf = sk.locator(".bz-sideform"); await sf.locator("[data-sf=afsender]").fill("Rent Glas"); await sf.locator("[data-sf=mail]").fill("kontakt@eksempel.dk"); await foto(sk, "19-sideform"); await bredde("sideform"); assert not kald.get("side"), "siden må ikke lægges ud før trykket"
    await sf.locator("[data-bz^='sidelav:']").click(); await page.wait_for_function("document.querySelectorAll('#chat .ec.bz')[document.querySelectorAll('#chat .ec.bz').length - 1].textContent.includes('jarvis.test/t/')", timeout=8000); assert [m for m, _ in kald["side"] if m != "OPTIONS"] == ["POST"], kald["side"]
    sk = page.locator("#chat .ec.bz").last; await sk.locator("[data-bz^='sidetal:']").click(); await page.wait_for_function("document.querySelector('#chat').textContent.includes('Skrevet op (1)')", timeout=8000); sk = page.locator("#chat .ec.bz").last; assert await sk.locator("[data-trin=side] input").first.input_value() == "400"; await foto(sk, "20-side"); await bredde("side"); assert not await page.evaluate("import('./core.js').then(({ state }) => JSON.stringify(state.biz).includes('anna@'))"), "mails må ikke gemmes i projektet"
    await sk.locator("summary", has_text="Skrevet op").click(); await sk.locator("[data-bz^='sideslet:']").click(); await page.wait_for_function("!document.querySelector('#chat').textContent.includes('anna@eksempel.dk')", timeout=8000); assert "anna@eksempel.dk" in [d for m, d in kald["side"] if m == "POST"][-1]
    await sk.locator("[data-bz^='sideluk:']").click(); assert not any(m == "DELETE" for m, _ in kald["side"]); await sk.locator("[data-bz^='sideluk:']").click(); await page.wait_for_function("!document.querySelector('#chat').textContent.includes('jarvis.test/t/')", timeout=8000); assert any(m == "DELETE" for m, _ in kald["side"])
    await page.evaluate("import('./app.js').then((m) => { m.go('home'); m.go('chat'); })"); await page.wait_for_timeout(1200); await send("Hvad boomer i markedet lige nu?"); k = await kort(n + 10); t = await k.inner_text(); assert "Tagrenderens" in t and "Ikke målt" in t, t; await foto(k, "18-radar"); await bredde("radar")
    assert not errs, errs; print(f"{name}: OK ({kald['ai']} AI-kald, {kald['soeg']} søgninger)"); await ctx.close()


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(b, "telefon", {"width": 390, "height": 844}); await run(b, "computer", {"width": 1366, "height": 900}); await b.close()

asyncio.run(main())
