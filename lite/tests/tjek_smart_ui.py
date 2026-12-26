"""Browsertest: Firmatjek tænker selv. Svaret "1-2-3 rent" på Jarvis' spørgsmål skal sendes MED værktøjerne,
Jarvis kører company_check, finder selv firmaet (anden stavemåde) og viser tillidsscore + næste skridt.
Svindeltjek: faresignaler fundet uden AI. Falsk AI og falsk CVR-opslag – ingen netværk.
Kør:  python lite/tests/tjek_smart_ui.py [mappe-til-skærmbilleder]"""
import asyncio, json, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"

def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"

async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix == ".js" else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})

async def send(page, text):
    # vent til Jarvis er færdig med forrige svar, og send så som brugeren
    for _ in range(100):
        if await page.evaluate("!document.querySelector('#composer')?.classList.contains('sending') && !document.querySelector('.msg.streaming, .typing')"): break
        await page.wait_for_timeout(150)
    await page.evaluate("(t) => { const i = document.querySelector('#input'); i.value = t; i.dispatchEvent(new Event('input')); document.querySelector('#composer').requestSubmit(); }", text)

async def run(b, name, vp):
    ctx = await b.new_context(viewport=vp, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")  # login-skærmen springes over
    page = await ctx.new_page()
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    seen = {"chat": [], "cvr": []}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        msgs = body.get("messages") or []
        sysm = "\n".join(m.get("content", "") for m in msgs if m.get("role") == "system")
        last = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "user"), "")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if "Sammenfat" in sysm or "memories" in sysm or body.get("json") and "svindel" not in sysm.lower() and "Hjælp mig med" not in last and "1-2-3" not in last:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        seen["chat"].append({"last": last, "tools": "company_check" in sysm, "scam": "scam_check" in sysm})
        if "vurdere, om en besked" in sysm:   # svindeltjekkets egen AI (svarer for mildt – koden skal hæve risikoen)
            return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps({"risiko": "lav", "kort": "Ser ok ud.", "tegn": [], "ok": [], "goer": [], "anmeld": []})}]))
        if last.startswith("Hjælp mig med: Firmatjek"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Hvad er firmaets navn eller CVR-nummer?"}]))
        if "1-2-3 rent" in last:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Jeg tjekker firmaet.\n```json\n{"tool":"company_check","navn":"1-2-3 rent"}\n```'}]))
        if "postnord" in last.lower():
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Jeg tjekker beskeden.\n```json\n{"tool":"scam_check","tekst":' + json.dumps(last) + '}\n```'}]))
        return await route.fulfill(status=200, headers=h, body=sse([{"text": "OK"}]))

    async def cvrapi(route):
        u = route.request.url; seen["cvr"].append(u)
        if "search=123rent" in u or "search=1-2-3%20rent%20ApS" in u:
            return await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps(
                {"vat": 35123456, "name": "1-2-3 Rent ApS", "address": "Industrivej 4", "zipcode": "8800", "city": "Viborg", "startdate": "01/02 - 2013", "companycode": 80,
                 "companydesc": "Anpartsselskab", "industrydesc": "Udlejning af maskiner", "employees": "10-19", "phone": "12345678", "email": "info@123rent.dk", "owners": [{"name": "Ole Olsen"}]}))
        return await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"error": "NOT_FOUND"}))

    await page.route("**/*", lambda r: r.abort() if not (r.request.url.startswith(BASE) or "/api/chat" in r.request.url or "cvrapi.dk" in r.request.url) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("https://cvrapi.dk/**", cvrapi)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab=chat]", state="attached", timeout=90000); await page.wait_for_timeout(1500)
    await page.evaluate("import('./core.js').then(({state, save}) => { state.settings.agent = 'konstruktor'; save('settings'); })")
    # Mere → Firmatjek (guidet)
    await page.evaluate("import('./app.js').then((m) => m.go('more'))"); await page.wait_for_timeout(400)
    await page.evaluate("document.querySelector('[data-tool=firmatjek]').click()")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Hvad er firmaets navn')", timeout=15000)
    assert await page.evaluate("import('./core.js').then(({state}) => state.settings.agent)") == "personal", "jura/tjek svarer som personlig assistent"
    assert "🏢 Firmatjek" in await page.evaluate("document.querySelector('#chat').textContent"), "kort visning med firmaikon"
    await send(page, "1-2-3 rent")
    try: await page.wait_for_selector(".tjek-score", timeout=60000)
    except Exception:
        print("FEJL-VIS", await page.evaluate("""(() => { let e = document.querySelector('.tjek-score'), out = []; while (e && out.length < 12) { const cs = getComputedStyle(e); out.push(e.tagName + '.' + e.className + ' ' + cs.display + '/' + cs.visibility + '/' + e.getBoundingClientRect().height); e = e.parentElement; } return out.join(' < '); })()"""))
        print("FEJL-DOM", await page.evaluate("[document.querySelectorAll('.jura-card').length, document.querySelector('.jura-card').outerHTML.slice(0,1500)]"))
        print("FEJL – samtalen:", await page.evaluate("import('./core.js').then(({state}) => JSON.stringify(state.conversations[0].messages.map((m) => [m.role, String(m.content).slice(0, 160), m.error || ''])))"), seen, errs)
        raise
    ans = [c for c in seen["chat"] if "1-2-3 rent" in c["last"]]
    assert ans and ans[0]["tools"], f"svaret skal sendes med værktøjerne: {seen['chat']}"
    txt = await page.inner_text(".tjek-score")
    assert "Tillid" in txt and "/100" in txt, txt
    await page.evaluate("document.querySelectorAll('.tjek-rapport details').forEach((d) => d.open = true)")
    card = await page.inner_text(".jura-card")
    assert "1-2-3 Rent ApS" in card and "35123456" in card and "Ole Olsen" in card, card
    assert any("search=123rent" in u or "1-2-3%20rent%20ApS" in u for u in seen["cvr"]), seen["cvr"]
    assert await page.locator(".tjek-next .chip").count() >= 2
    if SHOTS: await page.locator(".jura-card").last.screenshot(path=str(SHOTS / f"firmatjek-{name}.png"))
    # Svindeltjek: AI siger "lav", men Jarvis ser selv faresignalerne
    await send(page, "Er det her svindel? Din pakke er tilbageholdt hos postnord. Betal toldgebyr inden for 24 timer: https://postnord-dk.top/betal")
    await page.wait_for_selector(".tjek-sig", timeout=60000)
    sc = await page.locator(".jura-card").last.inner_text()
    assert "Høj risiko" in sc or "Vær forsigtig" in sc, sc
    assert "ligner postnord.dk" in sc, sc
    if SHOTS: await page.locator(".jura-card").last.screenshot(path=str(SHOTS / f"svindeltjek-{name}.png"))
    assert not errs, errs
    print(f"{name}: OK")
    await ctx.close()

