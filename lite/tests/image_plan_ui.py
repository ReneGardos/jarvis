"""Billede af en plantegning i chatten → genkendes, tegnes op og åbnes i Tegning (falsk AI). Kør: python lite/tests/image_plan_ui.py"""
import asyncio, importlib.util, json, pathlib, sys
from playwright.async_api import async_playwright
HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("reno", HERE / "reno_ui.py"); R = importlib.util.module_from_spec(spec); spec.loader.exec_module(R)
BASE, serve = R.BASE, R.serve
SHOT = sys.argv[1] if len(sys.argv) > 1 else None
W = lambda x1, y1, x2, y2, t="ext": {"x1": x1, "y1": y1, "x2": x2, "y2": y2, "thickness": 350 if t == "ext" else 120, "type": t, "openings": []}
PLAN = {"wallHeight": 2250, "walls": [W(0, 0, 12000, 0), W(12000, 0, 12000, 6500), W(12000, 6500, 0, 6500), W(0, 6500, 0, 0), W(6000, 0, 6000, 6500, "int")],
        "roof": {"type": "gable", "pitch": 25, "overhang": 400}, "slab": True, "labels": [{"x": 3000, "y": 3000, "text": "Stue"}, {"x": 9000, "y": 3000, "text": "Køkken"}]}


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for text in ("", "tegn den op"):
            ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block", has_touch=True, is_mobile=True)
            await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
            page = await ctx.new_page(); errors, calls = [], []
            page.on("pageerror", lambda e: errors.append(str(e)))

            async def chat(route):
                body = route.request.post_data or ""
                helper = any(k in body for k in ("rumnavne", "rum på tegningen mangler", "Aflæs alle rum"))   # plan-trace/plan-pixels: rum, navne og anden gennemgang (#281)
                if '"image_url"' in body and not helper: calls.append("plan" if "aflæser en SCANNET" in body else "id")
                out = PLAN if "aflæser en SCANNET" in body else {"ting": "plantegning af enfamiliehus", "tekst": "STUE 4,00 m, KØKKEN", "sikker": 0.95, "tilstand": "ok"}
                await route.fulfill(status=200, headers={"content-type": "text/event-stream", "access-control-allow-origin": "*"},
                                    body="data: " + json.dumps({"text": json.dumps(out)}) + "\n\ndata: " + json.dumps({"done": {"finish": "stop"}}) + "\n\ndata: [DONE]\n\n")
            await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith(BASE) and "/api/" not in r.request.url else r.fallback())
            await page.route(BASE + "**", serve)
            await page.route("**/api/**", lambda r: r.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body="{}"))
            await page.route("**/api/chat", chat)
            await page.goto(BASE + "index.html"); await page.wait_for_selector("[data-tab]", state="attached", timeout=90000); await page.wait_for_timeout(1500)
            await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#imgIn", state="attached"); await page.wait_for_timeout(500)
            await page.set_input_files("#imgIn", str(HERE.parent / "icons" / "icon-512.png")); await page.wait_for_selector("#attach img")
            if text: await page.fill("#input", text)
            await page.click("#sendBtn")
            if not text:
                await page.wait_for_selector("[data-plan=ny]", timeout=30000)
                assert "plantegning" in (await page.inner_text(".msg.bot")).lower() and calls == ["id"], calls
                if SHOT: await page.screenshot(path=f"{SHOT}/plan-1.png")
                await page.click("[data-plan=ny]")
            await page.wait_for_selector("[data-plan=klar]", timeout=30000)
            assert calls == (["plan"] if text else ["id", "plan"]), calls
            assert "2 rum" in await page.inner_text(".msg.bot")
            await page.wait_for_timeout(600)
            if SHOT: await page.screenshot(path=f"{SHOT}/plan-2.png")
            await page.click("[data-plan=klar]"); await page.wait_for_selector(".pe-toolbar", timeout=30000)
            n = await page.evaluate("import('./core.js').then((m) => m.state.settings.cadModel.walls.length)"); assert n == 5, n
            await page.wait_for_timeout(700)
            if SHOT: await page.screenshot(path=f"{SHOT}/plan-3.png")
            assert not errors, errors
            await ctx.close(); print("OK", text or "uden tekst")
        await b.close()

if __name__ == "__main__":
    asyncio.run(main())
