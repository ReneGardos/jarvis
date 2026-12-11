"""Browsertest: planer på serveren i chatten (telefon + computer).

Flertrinsopgave uden CAD/kode/billeder → planen oprettes på serveren · kortet følger trinene · svaret lægges i samtalen
præcis én gang · genindlæses appen midt i planen, fortsætter kortet og svaret kommer stadig én gang · Stop virker.

Kør:  python lite/tests/serverplan_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"
ASK = "Undersøg hvad mine konkurrenter i Viborg tager for vinduespolering, og skriv derefter et prisnotat til min kunde Viborg Tandklinik"
STEPS = [("s1", "research", "Find konkurrenternes priser"), ("s2", "business", "Skriv et prisnotat til kunden Viborg Tandklinik")]
ANSWER = "Konkurrenterne tager 350–425 kr. Prisnotatet til Viborg Tandklinik er skrevet."


def job(stage, status="waiting_steps"):
    st = ["running", "pending"] if stage == 0 else ["done", "running"] if stage == 1 else ["done", "done"]
    terminal = status in ("succeeded", "cancelled", "failed")
    if status == "cancelled":
        st = ["done", "skipped"]
    return {"id": 41, "agent": "plan", "goal": ASK, "status": status, "terminal": terminal, "error": "", "attempts": 1, "max_attempts": 2,
            "result": ANSWER if status == "succeeded" else "", "review": {"plan_goal": "Priser og prisnotat"},
            "steps": [{"id": i, "agent": a, "task": t, "status": x, "job_id": 50 + n} for n, ((i, a, t), x) in enumerate(zip(STEPS, st))],
            "pending_approvals": [], "cancel_requested": False, "custom_agent_id": None, "guidance": []}


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(browser, name, viewport, stop=False):
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"stage": 0, "advances": 0, "created": [], "cancel": 0, "hold": False, "chat": 0}

    async def api(route):
        u = urlsplit(route.request.url)
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.path == "/api/plans":
            st["created"].append(json.loads(route.request.post_data or "{}"))
            return await route.fulfill(status=200, headers=h, body=json.dumps({**job(0, "queued"), "steps": []}))
        if u.path == "/api/jobs/41/advance":
            st["advances"] += 1
            if st["cancel"]:
                return await route.fulfill(status=200, headers=h, body=json.dumps({"job": job(1, "cancelled"), "ran": None}))
            if st["hold"]:                                         # serveren arbejder på trin 2 – planen står stille et øjeblik
                return await route.fulfill(status=200, headers=h, body=json.dumps({"job": job(1), "ran": None}))
            st["stage"] = min(2, st["stage"] + 1)
            status = "succeeded" if st["stage"] == 2 else "waiting_steps"
            return await route.fulfill(status=200, headers=h, body=json.dumps({"job": job(st["stage"], status), "ran": 50 + st["stage"]}))
        if u.path == "/api/jobs/41/cancel":
            st["cancel"] += 1
            return await route.fulfill(status=200, headers=h, body=json.dumps(job(1, "cancelled")))
        await route.abort()                                        # alt andet (fx synkronisering) er "ikke tilgængeligt"

    async def chat(route):
        st["chat"] += 1
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        out = '{"memories":[]}' if body.get("json") else "Titel"
        await route.fulfill(status=200, headers=h, body=sse([{"text": out}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.route("**/api/chat", chat)

    async def open_chat():
        await page.wait_for_selector("[data-tab=chat]", timeout=90000)
        await page.wait_for_selector("#view > *")
        await page.wait_for_timeout(800)
        for attempt in range(6):
            await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
            try:
                await page.wait_for_selector("#composer #fnBtn", timeout=5000); return
            except Exception:
                if attempt == 5: raise

    await page.goto(BASE + "index.html")
    await open_chat()
    st["hold"] = True                                              # første skub: planen er lavet, trin 1 kører
    st["stage"] = 0
    await page.fill("#input", ASK)
    await page.click("#sendBtn")
    await page.wait_for_selector(".plan-card[data-plan='41']", timeout=30000)
    assert st["created"] == [{"goal": ASK, "device": True}], st["created"]
    await page.wait_for_function("document.querySelector('.plan-card .run-steps')", timeout=30000)
    card = await page.inner_text(".plan-card")
    assert "Priser og prisnotat" in card and "Research" in card and "Forretning" in card and "Jarvis lavede en plan, fordi" in card, card
    assert "Kører videre, også hvis du lukker appen" in card
    if SHOTS: await page.screenshot(path=str(SHOTS / f"serverplan-{name}.png"))

    if stop:
        await page.click("[data-plan-stop='41']")
        await page.wait_for_function("document.querySelector('#view').innerText.includes('Planen blev stoppet.')", timeout=30000)
        assert st["cancel"] == 1
        assert await page.locator("[data-plan-stop]").count() == 0
    else:
        # genindlæs midt i planen → kortet er der stadig og fortsætter
        await page.wait_for_timeout(600)                           # gemningen er forsinket 250 ms (se også flushSaves)
        await page.reload()
        await open_chat()
        await page.wait_for_selector(".plan-card[data-plan='41']", timeout=30000)
        st["hold"] = False
        await page.wait_for_function(f"document.querySelector('#view').innerText.includes({json.dumps(ANSWER)})", timeout=40000)
        await page.wait_for_timeout(1500)
        txt = await page.inner_text("#view")
        assert txt.count(ANSWER) == 1, txt                         # svaret præcis én gang
        assert "Færdig" in await page.inner_text(".plan-card .badge")
        assert "2 af 2 trin færdige" in await page.inner_text(".plan-card")
        n = st["advances"]
        await page.wait_for_timeout(5000)
        assert st["advances"] == n, (n, st["advances"])            # en færdig plan skubbes ikke mere
        await page.wait_for_timeout(600)
        await page.reload()                                         # svaret må heller ikke komme igen efter genindlæsning
        await open_chat()
        await page.wait_for_selector(".plan-card[data-plan='41']")
        await page.wait_for_timeout(1500)
        assert (await page.inner_text("#view")).count(ANSWER) == 1
    users = await page.locator(".msg.user").count()
    assert users == 1, users
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=15000)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await ctx.close()
    assert not errors, errors
    print(f"OK {name}")


BLEND_ASK = "Find Byg ApS' adresse, opret dem som kunde og skriv en velkomstmail"


async def run_blend(browser, name, viewport):
    """Blandet plan: serveren venter på et app-trin → appen gør krav på det, udfører det og afleverer resultatet."""
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"posts": [], "done": False}
    steps = lambda s2, s3: [{"id": "s1", "agent": "research", "task": "Find adressen", "status": "done"},
                            {"id": "s2", "agent": "app", "task": "Opret Byg ApS som kunde", "status": s2,
                             "brief": "Opret Byg ApS som kunde\nResultat fra trin s1: Industrivej 4, Viborg"},
                            {"id": "s3", "agent": "business", "task": "Skriv velkomstmail", "status": s3}]
    J = lambda status, s2, s3, result="": {"id": 42, "agent": "plan", "goal": BLEND_ASK, "status": status, "terminal": status == "succeeded",
                                           "error": "", "result": result, "review": {"plan_goal": "Ny kunde", "device": True}, "steps": steps(s2, s3)}

    async def api(route):
        u = urlsplit(route.request.url)
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.path == "/api/plans":
            return await route.fulfill(status=200, headers=h, body=json.dumps({**J("queued", "pending", "pending"), "steps": []}))
        if u.path == "/api/jobs/42/advance":
            body = J("succeeded", "done", "done", "Byg ApS er oprettet som kunde, og velkomstmailen er skrevet.") if st["done"] else J("waiting_steps", "device", "pending")
            return await route.fulfill(status=200, headers=h, body=json.dumps({"job": body, "ran": None}))
        if u.path == "/api/plans/42/device-step":
            b = json.loads(route.request.post_data or "{}")
            st["posts"].append(b)
            if not b.get("claim"):
                st["done"] = True
                return await route.fulfill(status=200, headers=h, body=json.dumps({"job": J("waiting_steps", "done", "running")}))
            return await route.fulfill(status=200, headers=h, body=json.dumps({"job": J("waiting_steps", "device", "pending")}))
        await route.abort()

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        out = '{"memories":[]}' if body.get("json") else "Kunden Byg ApS er oprettet."
        await route.fulfill(status=200, headers=h, body=sse([{"text": out}, {"done": {"finish": "stop"}}]))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) and "/api/chat" not in r.request.url else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.route("**/api/chat", chat)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]", timeout=90000)
    await page.wait_for_timeout(800)
    for attempt in range(6):
        await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
        try:
            await page.wait_for_selector("#composer #fnBtn", timeout=5000); break
        except Exception:
            if attempt == 5: raise
    await page.evaluate(f"import('./serverplan-ui.js').then(m => import('./core.js').then(c => {{ const conv = c.state.conversations[0] || (c.state.conversations.unshift({{id: 'x', title: 'Ny samtale', messages: []}}), c.state.conversations[0]); return m.startServerPlan({json.dumps(BLEND_ASK)}, conv, {{}}); }}))")
    for _ in range(60):
        if st["done"]:
            break
        await page.wait_for_timeout(500)
    claims = [p for p in st["posts"] if p.get("claim")]
    results = [p for p in st["posts"] if not p.get("claim")]
    dev = await page.evaluate("localStorage.getItem('jarvis_device_id')")
    assert claims and claims[0]["step"] == "s2" and claims[0]["device"] == dev, st["posts"]
    assert len(results) == 1 and results[0]["step"] == "s2" and results[0]["device"] == dev and isinstance(results[0]["ok"], bool), results
    assert results[0]["result"], results                          # appen siger altid, hvad der skete
    # et app-trin, der vil ændre noget, spørger på plankortet – Godkend svarer ja
    await page.evaluate("""import('./serverplan-ui.js').then(m => import('./core.js').then(c => {
      const msg = c.state.conversations.flatMap(x => x.messages).find(x => x.role === 'plan' && x.jobId === 42);
      window.__ans = 'venter';
      if (!document.querySelector(".plan-card[data-plan='42']")) document.body.appendChild(m.renderPlanCard(msg));   // kortet vises i samtalen
      m.askApproval(msg, { id: 's2' }, { tool: 'customer_update', args: { navn: 'Byg ApS', email: 'info@byg.dk' }, reason: 'ændrer en kunde' }).then(v => { window.__ans = v; });
    }))""")
    await page.wait_for_selector("[data-plan-yes]", timeout=10000)
    box = await page.inner_text(".plan-approve")
    assert "Trin s2" in box and "customer_update" in box and "Byg ApS" in box and "ændrer en kunde" in box, box
    await page.evaluate("document.querySelector('[data-plan-yes]').click()")
    await page.wait_for_function("window.__ans === true", timeout=5000)
    assert await page.locator("[data-plan-yes]").count() == 0
    await ctx.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        await run(browser, "telefon", {"width": 390, "height": 844})
        await run(browser, "computer", {"width": 1280, "height": 860})
        await run(browser, "telefon-stop", {"width": 390, "height": 844}, stop=True)
        await run_blend(browser, "telefon-blandet", {"width": 390, "height": 844})
        await browser.close()


asyncio.run(main())