async def run_server(b, name, vp):
    """Som på René's telefon: cvrapi.dk svarer ikke fra telefonen (kvote/netværk). Jarvis skal så bruge serveren,
    websøgningen (firmanavn med ApS, Trustpilot-score) og finde firmaet alligevel."""
    ctx = await b.new_context(viewport=vp, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    seen = {"intel": [], "search": []}
    J = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*"}

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        msgs = body.get("messages") or []
        last = next((m.get("content", "") for m in reversed(msgs) if m.get("role") == "user"), "")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if last.startswith("Hjælp mig med: Firmatjek"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": "Hvad er firmaets navn eller CVR-nummer?"}]))
        if last.strip() == "1-2-3 rent":
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Jeg tjekker firmaet.\n```json\n{"tool":"company_check","navn":"1-2-3 rent"}\n```'}]))
        if last.startswith("Overvåg firmaet"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Det gør jeg.\n```json\n{"tool":"company_watch","cvr":"29876543","navn":"1-2-3 Rent ApS"}\n```'}]))
        if "gls-levering" in last:
            return await route.fulfill(status=200, headers=h, body=sse([{"text": 'Jeg tjekker.\n```json\n{"tool":"scam_check","tekst":"Din pakke venter","url":"https://gls-levering.shop/betal"}\n```'}]))
        sysm = "\n".join(m.get("content", "") for m in msgs if m.get("role") == "system")
        if "due diligence" in sysm:
            seen.setdefault("dom", []).append(msgs[-1].get("content", ""))
            return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps({"konklusion": "Et etableret rengøringsfirma med overskud og god soliditet – trygt at handle med.", "dom": "trygt", "laver": "Erhvervsrengøring i Silkeborg", "styrker": ["Overskud tre år i træk", "Trustpilot 4,7/5"], "svagheder": ["Faldende bruttofortjeneste i 2024"], "raad": ["Aftal fast pris skriftligt", "Betal efter udført arbejde"]}, ensure_ascii=False)}]))
        if "vurdere, om en besked" in sysm:
            seen.setdefault("scamsys", []).append(sysm)
            return await route.fulfill(status=200, headers=h, body=sse([{"text": json.dumps({"risiko": "middel", "kort": "Usikker.", "tegn": [], "ok": [], "goer": [], "anmeld": []})}]))
        return await route.fulfill(status=200, headers=h, body=sse([{"text": "- Rengøringsfirma i Silkeborg.\nSamlet: godt omdømme."}]))

    async def backend(route):
        u = route.request.url
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers=J, body="")
        if "/api/intel/search" in u:
            q = json.loads(route.request.post_data or "{}").get("query", ""); seen["intel"].append(q)
            res = [{"provider": "cvr", "title": "1-2-3 Rent ApS (CVR 29876543)", "snippet": "Anpartsselskab · Rengøring · Vestergade 1, 8600 Silkeborg · start 01/03 - 2004",
                    "url": "https://datacvr.virk.dk/enhed/virksomhed/29876543", "meta": {"cvr": 29876543, "owners": ["Hanne Hansen"]}}] if q in ("1-2-3 Rent ApS", "123 rent", "29876543") else []
            return await route.fulfill(status=200, headers=J, body=json.dumps({"results": res}))
        if "/api/legal/firma" in u:
            seen.setdefault("firma", []).append(u)
            return await route.fulfill(status=200, headers=J, body=json.dumps({"cvr": "29876543", "aar": [
                {"aar": "2025", "slut": "2025-12-31", "bruttofortjeneste": 6100000, "resultat": 820000, "egenkapital": 2400000, "aktiver": 5200000, "ansatte": 24, "pdf": "http://regnskaber.virk.dk/x/2025.pdf"},
                {"aar": "2024", "slut": "2024-12-31", "bruttofortjeneste": 5600000, "resultat": 610000, "egenkapital": 1900000, "aktiver": 4800000, "ansatte": 22},
                {"aar": "2023", "slut": "2023-12-31", "bruttofortjeneste": 5900000, "resultat": 540000, "egenkapital": 1500000, "aktiver": 4300000, "ansatte": 21}],
                "analyse": {"flag": [], "plus": ["Overskud de seneste tre år", "Solid økonomi (soliditet 46,2 %)"], "solvens": 46.2, "vaekst": 8.9, "noegle": "bruttofortjeneste"}, "kilde": "Erhvervsstyrelsen"}))
        if "/api/ansog/side" in u:
            seen.setdefault("side", []).append(route.request.post_data)
            return await route.fulfill(status=200, headers=J, body=json.dumps({"url": "https://gls-levering.shop/betal", "title": "GLS – Din pakke venter", "text": "Betal 14,95 kr i gebyr for din pakke. Indtast kortnummer, udløbsdato og CVV.", "emails": []}))
        if "/api/search" in u:
            seen["search"].append(u)
            return await route.fulfill(status=200, headers=J, body=json.dumps({"answer": "", "sources": [
                {"title": "1-2-3 Rent ApS – Erhvervsrengøring i Silkeborg", "url": "https://www.123rent.dk/", "snippet": "Rengøring siden 2004"},
                {"title": "1-2-3 Rent anmeldelser | Trustpilot", "url": "https://dk.trustpilot.com/review/123rent.dk", "snippet": "TrustScore 4,7 af 5 · 86 anmeldelser"}]}))
        return await route.fulfill(status=200, headers=J, body="{}")

    async def cvrapi(route):
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"error": "QUOTA_EXCEEDED"}))

    await page.route("**/*", lambda r: r.abort() if not (r.request.url.startswith(BASE) or "/api/" in r.request.url or "cvrapi.dk" in r.request.url) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(lambda u: "/api/" in u and not u.startswith(BASE) and "/api/chat" not in u, backend)
    await page.route("**/api/chat", chat)
    await page.route("https://cvrapi.dk/**", cvrapi)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab=chat]", state="attached", timeout=90000); await page.wait_for_timeout(1500)
    await page.evaluate("import('./app.js').then((m) => m.go('more'))"); await page.wait_for_timeout(300)
    await page.evaluate("document.querySelector('[data-tool=firmatjek]').click()")
    await page.wait_for_function("(document.querySelector('#chat')?.textContent || '').includes('Hvad er firmaets navn')", timeout=15000)
    await send(page, "1-2-3 rent")
    await page.wait_for_selector(".tjek-score", state="attached", timeout=90000)
    card = await page.locator(".jura-card").last.inner_text()
    assert "29876543" in card, card
    assert "6,1 mio. kr" in card and "Overskud de seneste tre år" in card, card
    assert "Trygt at handle med" in card and "Betal efter udført arbejde" in card, card
    assert await page.locator(".tjek-rapport .tjek-econ").count() == 1
    if SHOTS: await page.locator(".jura-card").last.screenshot(path=str(SHOTS / f"firmarapport-{name}.png"))
    assert seen.get("firma") and "29876543" in seen["firma"][0], "årsrapporterne hentes via serveren"
    assert seen.get("dom") and "Årsrapporter" in seen["dom"][0], "vurderingen bygger på regnskabstallene"
    await page.evaluate("document.querySelectorAll('.tjek-rapport details').forEach((d) => d.open = true)")
    card = await page.locator(".jura-card").last.inner_text()
    assert "4,7/5" in card and "123rent.dk" in card and "Hanne Hansen" in card, card
    assert seen["intel"], "serveren blev brugt, da cvrapi.dk ikke svarede"
    if SHOTS: await page.locator(".jura-card").last.screenshot(path=str(SHOTS / f"firmatjek-server-{name}.png"))
    # Tryk "Overvåg" → Jarvis overvåger firmaet
    await page.evaluate("[...document.querySelectorAll('.tjek-next .chip')].find((b) => b.textContent.startsWith('Overvåg')).click()")
    for _ in range(100):
        n = await page.evaluate("import('./core.js').then(({state}) => (state.settings.firmaWatch || []).length)")
        if n: break
        await page.wait_for_timeout(200)
    assert n == 1, "firmaet overvåges"
    # Svindeltjek af et link: Jarvis henter selv siden og ser, at den beder om kortoplysninger
    await send(page, "Er det her ægte? Din pakke venter: https://gls-levering.shop/betal")
    await page.wait_for_selector(".tjek-sig", state="attached", timeout=90000)
    sc = await page.locator(".jura-card").last.inner_text()
    assert "kortoplysninger" in sc and "Høj risiko" in sc, sc
    assert seen.get("side"), "siden blev hentet via serveren"
    if SHOTS: await page.locator(".jura-card").last.screenshot(path=str(SHOTS / f"svindel-side-{name}.png"))
    assert not errs, errs
    print(f"{name} (via server): OK")
    await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(b, "mobil", {"width": 390, "height": 844})
        await run(b, "computer", {"width": 1366, "height": 900})
        await run_server(b, "mobil", {"width": 390, "height": 844})
        await b.close()

asyncio.run(main())
