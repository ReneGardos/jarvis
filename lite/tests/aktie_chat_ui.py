"""Browsertest: aktieanalysen i chatten (telefon + computer) mod en efterlignet server.
Ét kort i stedet for en tekstvæg, ingen vandret scroll, "Følg" lægger papiret på listen, og "Åbn med graf" går til papiret under Investering.

Kør:  python lite/tests/aktie_chat_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, subprocess, time, json, math, os, pathlib, sys
from playwright.async_api import async_playwright
PORT = 8823
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
srv = subprocess.Popen([sys.executable,"-m","http.server",str(PORT),"-d",str(ROOT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
AN = {"symbol": {"type": "aktie", "yahoo": "NVDA", "navn": "NVIDIA Corporation"}, "kilde": "Stooq",
  "teknisk": {"kurs": 188.4, "dato": "2026-12-22", "afkast": {"1u": 3.1, "1m": 8.2, "3m": 14.0, "1aar": 41.5}, "sma50": 176.2, "sma200": 150.9, "rsi14": 66.4, "rsi_tekst": "neutral", "volatilitet_pct": 38.0, "max_fald_1aar_pct": -27.0, "trend": "optrend", "top_1aar": 195.0, "bund_1aar": 96.0},
  "backtest": {"ok": True, "traeffer_pct": 54.0, "naivt_pct": 58.0, "fordel_pp": -4.0, "test_punkter": 180, "horisont_dage": 20, "paalidelig": False, "vigtigst": [{"faktor": "momentum 3 mdr.", "retning": "op"}]},
  "nyheder": {"score": 0.3, "metode": "AI", "opsummering": "Nyhederne handler mest om stærk efterspørgsel efter AI-chips og nye eksportregler.", "items": [{"titel": f"Nvidia overskrift nummer {i} om datacentre og efterspørgsel", "url": "https://example.com/a", "kilde": "example.com", "sentiment": s} for i, s in enumerate([0.6, -0.4, 0.0, 0.2, 0.1])]},
  "vurdering": {"retning": "neutral (usikker)", "sandsynlighed_op": 57, "noter": ["Signalet har ingen dokumenteret fordel her – brug det ikke som købssignal.", "RSI nærmer sig overkøbt."], "forbehold": "Ikke investeringsrådgivning."},
  "historik": [{"d": "x", "c": 100 + i * 0.35 + 9 * math.sin(i / 9)} for i in range(250)],
  "seneste": {f"2026-{1 + i // 28:02d}-{1 + i % 28:02d}": round(100 + i * 0.35 + 9 * math.sin(i / 9), 2) for i in range(250)}}
TRADER = [("Test en handel i Nvidia", {"tool": "trade_sim", "symbol": "NVDA"}, "sim", "Rammer målet"), ("Find signaler på min liste", {"tool": "trade_scan", "symboler": ["NVDA", "AAPL"], "gem": False}, "scan", "med opsætning"),
          ("Køb 5 Nvidia på papir", {"tool": "trade_paper", "koeb": "NVDA", "antal": 5}, "papir", "5 stk. à")]
def sse(ev): return "".join("data: "+json.dumps(e)+"\n\n" for e in ev)+"data: [DONE]\n\n"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({"executable_path": os.environ["CHROME"], "args": ["--no-sandbox"]} if os.environ.get("CHROME") else {}))
        for w,h,name in ((390,844,"mobil"),(1280,900,"pc")):
            ctx = await b.new_context(viewport={"width":w,"height":h}, service_workers="block")
            await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
            pg = await ctx.new_page(); errs=[]; pg.on("pageerror", lambda e: errs.append(str(e))); calls=[]
            async def ext(r):
                u=r.request.url; H={"content-type":"application/json","access-control-allow-origin":"*"}
                if "/api/chat" in u:
                    body=json.loads(r.request.post_data or "{}"); hs={"content-type":"text/event-stream","access-control-allow-origin":"*"}
                    if body.get("json"): return await r.fulfill(status=200, headers=hs, body=sse([{"text":'{"memories":[]}'}]))
                    if body.get("tier")=="fast": return await r.fulfill(status=200, headers=hs, body=sse([{"text":"Aktier"}]))
                    msgs=body.get("messages") or []; lt=json.dumps(msgs[-1].get("content") if msgs else "", ensure_ascii=False)
                    if msgs and msgs[-1].get("role")=="user" and "Hvad sker der med Nvidia" in lt and "Resultat" not in lt:
                        return await r.fulfill(status=200, headers=hs, body=sse([{"text":"Jeg kigger på den.\n\n"+json.dumps({"tool":"market_analyze","symbol":"NVDA"})},{"done":{"finish":"stop"}}]))
                    for q, tool, _, _ in TRADER:
                        if msgs and msgs[-1].get("role")=="user" and q in lt and "Resultat" not in lt:
                            return await r.fulfill(status=200, headers=hs, body=sse([{"text":"Det gør jeg.\n\n"+json.dumps(tool)},{"done":{"finish":"stop"}}]))
                    return await r.fulfill(status=200, headers=hs, body=sse([{"text":"Kort sagt: optrend, men signalet har ingen målt fordel."},{"done":{"finish":"stop"}}]))
                if "/api/markets/analyze" in u: calls.append("an"); return await r.fulfill(status=200, body=json.dumps(AN), headers=H)
                if "/api/markets/chart" in u: calls.append("chart"); return await r.fulfill(status=200, body=json.dumps({"punkter": [[1766410000 - (40 - i) * 86400, 150 + i] for i in range(40)], "valuta": "USD"}), headers=H)
                if "/api/markets/" in u: return await r.fulfill(status=200, body=json.dumps({"kurser": [], "nyheder": [], "ok": False}), headers=H)
                if "/api/" in u: return await r.fulfill(status=200, body="{}", headers=H)
                if "localhost" in u: return await r.continue_()
                await r.abort()
            await pg.route("**/*", ext)
            await pg.goto(f"http://localhost:{PORT}/index.html", wait_until="domcontentloaded", timeout=60000); await pg.wait_for_selector("#view > *", timeout=60000); await pg.wait_for_timeout(2500)
            for _ in range(6):
                await pg.evaluate("document.querySelector('[data-tab=chat]').click()")
                try: await pg.wait_for_selector("#composer #input", timeout=5000); break
                except Exception: pass
            await pg.fill("#input", "Hvad sker der med Nvidia?"); await pg.click("#sendBtn")
            await pg.wait_for_selector("#chat .ec.mkc", timeout=20000); await pg.wait_for_timeout(1500)
            if SHOTS: await pg.locator("#chat .ec.mkc").screenshot(path=str(SHOTS / f"aktie-chat-{name}.png"))
            assert await pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, "vandret scroll"
            box = await pg.locator("#chat .ec.mkc").bounding_box(); assert box["height"] > 400 and box["width"] > 300, box
            res = await pg.locator("#chat .msg:last-child .ctl-res").first.inner_text()
            assert res.startswith("NVIDIA Corporation") and "RSI 66.4" not in res, res[:80]          # teksten til modellen vises ikke oven på kortet
            for must in ("Målt signal", "Ingen pålidelig fordel", "brug det ikke som købssignal", "+41,5 %", "Vis 2 mere", "Ikke investeringsrådgivning"):
                assert must.lower() in res.lower(), f"mangler: {must}"
            await pg.evaluate("import('./core.js').then(m => { m.state.settings.trader = { watch: ['novo'] }; })")
            await pg.click('[data-mk^="watch:"]'); await pg.wait_for_function("document.querySelector('[data-mk^=\"watch:\"]').disabled")
            assert await pg.evaluate("import('./core.js').then(m => m.state.settings.trader.watch.join())") == "novo,NVDA"
            # Trader i chatten: tidsmaskine, scanner og papirkonto som kort – uden tekstvæg og uden vandret scroll
            for q, _, key, must in TRADER:
                await pg.fill("#input", q); await pg.click("#sendBtn")
                await pg.wait_for_function("(m) => [...document.querySelectorAll('#chat .ec.trc')].some((e) => e.innerText.includes(m))", arg=must, timeout=20000)
                await pg.wait_for_timeout(900)
                c = pg.locator("#chat .ec.trc").last
                if SHOTS: await c.screenshot(path=str(SHOTS / f"trader-{key}-{name}.png"))
                assert (await c.bounding_box())["height"] > 150
                assert await pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, f"vandret scroll ({key})"
                assert await pg.evaluate("[...document.querySelectorAll('#chat .ec.trc *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length") == 0, f"noget stikker ud ({key})"
            assert "skal ramme over" not in (await pg.locator("#chat .msg .ctl-res").nth(1).inner_text()).lower()   # teksten til modellen vises ikke
            assert await pg.evaluate("import('./core.js').then(m => Object.keys(m.state.settings.trader.paper.pos).length)") == 1
            await pg.locator('#chat .msg').nth(1).locator('[data-mk^="open:"]').click(); await pg.wait_for_selector(".iv-detail svg.iv-chart", timeout=20000)
            assert "NVIDIA" in await pg.inner_text(".iv-detail h3") and "chart" in calls
            assert not errs, errs
            print("OK", name, flush=True)
            await ctx.close()
        await b.close()
asyncio.run(main()); srv.terminate()
