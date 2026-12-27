"""Browsertest: Bolig & marked, Byggesag og Mine ejendomme arbejder sammen om den samme ejendom (telefon + computer).
Case → byggesag → dato, krav, budget → afslut opdaterer ejendommen. Ejendomslinjen følger med, og intet er bredere end skærmen.

Kør:  python lite/tests/ejd_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
DOSSIER = {"adresse": {"adresse": "Elmevej 7, 8800 Viborg", "kommune": "Viborg"}, "byggeret": {"bebygpct": 30, "rest_m2": 96.4}, "matrikel": {"grundareal": 820}, "bygninger": [{"anvendelse_kode": "120", "bolig_m2": 126, "opfoert": 1968}],
           "salg": {"adresse": {"energimaerke": "D", "til_salg": {"pris": 1295000}}, "marked": {"antal": 22, "median_kvm_pris": 15400}}, "plan": {}, "dokumenter": [], "fejl": {}}
SEED = """import('./core.js').then((m) => { const s = m.state;
  s.estates = [{ id: 'e1', navn: 'Skovvej 4', adresse: 'Skovvej 4, 8800 Viborg', type: 'bolig', status: 'ejet', koebspris: 2100000, vaerdi: 2600000, vaerdi_dato: '2026-05-01', boligareal: 130, laan: [{ id: 'l', navn: 'Nykredit', restgaeld: 1600000, rente_pct: 2, ydelse: 7100, frekvens: 'md' }] }];
  s.boligcases = [{ id: 'bc1', adresse: 'Ringvejen 88, 8800 Viborg', status: 'overvejer', created: 1, updatedAt: 1, case: { adresse: 'Ringvejen 88, 8800 Viborg', koebspris: 895000, boligareal: 112, m2pris: 15800, renovering: 240000 }, kilder: {}, last: '' }];
  s.settings.bolig = { adresse: 'Søndermarken 31, 8800 Viborg', case: { adresse: 'Søndermarken 31, 8800 Viborg', koebspris: 1450000, boligareal: 118, m2pris: 17800, tilbyg_m2: 30, renovering: 280000 }, kilder: {}, last: '' };
  s.settings.boligMode = 'case'; ['settings', 'estates', 'boligcases'].forEach((k) => m.save(k)); })"""


async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")})


async def run(p, navn, vp):
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport=vp, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    await ctx.add_init_script("window.__toasts=[];new MutationObserver(()=>{const t=document.querySelector('#toast')?.textContent;if(t&&window.__toasts.at(-1)!==t)window.__toasts.push(t)}).observe(document,{subtree:true,childList:true,characterData:true})")
    page = await ctx.new_page()
    fejl, dialoger = [], []
    page.on("pageerror", lambda e: None if "sandboxed" in str(e) else fejl.append(str(e)))
    page.on("dialog", lambda d: (dialoger.append(d.message), asyncio.ensure_future(d.accept())))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/property/dossier**", lambda r: r.fulfill(status=200, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json"}, body=json.dumps(DOSSIER)))
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    await page.wait_for_timeout(800)
    await page.evaluate(SEED)
    st = lambda js: page.evaluate("import('./core.js').then((m) => { const s = m.state; return " + js + "; })")  # noqa: E731

    async def bred(hvor):
        await page.wait_for_function("!document.querySelector('.vt-enter')", timeout=15000)
        w = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]")
        assert w[0] <= w[1] + 1, f"{hvor} er {w[0]} px bred"
        if SHOTS:
            await page.screenshot(path=str(SHOTS / f"ejd-{navn}-{hvor}.png"), full_page=True)

    # 0) Ejendomscenteret: overblik, det vigtigste nu og penge; et tryk åbner den rigtige side
    await page.evaluate("import('./app.js').then((m) => m.go('ejendomscenter'))")
    await page.wait_for_selector(".ce-kort", timeout=30000)
    assert await page.locator(".ce-kort").count() == 3 and "1,00 mio" in await page.inner_text(".ce-stor strong")
    assert "Drop tilbygningen" in await page.inner_text(".ce-vigtig")
    foer_md = await page.inner_text(".ce-mdet > b")
    await page.evaluate("(() => { const i = document.querySelector('[data-ce-skrub]'); i.value = 3; i.dispatchEvent(new Event('input', { bubbles: true })); })()"); assert await page.inner_text(".ce-mdet > b") != foer_md
    await page.click('[data-ce-koeb]:has-text("Ringvejen 88")'); await page.fill("[data-ce-kap]", "2.000.000"); await page.keyboard.press("Tab")
    await page.wait_for_function("document.querySelector('[data-ce-penge]').innerText.includes('Pengene rækker')")
    assert "Nyt køb" in await page.inner_text(".ce-mdet") and await page.locator(".ce-mdr span").count() == 15
    await page.click('[data-ce-koeb]:has-text("Ringvejen 88")')
    await bred("center")
    await page.click('.ce-kort:has-text("Ringvejen 88")')
    await page.wait_for_function("document.body.dataset.tab === 'bolig' && document.querySelector('.bc-hoved h2')?.textContent === 'Ringvejen 88'")
    await page.click('.bc-k:has-text("Søndermarken 31")'); await page.wait_for_function("document.querySelector('.bc-hoved h2')?.textContent === 'Søndermarken 31'")

    # 0a) Én adresse → tal fra offentlige data → færdig case. Skriver man navnet igen, åbnes den i stedet for at blive lavet to gange
    await page.evaluate("import('./app.js').then((m) => m.go('ejendomscenter'))"); await page.wait_for_selector("#ceSoeg")
    await page.fill("#ceSoeg", "Elmevej 7, 8800 Viborg"); await page.keyboard.press("Enter"); await page.wait_for_selector(".ce-fund dl")
    assert "820 m²" in await page.inner_text(".ce-fund") and "1.295.000 kr" in await page.inner_text(".ce-fund")
    await bred("fund")
    await page.click('[data-ce-vaelg="bolig"]'); await page.wait_for_function("document.querySelector('.bc-hoved h2')?.textContent === 'Elmevej 7' && document.querySelector('.bc-stor')")
    c = await st("s.boligcases.find((x) => x.adresse.startsWith('Elmevej')).case"); assert c["boligareal"] == 126 and c["m2pris"] == 15400 and c["renovering"] > 100000 and c["tilbyg_m2"] == 0, c
    await page.click(".bc-sam summary"); assert await page.locator(".bc-sam thead th").count() == 4; await bred("sammenlign")
    await page.click("[data-bc-bank]"); await page.wait_for_selector("#docOverlay"); assert await st("s.settings.docs?.length || (s.docs || []).length || 1")
    await page.evaluate("document.querySelector('#docOverlay').remove(); document.body.classList.remove('doc-open')")
    assert await page.input_value("[data-bc=tilbyg_m2]") == "0"
    await page.click('.ejd-chip:has-text("Søndermarken 31")'); await page.wait_for_function("document.querySelector('.bc-hoved h2')?.textContent === 'Søndermarken 31'")
    await page.evaluate("import('./core.js').then((m) => { m.state.boligcases = m.state.boligcases.filter((x) => !x.adresse.startsWith('Elmevej')); m.save('boligcases'); })")

    # 0b) Jarvis' plan: lægges ind med ét tryk, når målet på 15 % og kan fortrydes
    foer = await page.inner_text(".bc-stor"); await page.click(".ejp > .btn")
    await page.wait_for_function("(t) => document.querySelector('.bc-stor').textContent !== t", arg=foer)
    assert await st("[s.settings.bolig.case.tilbyg_m2, s.settings.bolig.case.koebspris < 1450000]") == [0, True] and "God case" in await page.inner_text(".bc-hero")
    assert await page.locator(".ejd-hus .til").count() == 0      # tilbygningen forsvinder også fra tegningen
    await page.click("[data-bc-nulstil]"); await page.wait_for_function("(t) => document.querySelector('.bc-stor').textContent === t", arg=foer)
    assert await st("[s.settings.bolig.case.tilbyg_m2, s.settings.bolig.case.koebspris]") == [30, 1450000]
    await page.fill("[data-pl-leje]", "12.000"); assert "Af egne penge" in await page.inner_text("[data-pl-lejsvar]")

    # 1) Købscase: to cases, skyderne regner med det samme
    await page.evaluate("import('./app.js').then((m) => m.go('bolig'))")
    await page.wait_for_selector(".bc-stor", timeout=30000)
    assert await page.locator(".bc-k").count() == 2 and "Ringvejen 88" in await page.inner_text(".bc-k >> nth=0")
    foer = await page.inner_text(".bc-stor")
    await page.evaluate("(() => { const i = document.querySelector('[data-bc=koebspris]'); i.value = 1100000; i.dispatchEvent(new Event('input', { bubbles: true })); })()")
    assert await page.inner_text(".bc-stor") != foer and "1.100.000" in await page.inner_text('[data-bc-ud="koebspris"]')
    await bred("case")
    await page.click(".bc-k >> nth=0")
    await page.wait_for_function("document.querySelector('.bc-hoved h2')?.textContent === 'Ringvejen 88'")
    assert await st("s.boligcases.find((x) => x.adresse.startsWith('Søndermarken')).case.koebspris") == 1100000      # den forrige case er gemt med det nye tal

    # 2) Valgt ejendom i linjen → ny byggesag på samme adresse
    await page.click('.ejd-chip:has-text("Skovvej 4")')
    await page.wait_for_selector('.ejd-st[data-ejd-st="byggesag"]')
    await page.click('.ejd-st[data-ejd-st="byggesag"]')
    await page.wait_for_selector("[data-bs-ny]", timeout=30000)
    assert (await page.input_value("#bsAdr")).startswith("Skovvej 4")
    await page.select_option("[data-bs-ny] [name=arbejde]", "smaabyg")
    await page.fill("[data-bs-ny] [name=m2]", "40"); await page.fill("[data-bs-ny] [name=sekundaer_m2]", "20")
    assert "Kræver byggetilladelse" in await page.inner_text("[data-bs-ny] [data-bs-svar]")
    await page.select_option("[data-bs-ny] [name=arbejde]", "tilbyg"); await page.fill("[data-bs-ny] [name=m2]", "20")
    await bred("nysag")
    await page.click("[data-bs-ny] .btn:not(.ghost)")
    await page.wait_for_selector(".bs-spor")
    assert await page.inner_text(".bs-hero h2") == "Skovvej 4"

    # 3) Krav, dato, budget
    await page.click('[data-bs-krav="lokalplan"]')
    await page.wait_for_selector('[data-bs-krav="lokalplan"][aria-checked="true"]')
    await page.click('[data-bs-fase="ansoeg"]'); await page.fill('[data-bs-dato="indsendt"]', "2026-12-01"); await page.wait_for_timeout(500)
    assert await page.evaluate("document.activeElement?.dataset.bsDato") == "indsendt"      # datovælgeren må ikke lukkes, mens man vælger
    await page.evaluate("document.activeElement.blur()")
    await page.wait_for_function("document.querySelector('.bs-spor .nu b').textContent === 'Hos kommunen'")
    await bred("sag")
    await page.click('.bs-faner [data-bs-fane="okonomi"]'); await page.click("[data-bs-bstart]")
    await page.wait_for_selector(".bs-bud")
    assert "575.000" in await page.inner_text(".bs-pen >> nth=0") and "400.000" in await page.inner_text(".bs-vaerdi")
    i = page.locator('[data-bs-b$=":brugt"]'); await i.nth(0).click(); await page.keyboard.type("650.000"); await i.nth(1).click(); await page.wait_for_timeout(400)
    assert await page.evaluate("document.activeElement?.dataset.bsB?.endsWith(':brugt')"), "feltet mistede fokus, da siden blev tegnet om"
    await page.keyboard.type("38.500"); await page.click('.bs-faner [data-bs-fane="tid"]')      # trykket må ikke gå tabt, fordi feltet lige er rettet
    await page.wait_for_selector("[data-bs-opg]"); await page.click('.bs-faner [data-bs-fane="okonomi"]')
    assert await st("s.byggesager[0].budget.slice(0, 2).map((x) => x.brugt)") == [650000, 38500]
    await page.wait_for_function("document.querySelector('.bs-pen').innerText.includes('688.500')")
    for firma, pris in (("Holm", "640.000"), ("Lund", "610.000")):
        await page.fill("[data-bs-tilbud] [name=firma]", firma); await page.fill("[data-bs-tilbud] [name=pris]", pris); await page.click("[data-bs-tilbud] .btn"); await page.wait_for_selector(f'.bs-tilbud li:has-text("{firma}")')
    await page.click('.bs-tilbud li:has-text("Lund") [data-bs-tvaelg]'); await page.wait_for_selector('.bs-tilbud li.valgt:has-text("Lund")')
    assert await st("s.byggesager[0].budget[0].budget") == 610000
    await bred("okonomi")
    await page.click('.bs-faner [data-bs-fane="tid"]'); await page.click("[data-bs-opg]")
    assert await st("s.tasks.some((t) => t.title.includes('Kommunens servicemål'))")
    await bred("tid")

    # 4) Mine ejendomme viser sagen, og når den afsluttes, følger ejendommen med
    await page.click('.ejd-st[data-ejd-st="ejendomme"]')
    await page.wait_for_selector(".es-byg [data-es-sag]", timeout=30000)
    await bred("ejendom")
    await page.click(".es-byg [data-es-sag]"); await page.wait_for_selector(".bs-spor")
    await page.click('.bs-faner [data-bs-fane="sag"]'); await page.click(".bs-krop [data-bs-slut]")
    await page.wait_for_function("document.querySelector('.bs-nu.ok')")
    assert any("Boligareal 130 → 150" in d for d in dialoger), dialoger
    assert await st("[s.estates[0].boligareal, s.estates[0].vaerdi, s.byggesager[0].afsluttet]") == [150, 3000000, True]
    assert "innerHTML" not in " ".join(await page.evaluate("window.__toasts")) and not fejl, (fejl, await page.evaluate("window.__toasts"))
    await b.close()
    print("OK", navn)


async def main():
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1366, "height": 900})


asyncio.run(main())
