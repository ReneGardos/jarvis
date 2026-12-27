"""Prøv chattens råd mod den RIGTIGE AI. Køres kun i hånden (workflowet "Råd live"), aldrig som en del af testpakken.
Appen kører lokalt på http://localhost, som AI-serveren tillader til udvikling. Spørgsmålene er opdigtede, og intet gemmes på en konto.
Kør:  python lite/tests/raad_live.py"""
import asyncio, functools, http.server, os, pathlib, threading, time
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
PAUSE = int(os.environ.get("PAUSE", "25"))      # den gratis AI har et loft pr. minut
SAMTALER = [
    ["Hvordan får jeg flere kunder til mit rengøringsfirma?", "Hvad så om vinteren, når der er stille?"],
    ["Skal jeg ansætte en mand mere nu eller vente til foråret? Vi er to mand, har fuld kalender til marts, og jeg siger nej til cirka tre opgaver om ugen."],
    ["Jeg har ansat en mand"],
    ["Jeg har lige mistet en stor kunde"],
    ["Hvordan slår jeg en større konkurrent på erhvervsrengøring?"],
    ["Hvad ville Warren Buffett sige til at låne penge til en ny varevogn til 250.000 kr.?"],
    ["Hvad har Warren Buffett sagt om at låne penge?"],
    ["Hvad er meningen med livet?"],
    ["Bør jeg sætte prisen op på vinduespolering?"],
    ["En kunde klager over rengøringen, hvad gør jeg?"],
    ["Hvordan kan jeg lære min søn at tro på sig selv?"],
]

KUN = os.environ.get("KUN", "")                 # prøv kun samtaler, hvor første spørgsmål rummer dette
if KUN: SAMTALER = [s for s in SAMTALER if any(k in s[0] for k in KUN.split("|"))]

class Stille(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

async def main():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8123), functools.partial(Stille, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
        page = await ctx.new_page(); page.on("pageerror", lambda e: print("SIDEFEJL", e))
        async def vej(route):
            u = route.request.url
            if u.startswith("http://localhost:8123/") or "jarvis-ai" in u or "wikiquote.org" in u: return await route.continue_()
            await route.fulfill(status=404, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"}, body="{}")
        await page.route("**/*", vej)
        async def fejl(r):
            if r.status >= 400 and ("jarvis-ai" in r.url or "wikiquote" in r.url):
                try: t = (await r.text())[:300]
                except Exception: t = ""
                n = len(r.request.post_data or ""); print(f"   [{r.status}] {r.url.split('?')[0][-50:]} · sendt {n} tegn · {t}")
        page.on("response", fejl)
        await page.goto("http://localhost:8123/#chat"); await page.wait_for_selector("#input", timeout=30000); await page.wait_for_timeout(4000)
        print("UDSAGN MED KILDE:", await page.evaluate("""import('./raadgivere.js').then(async (R) => { const ud = []; for (const t of ['Hvad ville Warren Buffett sige om gæld og penge?', 'Hvad ville Seneca sige om tid?', 'Hvad ville Peter Drucker sige om ledelse?', 'Hvad ville Napoleon sige om strategi?']) { const v = R.vaelg(t), u = await R.hentUdsagn(v, { ms: 15000 }); ud.push(v.valg[0].p.navn + ': ' + u.length + ' ' + (u[0] ? u[0].t.slice(0, 60) + ' (' + u[0].kilde.slice(0, 50) + ')' : '')); } return ud.join(' | '); })"""))
        for n, spm in enumerate(SAMTALER):
            if n:
                await page.evaluate("document.getElementById('histBtn')?.click()"); await page.wait_for_selector("#drawer:not(.hidden)", timeout=8000)
                await page.click("#drawer >> text=Ny samtale"); await page.wait_for_timeout(1000)
            for t in spm:
                t0 = time.time()
                await page.evaluate("(t) => { const i = document.querySelector('#input'); i.value = t; i.dispatchEvent(new Event('input')); document.querySelector('#composer').requestSubmit(); }", t)
                svar = None
                for _ in range(150):
                    await page.wait_for_timeout(1000)
                    svar = await page.evaluate("""(t) => import('./core.js').then(({ state }) => { for (const c of state.conversations) { const i = (c.messages || []).findLastIndex((m) => m.role === 'user' && m.content === t); if (i < 0) continue; const m = c.messages[i + 1];
                        if (!m || (!m.done && !m.error)) return null; return { svar: m.content, fejl: m.error?.msg || '', vejet: m.vejet || '', raad: (m.raad || []).map((r) => r.navn), agent: m.agent, model: m.model || m.meta?.model || '', kilder: (m.sources || []).map((s) => s.title) }; } return null; })""", t)
                    if svar: break
                print(f"\n=================== {t}   ({time.time() - t0:.0f} s)")
                if not svar: print("INTET SVAR inden for 150 s"); continue
                print(f"-- agent: {svar['agent']} · model: {svar['model']} · tankegange: {', '.join(svar['raad']) or 'ingen'} · kilder: {svar['kilder']} · {len(svar['svar'].split())} ord")
                if svar["vejet"]: print("-- NOTER:\n" + svar["vejet"] + "\n-- SVAR:")
                print(svar["svar"] or "(tomt)"); 
                if svar["fejl"]: print("FEJL:", svar["fejl"])
                await page.wait_for_timeout(PAUSE * 1000)
        await b.close()
asyncio.run(main())
