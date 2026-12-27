"""Browsertest: rådgiverne. Et råd-spørgsmål sendes MED tankerne; en nævnt person henter udsagn fra Wikiquote;
fortæller man bare noget, tænker Jarvis stille med. Der er ingen side eller knapper. Falsk AI og falsk Wikiquote – ingen netværk.
Kør:  python lite/tests/raadgivere_ui.py [mappe-til-skærmbilleder]"""
import asyncio, json, mimetypes, os, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
WIKI = "== Quotes ==\n* Price is what you pay; the value of a stock is what you get.\n** Letter to shareholders (2008)\n"

def sse(events): return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"

async def serve(route):
    f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
    if not f.is_file(): return await route.fulfill(status=404, body="")
    ct = "text/javascript" if f.suffix == ".js" else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ct})

async def klar(page):
    for _ in range(100):
        if await page.evaluate("!!document.querySelector('#input') && !document.querySelector('#composer')?.classList.contains('sending') && !document.querySelector('.msg.streaming, .typing')"): return
        await page.wait_for_timeout(150)

async def send(page, text):
    await klar(page)
    await page.evaluate("(t) => { const i = document.querySelector('#input'); i.value = t; i.dispatchEvent(new Event('input')); document.querySelector('#composer').requestSubmit(); }", text)
    await page.wait_for_function("(t) => { const m = [...document.querySelectorAll('#chat .msg')]; return m.length > 1 && m.at(-2).textContent.includes(t) && m.at(-1).classList.contains('bot') && !m.at(-1).classList.contains('live') && m.at(-1).querySelector('.meta'); }", arg=text, timeout=20000)

