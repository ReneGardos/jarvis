"""Browsertest: siden "Live" (telefon + computer).

Følger selv med uden at tegne om, når intet er ændret · viser opgavegrafen (uddelegerede opgaver under deres forælder) ·
Stop virker · en ændring på serveren dukker op af sig selv · ældre server (404) giver en venlig besked.

Kør:  python lite/tests/live_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from urllib.parse import urlsplit, parse_qs
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


def J(i, name, goal, status, **kw):
    return {"id": i, "goal": goal, "agent": "executive", "name": name, "custom_agent_id": i, "status": status, "attempt": 1, "max_attempts": 2,
            "steps": 0, "tool": "", "model": "", "approvals": 0, "stopping": False, "created_at": "2026-12-11T12:00:00+00:00",
            "started_at": None, "finished_at": None, "heartbeat_at": None, "error": "", "parent": None, "depth": 0, **kw}


def snap(version, active, recent=()):
    c = lambda *st: sum(1 for a in active if a["status"] in st)
    return {"version": version, "counts": {}, "working": c("running", "retrying", "reviewing"), "queued": c("queued"),
            "waiting": c("waiting_approval"), "active": list(active), "recent": list(recent), "edges": [],
            "day": {"hours": 24, "calls": 47, "tokens": 102160, "models": [
                {"provider": "openai_compatible", "model": "openai/gpt-oss-120b", "calls": 41, "tokens": 102000},
                {"provider": "openai_compatible", "model": "mistral-small-latest", "calls": 6, "tokens": 160}]},
            # Kommandocentralen (serveren regner det ud – se backend/app/orchestration/live.py)
            "kpis": {"active_agents": 4, "completed": 128, "failed": 3, "success": 0.977, "avg_s": 42.6, "calls": 47, "tokens": 102160},
            "agents": [{"key": f"c{a['id']}", "agent": "assistant", "custom_agent_id": a["id"], "name": a["name"],
                        "status": {"waiting_approval": "waiting", "paused": "paused", "queued": "queued"}.get(a["status"], "running"),
                        "job": a["id"], "goal": a["goal"], "tool": a["tool"], "model": a["model"], "tasks": 12 + a["id"], "done": 11,
                        "failed": 1, "success": 0.917, "avg_s": 38.0} for a in active]
                      + [{"key": "research", "agent": "research", "custom_agent_id": None, "name": "research", "status": "idle", "job": None,
                          "goal": "", "tool": "", "model": "", "tasks": 30, "done": 29, "failed": 1, "success": 0.967, "avg_s": 61.2}],
            "hourly": [{"done": d, "failed": f} for d, f in [(2, 0), (5, 1), (3, 0), (0, 0), (1, 0), (4, 0), (6, 1), (8, 0), (5, 0), (7, 1), (9, 0), (4, 0)]],
            "board": [{"id": "p1", "at": "2026-12-11T12:03:00+00:00", "agent": "Salg", "kind": "result", "text": "20 virksomheder fundet i Viborg"}]}


BOSS = J(10, "Direktør", "Læg en plan for at få fem nye erhvervskunder i januar", "running", steps=3, tool="team_delegate", calls=7, tokens=18400,
         model="openai_compatible:openai/gpt-oss-120b", started_at="2026-12-11T12:00:30+00:00")
SALG = J(11, "Salg", "Find 20 virksomheder i Viborg med over 30 ansatte", "running", steps=1, tool="web_search", parent=10, depth=1,
         model="openai_compatible:mistral-small-latest", started_at="2026-12-11T12:01:00+00:00")
MAIL = J(12, "Kundeservice", "Skriv et udkast til en introduktionsmail", "waiting_approval", approvals=1, parent=11, depth=2)
KØ = J(13, "Bogholder", "Afstem bilag for november", "queued")
GAMMEL = J(7, "IT", "Tjek hjemmesidens hastighed", "failed", finished_at="2026-12-11T11:50:00+00:00", error="Modellen svarede ikke")
S1 = snap("v1", [BOSS, SALG, MAIL, KØ], [GAMMEL])
S1P = {**snap("v1p", [BOSS, SALG, MAIL, {**KØ, "status": "paused"}], [GAMMEL]), "day": S1["day"]}
S1B = {**snap("v1b", [BOSS, SALG, MAIL, KØ], [GAMMEL]), "day": S1["day"]}
S2 = snap("v2", [BOSS, {**SALG, "status": "reviewing", "steps": 4}, MAIL], [{**KØ, "status": "cancelled", "finished_at": "2026-12-11T12:05:00+00:00"}, GAMMEL])


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport, old=False):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    st = {"snap": S1, "asked": [], "cancel": [], "retry": [], "paused": [], "continued": []}

    async def api(route):
        u = urlsplit(route.request.url)
        h = {"content-type": "application/json", "access-control-allow-origin": "*"}
        if route.request.method == "OPTIONS":
            return await route.fulfill(status=204, headers={**h, "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if u.path == "/api/jobs/live":
            if old:
                return await route.fulfill(status=404, headers=h, body='{"detail":"Not Found"}')
            v = (parse_qs(u.query).get("v") or [""])[0]
            st["asked"].append(v)
            body = {"unchanged": True, "version": v} if v == st["snap"]["version"] else st["snap"]
            return await route.fulfill(status=200, headers=h, body=json.dumps(body))
        if u.path.endswith("/pause"):
            st["paused"].append(int(u.path.split("/")[3])); st["snap"] = S1P
            return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 13, "status": "paused"}))
        if u.path.endswith("/continue"):
            st["continued"].append(int(u.path.split("/")[3])); st["snap"] = S1B
            return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 13, "status": "queued"}))
        if u.path.endswith("/cancel"):
            st["cancel"].append(int(u.path.split("/")[3])); st["snap"] = S2
            return await route.fulfill(status=200, headers=h, body="{}")
        if u.path.endswith("/retry") or u.path.endswith("/run"):
            st["retry"].append(u.path)
            return await route.fulfill(status=200, headers=h, body="{}")
        await route.fulfill(status=200, headers=h, body="{}")

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_function("document.querySelector('#view') && document.querySelector('#view').children.length > 0", timeout=90000)
    for _ in range(3):
        await page.evaluate("import('./app.js').then(m => m.go('live'))")
        try:
            await page.wait_for_selector("#lvCard", timeout=15000); break
        except Exception:
            pass
    if old:
        await page.wait_for_selector("#lvNote")
        assert "ikke opdateret" in await page.inner_text("#lvNote")
    else:
        await page.wait_for_selector(".lv-row[data-job='10']")
        assert "2 arbejder · 1 i kø · 1 venter på dig" in await page.inner_text("#lvHead")
        # opgavegraf: Salg ligger under Direktør, Kundeservice under Salg, Bogholder er en rod
        lv = await page.evaluate("Object.fromEntries([...document.querySelectorAll('#lvActive .lv-row')].map(r => [r.dataset.job, getComputedStyle(r).getPropertyValue('--lv').trim()]))")
        assert lv == {"10": "0", "11": "1", "12": "2", "13": "0"}, lv
        order = await page.evaluate("[...document.querySelectorAll('#lvActive .lv-row')].map(r => r.dataset.job)")
        assert order == ["10", "11", "12", "13"], order
        x = await page.evaluate("[10, 11, 12].map(i => document.querySelector(`.lv-row[data-job='${i}']`).getBoundingClientRect().left)")
        assert x[0] < x[1] < x[2], x
        t = await page.inner_text(".lv-row[data-job='11']")
        assert "web_search" in t and "mistral-small-latest" in t and "Arbejder" in t, t
        assert "Skal godkendes af dig" in await page.inner_text(".lv-row[data-job='12']")
        assert "Venter på tur" in await page.inner_text(".lv-row[data-job='13']")
        assert "Modellen svarede ikke" in await page.inner_text("#lvRecent")
        assert "18.400 tokens" in await page.inner_text(".lv-row[data-job='10']")
        assert "47 modelkald · 102.160 tokens" in await page.inner_text("#lvUsageSum")
        await page.click("#lvUsage summary")
        u = await page.inner_text("#lvUsage")
        assert "gpt-oss-120b" in u and "41 kald · 102.000 tokens" in u and "Chatten tæller ikke med" in u, u
        # Kommandocentralen: nøgletal, et kort pr. agent med knapper, søjler og beskeder mellem agenterne
        k = (await page.text_content("#ccKpis")) or ""
        assert "128" in k and "98 %" in k and "42,6 sek." in k and "Aktive agenter" in k, k
        assert await page.locator(".cc-card").count() == 5
        c = await page.text_content(".cc-card[data-card='c11']")
        assert "Salg" in c and "Kører" in c and "92 %" in c and "web_search" in c and "Stop" in c and "Pause" in c, c
        assert "Ledig" in await page.text_content(".cc-card[data-card='research']")
        assert await page.locator(".cc-bars span").count() == 12
        await page.click("[data-side='messages']")
        msg = await page.inner_text("#ccSide")
        assert "20 virksomheder fundet i Viborg" in msg, msg
        await page.click("[data-more='c11']")
        assert "11 løst · 1 fejlede" in await page.text_content(".cc-card[data-card='c11']")
        await page.click("[data-view='list']")
        assert "list" in await page.get_attribute("#ccCards", "class")
        await page.click("[data-view='grid']")
        await page.click("[data-side='activity']")
        if SHOTS: await page.screenshot(path=str(SHOTS / f"live-{name}.png"), full_page=True)
        # følger selv med – og tegner IKKE om, når intet er ændret
        await page.evaluate("document.querySelector(`.lv-row[data-job='10']`).dataset.mark = 'samme'")
        n = len(st["asked"])
        await page.wait_for_timeout(6500)
        assert len(st["asked"]) >= n + 2, st["asked"]                       # spørger selv igen
        assert all(v == "v1" for v in st["asked"][n:]), st["asked"]         # med den version, den har
        assert await page.get_attribute(".lv-row[data-job='10']", "data-mark") == "samme"
        assert "Opdateret for" in await page.inner_text("#lvFoot")
        # Pause → rækken viser pausen og Fortsæt; Fortsæt → i kø igen
        await page.click("[data-pause='13']")
        await page.wait_for_selector("[data-cont='13']", timeout=15000)
        assert st["paused"] == [13] and "Sat på pause" in await page.inner_text(".lv-row[data-job='13']")
        assert await page.locator("[data-pause='13']").count() == 0
        await page.click("[data-cont='13']")
        await page.wait_for_selector("[data-pause='13']", timeout=15000)
        assert st["continued"] == [13] and "Venter på tur" in await page.inner_text(".lv-row[data-job='13']")
        # Stop → kaldet går til serveren, og det nye billede dukker op
        await page.click("[data-stop='13']")
        await page.wait_for_function("!document.querySelector(`#lvActive .lv-row[data-job='13']`)", timeout=15000)
        assert st["cancel"] == [13]
        assert "Kontrollerer" in await page.inner_text(".lv-row[data-job='11']")
        assert "Stoppet" in await page.inner_text("#lvRecent")
        assert await page.evaluate("document.querySelector('#lvUsage').open") is True      # forbruget blev ved med at være åbent, da siden blev tegnet om
        await page.click("[data-retry='7']")
        await page.wait_for_timeout(500)
        assert "/api/jobs/7/retry" in st["retry"], st["retry"]
        h = await page.evaluate("Math.min(...[...document.querySelectorAll('.lv-row')].map(e => e.getBoundingClientRect().height))")
        assert h >= 56, h
    await page.wait_for_function("!document.querySelector('#view.vt-enter')", timeout=15000)   # sideskift-animationen er færdig
    await page.wait_for_timeout(400)
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, over
    await browser.close()
    assert not errors, errors
    print(f"OK {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 860})
        await run(p, "telefon-gammel-server", {"width": 390, "height": 844}, old=True)


asyncio.run(main())
