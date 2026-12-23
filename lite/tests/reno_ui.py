"""Browsertest: handlingsplanen for renovering.
1) "Send til Jarvis"-bogmærket på en Facebook Marketplace-søgning (#bolig=…) gemmer annoncerne og spørger chatten.
2) Bolig-siden har knappen Handlingsplan og er ikke bredere end skærmen.
3) Planen (reno_plan) vises uden vandret scroll på telefon og computer, med links og billigste fund.

Kør:  python lite/tests/reno_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, mimetypes, pathlib, sys, urllib.parse
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
FB = """https://www.facebook.com/marketplace/viborg/search?query=vinduer
Marketplace
1.200 kr
1.800 kr
Dannebrogsvindue 3-lag 120x120
Viborg, DK
2.500 kr
Rullestillads 6 m alu
Herning, DK
18.000 kr
Køkken komplet med hvidevarer
Silkeborg, DK
""" + "\n".join(f"{100 + i} kr\nDiverse ting nummer {i}\nAarhus, DK" for i in range(180))   # lang side (som en rigtig søgning)


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block", accept_downloads=True)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    await ctx.add_init_script("addEventListener('jarvis:ask', (e) => (window.__asks ||= []).push(String(e.detail)));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: None if "sandboxed" in str(e) else errors.append(str(e) + "\n" + (getattr(e, "stack", None) or "")))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback())
    await page.route(BASE + "**", serve)

    # 1) Bogmærket: hele siden ligger i #bolig= (intet i forespørgslen til serveren)
    sent = []
    page.on("request", lambda r: sent.append(r.url) if r.is_navigation_request() else None)
    await page.goto(BASE + "index.html#bolig=" + urllib.parse.quote(FB[:15000], safe=""))
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    assert all("bolig=" not in u.split("#")[0] for u in sent), "annonceteksten må ikke sendes til serveren"
    await page.wait_for_function("document.body.dataset.tab === 'chat'", timeout=30000)
    fund = await page.evaluate("import('./core.js').then((m) => m.state.settings.bolig?.fund || [])")
    assert len(fund) >= 100, len(fund)
    assert fund[0]["titel"] == "Dannebrogsvindue 3-lag 120x120" and fund[0]["pris"] == 1200 and fund[0]["kilde"] == "Facebook Marketplace", fund[0]
    assert "bolig=" not in await page.evaluate("location.href"), "adressen skal ryddes"
    await page.wait_for_function("(window.__asks || []).some((t) => t.includes('annoncer fra Facebook Marketplace'))", timeout=30000)

    # 2) Bolig-siden
    await page.evaluate("import('./app.js').then((m) => m.go('bolig'))")
    await page.wait_for_selector("[data-blm=case]", timeout=30000)
    await page.click("[data-blm=case]")
    await page.wait_for_selector("#blPlan", timeout=30000)
    await page.wait_for_timeout(300)
    w = await page.evaluate("document.documentElement.scrollWidth")
    assert w <= viewport["width"] + 1, f"Bolig-siden er {w} px bred"
    assert "Marketplace" in await page.text_content(".bl-send")
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"bolig-{name}.png"), full_page=True)

    # 3) Planen fra chat-værktøjet, vist i en chat-boble-bredde
    html = await page.evaluate("""import('./chat-actions.js').then(async (C) => {
      const { state } = await import('./core.js');
      state.settings.bolig.case = { adresse: 'Vestergade 12, 8800 Viborg', boligareal: 128, opfoert: 1972, energimaerke: 'E', koebspris: 1895000 };
      const r = await C.runControl({ tool: 'reno_plan' }, { isConnected: () => false });
      const v = document.querySelector('#view'); v.innerHTML = r.html; v.querySelectorAll('details').forEach((d) => d.open = true);
      return { ok: r.ok, text: r.text, reno: state.settings.bolig.case.renovering };
    })""")
    assert html["ok"] and html["reno"] > 50000, html
    assert "billige annoncer" in html["text"], html["text"]
    w = await page.evaluate("document.documentElement.scrollWidth")
    assert w <= viewport["width"] + 1, f"Planen er {w} px bred"
    over = await page.evaluate("[...document.querySelectorAll('.rp-card *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length")
    assert over == 0, f"{over} elementer stikker ud over skærmen"
    assert await page.locator(".rp-fund li li").count() >= 3
    # Ret planen direkte på kortet: fravælg badet, ret antal vinduer, skift til håndværkere – købscasen følger med
    reno0 = html["reno"]
    await page.uncheck('[data-rp-work="bad"]')
    await page.wait_for_selector('.rp-off [data-rp-work="bad"]')
    reno1 = await page.evaluate("import('./core.js').then((m) => m.state.settings.bolig.case.renovering)")
    assert reno1 < reno0, (reno0, reno1)
    await page.evaluate("document.querySelector('details[data-rp-id=vinduer]').open = true")
    await page.fill('[data-rp-qty="vinduer"]', "6"); await page.press('[data-rp-qty="vinduer"]', "Tab")
    await page.wait_for_function("document.querySelector('[data-rp-qty=\"vinduer\"]')?.value === '6' && document.querySelector('.rp-card').textContent.includes(\"Jarvis' skøn\")")
    assert await page.evaluate("document.querySelector('details[data-rp-id=vinduer]').open"), "åbne afsnit skal blive åbne"
    await page.click('[data-rp-selv="0"]')
    await page.wait_for_selector('[data-rp-selv="0"][aria-selected="true"]')
    st = await page.evaluate("import('./core.js').then((m) => { const b = m.state.settings.bolig; return { reno: b.case.renovering, std: b.case.standard, gemt: b.planer['vestergade 12, 8800 viborg'], mode: b.renoMode }; })")
    assert st["reno"] > reno1 and st["gemt"]["fravalg"] == ["bad"] and st["gemt"]["maengder"] == {"vinduer": 6} and st["mode"] == "haandvaerker" and st["std"] > 1, st
    async with page.expect_download() as dl:
        await page.click("[data-rp-csv]")
    csv = pathlib.Path(await (await dl.value).path()).read_text(encoding="utf-8-sig")
    assert csv.startswith('"Arbejde"') and "Vindue" in csv and "Fliser" not in csv, csv[:200]
    w = await page.evaluate("document.documentElement.scrollWidth")
    assert w <= viewport["width"] + 1, f"Planen er {w} px bred efter rettelser"
    await page.click("[data-rp-reset]")
    await page.wait_for_selector('[data-rp-work="bad"]:checked')
    assert await page.locator(".rp-links a[href*='facebook.com/marketplace']").count() > 10
    if SHOTS:
        await page.screenshot(path=str(SHOTS / f"reno-{name}.png"), full_page=True)
    assert not errors, errors
    await browser.close()
    print(f"OK {name}")


async def skift_side(p):
    """Man må skifte side, lige efter man har spurgt: spørgsmålet må ikke gå tabt."""
    browser = await p.chromium.launch(); ctx = await browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page(); errors = []
    page.on("pageerror", lambda e: None if "sandboxed" in str(e) else errors.append(str(e)))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) else r.fallback()); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000); await page.wait_for_timeout(1500)
    moved = await page.evaluate("""async () => { const A = await import('./app.js');
      return Promise.race([new Promise((r) => setTimeout(() => r(false), 15000)), new Promise((done) => {
        const mo = new MutationObserver(() => { if ([...document.querySelectorAll('.msg.user')].some((m) => m.textContent.includes('tagrende'))) { mo.disconnect(); A.go('bolig'); done(true); } });
        mo.observe(document.body, { childList: true, subtree: true, characterData: true });
        dispatchEvent(new CustomEvent('jarvis:ask', { detail: 'Hvad koster en tagrende i zink pr. meter?' }));
      })]); }""")
    await page.wait_for_timeout(2500)
    gemt = await page.evaluate("import('./core.js').then((m) => m.state.conversations.some((c) => c.messages.some((x) => x.role === 'user' && x.content.includes('tagrende'))))")
    assert moved and gemt and not errors, ("spørgsmålet gik tabt", moved, gemt, errors)
    await browser.close(); print("OK skift side")


async def main():
    async with async_playwright() as p:
        await skift_side(p)
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 800})

if __name__ == "__main__":
    asyncio.run(main())