async def run(b, name, vp):
    ctx = await b.new_context(viewport=vp, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page(); errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    seen = {"sys": [], "wiki": 0}

    async def alt(route):
        u = route.request.url
        if u.startswith(BASE): return await serve(route)
        h = {"access-control-allow-origin": "*", "access-control-allow-headers": "*"}
        if route.request.method == "OPTIONS": return await route.fulfill(status=204, headers=h)
        if "wikiquote.org" in u:
            seen["wiki"] += 1
            return await route.fulfill(status=200, headers={**h, "content-type": "application/json"}, body=json.dumps({"parse": {"wikitext": WIKI}}))
        if "/api/chat" in u and "jarvis-ai" in u:
            body = json.loads(route.request.post_data or "{}"); m = body.get("messages") or []
            s = "\n".join(x["content"] for x in m if x.get("role") == "system" and isinstance(x.get("content"), str))
            if body.get("json"): return await route.fulfill(status=200, headers={**h, "content-type": "text/event-stream"}, body=sse([{"text": '{"memories":[]}'}]))
            if "overvejelse før et svar" in s:
                seen["sys"].append((s, m[-1]["content"])); return await route.fulfill(status=200, headers={**h, "content-type": "text/event-stream"}, body=sse([{"text": "Det egentlige spørgsmål: Er der kunder nok til udvidelsen?\nTaler for: Du siger nej til opgaver i dag.\nTaler imod: Lånet skal betales, også om vinteren."}, {"done": {"finish": "stop"}}]))
            if body.get("tier") != "fast": seen["sys"].append((s, m[-1]["content"]))
            return await route.fulfill(status=200, headers={**h, "content-type": "text/event-stream"}, body=sse([{"text": "Ring til fem kunder i morgen. Det er Paul Grahams pointe om at hente kunderne én for én."}, {"done": {"finish": "stop"}}]))
        await route.fulfill(status=404, headers={**h, "content-type": "application/json"}, body="{}")
    await page.route("**/*", alt)
    await page.goto(BASE + "#chat"); await page.wait_for_selector("#input", timeout=20000); await page.wait_for_timeout(2500)   # appen tegner chatten om, mens den starter

    await send(page, "Hvordan får jeg flere kunder til mit rengøringsfirma?")
    assert seen["sys"], "intet kald til AI'en"
    assert "Tænk sagen igennem med disse" in seen["sys"][-1][0], "tankerne kom ikke med"
    assert await page.locator("[data-raad], [data-tool=raadgivere]").count() == 0, "rådgiverne skal ikke være noget, man går ind i"
    assert "bygningskonstruktør og tømrer" not in seen["sys"][-1][0], "forretningsråd skal ikke komme fra bygningskonstruktøren"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"raad-chat-{name}.png"))

    await send(page, "Hvad så med vinteren?")
    assert "Samtalen fortsætter" in seen["sys"][-1][0], "opfølgning mistede tankegangene"
    n0 = len(seen["sys"]); await send(page, "Skal jeg låne penge til at udvide firmaet?")
    assert len(seen["sys"]) == n0 + 2 and "overvejelse før et svar" in seen["sys"][-2][0] and "Dine egne noter" in seen["sys"][-1][0], "store valg skal vejes før svaret"
    await page.locator(".vejet summary").click()
    if SHOTS: await page.screenshot(path=str(SHOTS / f"raad-vejet-{name}.png"))

    await send(page, "Bør jeg låne penge til en varevogn til 250.000 kr.?")
    assert "4.718" in await page.locator("#chat .msg.bot").last.inner_text(), "appens eget regnestykke skal stå under svaret"
    await send(page, "Hvad ville Buffett sige om aktier?")
    s = seen["sys"][-1][0]; assert "Warren Buffett" in s and "Citater er forbudt" in s and "Letter to shareholders" not in s
    await send(page, "Hvad har Warren Buffett sagt om aktier?")
    assert "Letter to shareholders (2008)" in await page.locator("#chat .msg.bot").last.inner_text(), "ægte udsagn med kilde skal indsættes af appen"
    assert seen["wiki"] == 1
    await send(page, "Tak")
    assert "Tænk sagen igennem med disse" not in seen["sys"][-1][0], "småsnak skal ikke have rådgivere med"

    await send(page, "Jeg har lige mistet en stor kunde")
    assert "Brugeren fortæller, hvad han står med" in seen["sys"][-1][0], "Jarvis skal tænke med, også når der ikke bedes om råd"
    n = len(seen["sys"]); await send(page, "Spørg rådgiverne: skal jeg ansætte nu eller vente?")
    assert any("Vis kort, hvad hver tankegang" in x[0] for x in seen["sys"][n:]), "spørgsmålet til dem alle nåede ikke frem"
    over = await page.evaluate("document.documentElement.scrollWidth - innerWidth"); assert over <= 1, f"siden er {over}px for bred"
    # Ny samtale: det tidligere valg huskes, men kun når det er samme slags sag
    await page.evaluate("document.getElementById('histBtn')?.click()"); await page.wait_for_selector("#drawer:not(.hidden)", timeout=5000)
    await page.click("#drawer >> text=Ny samtale"); await page.wait_for_timeout(900)
    assert await page.locator("#chat .msg").count() == 0, "der skulle være startet en ny samtale"
    await page.evaluate("import('./core.js').then(({ state }) => { state.memories.unshift({ id: 'mx', content: 'Vil altid udvide forsigtigt og uden gæld', createdAt: Date.now() }); })")
    await send(page, "Jeg har lånt penge til at udvide")
    assert "I har vejet noget lignende før" in seen["sys"][-1][0] and "Skal jeg låne penge til at udvide firmaet?" in seen["sys"][-1][0], "det tidligere valg blev ikke husket"
    await send(page, "Min medarbejder kommer for sent hver dag")
    assert "I har vejet noget lignende før" not in seen["sys"][-1][0], "en anden sag må ikke blandes ind"
    # Store valg vejes med det, Jarvis ved – men aldrig i et projekt, der deles med andre
    await send(page, "Skal jeg låne penge til at udvide mere?")
    assert any("uden gæld" in x[1] for x in seen["sys"] if "overvejelse før et svar" in x[0]), "minderne kom ikke med i vejningen"
    await page.evaluate("import('./core.js').then(({ state }) => { state.folders.push({ id: 'fx', name: 'Delt', delt: { id: 9 } }); [...state.conversations].filter((c) => c.messages?.length).forEach((c) => { if (c.messages.some((m) => m.content?.includes('udvide mere'))) c.folder = 'fx'; }); })")
    n = len(seen["sys"]); await send(page, "Skal jeg låne penge til at udvide igen?")
    assert len(seen["sys"]) > n and not any("I har vejet noget lignende før" in x[0] + x[1] for x in seen["sys"][n:]), "private valg kom med i et delt projekt"
    assert not any("uden gæld" in x[1] for x in seen["sys"][n:] if "overvejelse før et svar" in x[0]), "private minder kom med i et delt projekt"
    assert not errs, errs
    await ctx.close(); print("ok", name)

async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None)
        await run(b, "telefon", {"width": 390, "height": 844}); await run(b, "computer", {"width": 1280, "height": 860}); await b.close()
asyncio.run(main())
