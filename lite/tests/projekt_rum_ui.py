"""Projektsiden: træk ting rundt med mus og finger, slip i bakken, fortryd, find i alt, vælg flere og lad Jarvis rydde op."""
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import projekt_ui as T
from playwright.async_api import async_playwright

FIL = lambda i, t, x="": {"id": i, "folder": "f1", "kind": "file", "title": t, "text": x, "createdAt": 1766700000000}
START = {"settings": {"cadProjects": [T.PLAN("p1", "Stueplan")]}, "knowledge": [FIL("k1", "Tilbud fra tømrer.pdf", "Vi lægger taget for 88.000 kr. inkl. stillads og bortkørsel."), FIL("k2", "Entreprisekontrakt.pdf"), FIL("k3", "Noter.txt", "Naboen hedder Bent")],
         "tasks": [{"id": "t1", "folder": "f1", "title": "Bestil vinduer", "due": "2020-01-01", "done": False, "createdAt": 1}],
         "folders": [{"id": "f1", "name": "Danmarksgade", "type": "byggesag", "createdAt": 1, "updatedAt": 1, "ting": [{"k": "tegning", "id": "p1", "at": 1}], "budget": [{"id": "b1", "tekst": "Advokat", "beloeb": 25000}],
                      "mapper": [{"id": "o", "navn": "Økonomi", "t": 1}, {"id": "a", "navn": "Aftaler", "t": 1}, {"id": "te", "navn": "Tegninger", "t": 1}]}]}
MIDT = "(s) => document.querySelector(s).scrollIntoView({ block: 'center' })"
plads = lambda p: T.hent(p, "s.folders[0].plads || {}")


async def midt(p, sel):
    b = await p.locator(sel).first.bounding_box(); assert b, sel
    return b["x"] + min(90, b["width"] / 2), b["y"] + b["height"] / 2


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        for navn, vp in (("telefon", {"width": 390, "height": 844}), ("ipad", {"width": 1024, "height": 1180})):
            p = await T.person(b, T.Server(), 1, vp, START); aabn = "import('./samtaler-ui.js').then((m) => m.openProject('f1'))"
            await p.evaluate(aabn); await p.wait_for_selector("#pvFiles li"); await p.wait_for_timeout(300); await T.billede(p, f"rum-{navn}")
            assert "over fristen" in await p.inner_text("#pjNu") and await p.locator(".pj-plan path").count() == 1
            # Mus: træk en fil hen på en mappe i bakken, og fortryd
            await p.evaluate(MIDT, "li[data-traek='fil:k3']"); x, y = await midt(p, "li[data-traek='fil:k3']"); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 5, y + 20, steps=4); await p.wait_for_selector(".pj-bakke"); await p.wait_for_timeout(250)
            x, y = await midt(p, ".pj-bakke [data-slip=a]"); await p.mouse.move(x, y, steps=5); assert await p.locator(".pj-bakke .pj-her").count() == 1; await T.billede(p, f"traek-{navn}"); await p.mouse.up()
            assert await plads(p) == {"fil:k3": "a"} and await p.locator(".pj-bakke, .pj-spoeg").count() == 0 and await p.locator("dialog[open]").count() == 0, "et træk må ikke åbne filen"
            await p.click(".pj-fort button"); assert await plads(p) == {}
            # Finger: et kort sving ruller, et hold trækker
            c = await p.context.new_cdp_session(p)
            async def finger(sel, til, hold):
                await p.evaluate(MIDT, sel); x, y = await midt(p, sel); t = lambda n, X, Y: c.send("Input.dispatchTouchEvent", {"type": n, "touchPoints": [] if n == "touchEnd" else [{"x": X, "y": Y}]})
                await t("touchStart", x, y); await p.wait_for_timeout(hold)
                if til:
                    await t("touchMove", x + 2, y + 12); await p.wait_for_timeout(250); X, Y = await midt(p, til)
                else: X, Y = x, y - 160
                for i in range(1, 7): await t("touchMove", x + (X - x) * i / 6, y + (Y - y) * i / 6); await p.wait_for_timeout(16)
                await t("touchEnd", 0, 0); await p.wait_for_timeout(250)
            await finger("li[data-traek='fil:k3']", None, 20); assert await plads(p) == {}, "rul må ikke flytte noget"
            await finger("li[data-traek='fil:k3']", ".pj-bakke [data-slip=o]", 420); assert await plads(p) == {"fil:k3": "o"}, await plads(p)
            # En mappe ind i en anden mappe, men aldrig ind i sig selv
            await finger("[data-traek='mappe:te']", ".pj-bakke [data-slip=o]", 420); assert await T.hent(p, "s.folders[0].mapper.find((m) => m.id === 'te').over") == "o"
            await p.click(".pj-fort button"); assert not await T.hent(p, "s.folders[0].mapper.find((m) => m.id === 'te').over")
            # Jarvis rydder op – først når man siger ja
            await p.click("#pjRydSe"); assert "Entreprisekontrakt" in await p.inner_text(".pj-ryd"); await T.billede(p, f"ryd-{navn}"); await p.click("#pjRyd")
            assert await plads(p) == {"fil:k3": "o", "fil:k1": "o", "fil:k2": "a", "tegning:p1": "te"} and await p.locator(".pj-ryd").count() == 0
            # Vælg flere og flyt dem samlet
            await p.click("#pjVaelg"); await p.click("[data-aabn='fil:k1']"); await p.click("[data-aabn='fil:k3']"); assert "2 valgt" in await p.inner_text(".pj-valgbar"); await T.billede(p, f"valg-{navn}")
            await p.click("#pjFlytValgte"); await p.click("#pjDlg [data-til=a]"); q = await plads(p); assert q["fil:k1"] == q["fil:k3"] == "a"
            # Find: ordet står kun inde i filen
            await p.fill("#pjQ", "stillads"); await p.wait_for_selector("#pjFund [data-fund=ting]"); assert "Tilbud fra tømrer" in await p.inner_text("#pjFund") and await p.inner_text("#pjFund mark") == "stillads"; await T.billede(p, f"find-{navn}")
            await p.click("#pjFund [data-fund=ting]"); await p.wait_for_selector("#pjDlg[open]"); assert "88.000" in await p.inner_text("#pjDlg"); await p.click("#pjDlg [data-luk]")
            await p.fill("#pjQ", "advokat"); await p.click("#pjFund [data-fund=budget]"); assert await p.input_value("#pjQ") == "" and await p.is_visible("#pjBudget")
            await p.click("#pjVis"); assert await p.locator("#pvFiles.pj-kort").count() == 1; await p.evaluate("scrollTo(0,0)"); await T.billede(p, f"kort-{navn}")
            # Med ord
            await T.sig(p, "Find kontrakten i projektet Danmarksgade"); await p.wait_for_timeout(500); assert "Entreprisekontrakt" in await p.inner_text("#pjFund")
            # Rækkefølge: træk en fil hen over en anden i samme mappe
            await p.evaluate(aabn); await p.wait_for_selector("#pvFiles li")
            if await p.locator("#pvFiles.pj-kort").count(): await p.click("#pjVis")
            nr = lambda: p.evaluate("[...document.querySelectorAll('[data-mappe=a] li')].map((x) => x.dataset.traek)"); foer = await nr(); assert len(foer) == 3
            await p.evaluate(MIDT, f"li[data-traek='{foer[2]}']"); x, y = await midt(p, f"li[data-traek='{foer[2]}']"); X, Y = await midt(p, f"li[data-traek='{foer[0]}']")
            await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y - 20, steps=3); await p.mouse.move(X, Y - 15, steps=6); assert await p.locator(".pj-foer").count() == 1; await T.billede(p, f"raekke-{navn}"); await p.mouse.up()
            assert await nr() == [foer[2], foer[0], foer[1]]; await p.click(".pj-fort button"); assert await nr() == foer
            # Jarvis finder beløb og frist i en ny fil; kontakten kan ringes op
            await p.set_input_files("#pvFile", [{"name": "Tilbud på vinduer.txt", "mimeType": "text/plain", "buffer": "Samlet pris inkl. moms 46.500 kr.\nTilbuddet er gyldigt til 15. januar 2031.\nTlf. 20 30 40 50".encode()}])
            await p.wait_for_selector(".pj-fundet"); assert "46.500 kr." in await p.inner_text(".pj-fundet") and "15. januar 2031" in await p.inner_text(".pj-fundet"); await p.evaluate(MIDT, ".pj-fundet"); await T.billede(p, f"fundet-{navn}")
            await p.click("#pjFundAlle"); assert "71.500" in await p.inner_text("#pjBudget") and "Svar på: Tilbud på vinduer" in await p.inner_text("#pjTodo") and await p.locator(".pj-fundet").count() == 0
            assert await p.get_attribute("#pjKon a", "href") == "tel:+4520304050"
            # Overblik: AI-svaret vises, og et næste skridt bliver til en opgave
            await p.evaluate("import('./projekt-ui.js').then((m) => m.proevGenerate(async (m2) => { globalThis.sendt = m2[1].content; return JSON.stringify({ status: 'Tilbuddene er hentet.', mangler: ['Byggetilladelse <img src=x onerror=alert(1)>'], naeste: ['Ring til kommunen'] }); }))")
            await p.click("#pjOb"); await p.wait_for_selector("[data-obopg]"); assert "46.500" in await p.evaluate("sendt") and await p.locator("#pjOverblik img").count() == 0; await p.evaluate("scrollTo(0,0)"); await T.billede(p, f"overblik-{navn}")
            await p.click("[data-obopg]"); assert "Ring til kommunen" in await p.inner_text("#pjTodo") and await p.locator("[data-obopg]").count() == 0
            # Fremviser: bladr mellem filerne i mappen, og gå til det fundne ord
            await p.click("[data-mappe=a] [data-aabn^=fil]"); await p.wait_for_selector(".pd-blad"); t0 = await p.inner_text("#pjDlg h2"); await p.click("[data-blad='1']"); await p.wait_for_timeout(200); assert await p.inner_text("#pjDlg h2") != t0; await p.click("#pjDlg [data-luk]")
            await p.fill("#pjQ", "stillads"); await p.click("#pjFund [data-fund=ting]"); assert await p.inner_text(".pd-tekst mark") == "stillads"; await T.billede(p, f"fremviser-{navn}"); await p.click("#pjDlg [data-luk]")
            # Tidslinjen viser opgaverne; et tryk åbner opgaven, og fristen kan flyttes
            await p.fill("#pjQ", ""); await p.wait_for_selector("#pjTid [data-tid]"); assert await p.locator("#pjTid [data-tid]").count() == 2 and "over" in await p.inner_text("#pjTid .sent")
            await p.evaluate(MIDT, "#pjTid"); await T.billede(p, f"tid-{navn}"); await p.click("#pjTid [data-tid='opgave:t1']"); await p.fill("#opD", "2031-02-01"); await p.fill(".pd-kf textarea", "Husk mål <b>x</b>"); await p.press(".pd-kf textarea", "Enter"); await p.wait_for_selector(".pd-kl li"); assert await p.locator(".pd-kl b").count() == 0
            await T.billede(p, f"opgave-{navn}"); await p.click("#opF [type=submit]"); await p.wait_for_function("!document.querySelector('#pjTid .sent')"); assert (await T.hent(p, "s.tasks.find((t) => t.id === 't1').due"))[:10] == "2031-02-01"
            # Fjern en opgave, og fortryd
            await p.click("[data-opgmenu=t1]"); await p.click("#opX"); assert not await T.hent(p, "s.tasks.some((t) => t.id === 't1')"); await p.click(".pj-fort button"); assert await T.hent(p, "s.tasks.some((t) => t.id === 't1')")
            # Sammenlign to tilbud, og gem svaret i projektet
            await p.evaluate("import('./projekt-ui.js').then((m) => m.proevGenerate(async (x) => { globalThis.sendt = x[1].content; return JSON.stringify({ raekker: [{ emne: 'Stillads', v: ['Er med', 'Står der ikke'] }], forskel: 'Kun det ene har stillads med.', spoerg: ['Er moms med?'] }); }))")
            await p.evaluate("import('./core.js').then((c) => { c.state.knowledge.find((k) => k.id === 'k1').text = 'Samlet pris 88.000 kr. inkl. moms og stillads'; c.save('knowledge'); })"); await p.evaluate(aabn); await p.click("[data-sammentilbud]"); await p.wait_for_selector(".pd-sam td"); x = await p.inner_text(".pd-sam"); assert "88.000 kr." in x and "46.500 kr." in x and "Er med" in x; await T.billede(p, f"sammenlign-{navn}")
            n = await p.locator("#pvFiles li").count(); await p.click("#pdGemS"); await p.wait_for_function(f"document.querySelectorAll('#pvFiles li').length === {n + 1}")
            # Forløbet krydser selv af, og et trin kan sættes som klaret
            await p.evaluate(aabn); await p.wait_for_selector(".pj-forloeb"); assert await p.locator(".pj-fl button").count() == 5; await p.click("[data-fase='0']"); assert "Stueplan" in await p.inner_text(".pj-trin"); await p.click("[data-fase='1']"); await p.click("[data-trin=lokalplan]"); await p.click("[data-g=nej]"); assert "Ikke relevant" in await p.inner_text(".pj-trin")
            # Det vigtigste kan udsættes til i morgen, og det kan fortrydes
            t1 = await p.inner_text(".pj-1 h2"); await p.evaluate("scrollTo(0,0)"); await T.billede(p, f"hjerne-{navn}"); await p.click("[data-senere]"); assert await p.locator(".pj-1 h2").count() == 0 or await p.inner_text(".pj-1 h2") != t1; await p.click(".pj-fort button"); assert await p.inner_text(".pj-1 h2") == t1
            # Et spørgsmål besvares på siden med kilde, og svaret kan ikke køre kode
            await p.evaluate("import('./projekt-ui.js').then((m) => m.proevGenerate(async (x, o) => { globalThis.sendt = x[0].content; o.onToken('Taget'); return 'Taget koster **88.000 kr.** ifølge Tilbud fra tømrer.pdf. <img src=x onerror=globalThis.ond=1>'; }))")
            await p.fill("#pjQ", "Hvad koster taget?"); await p.press("#pjQ", "Enter"); await p.wait_for_selector(".pj-svk"); assert "88.000 kr." in await p.inner_text(".pj-sva") and "88.000" in await p.evaluate("sendt") and await p.locator(".pj-svk button").count() == 1 and not await p.evaluate("globalThis.ond"); await T.billede(p, f"svar-{navn}")
            # Et kendt ønske udføres på siden uden at gå til chatten
            await p.fill("#pjQ", "Tilføj 9.000 kr. til maling i budgettet"); await p.press("#pjQ", "Enter"); await p.wait_for_function("document.querySelector('.pj-sva')?.innerText.includes('Maling')"); assert await p.evaluate("document.body.dataset.tab") == "project" and "Maling" in await p.inner_text("#pjBudget"); await p.click("#pjSvarLuk")
            # Slået til: Jarvis ordner en ny fil selv, skriver det ned, og det hele kan fortrydes
            await p.click("#pjAuto"); await p.set_input_files("#pvFile", [{"name": "Faktura maler.txt", "mimeType": "text/plain", "buffer": "At betale 7.250 kr. Betales senest 3. marts 2031".encode()}]); await p.wait_for_selector(".pj-log li")
            q = await T.hent(p, "[Object.entries(s.folders[0].plads).filter(([k, v]) => v === 'o').length, s.folders[0].budget.some((b) => b.beloeb === 7250), s.tasks.some((t) => t.title.startsWith('Betal: Faktura'))]"); assert q[0] >= 1 and q[1:] == [True, True], q; await p.evaluate(MIDT, "#pjAuto"); await T.billede(p, f"selv-{navn}")
            await p.wait_for_timeout(200); await p.click(".pj-fort button"); assert await T.hent(p, "[s.folders[0].budget.some((b) => b.beloeb === 7250), s.tasks.some((t) => t.title.startsWith('Betal: Faktura'))]") == [False, False] and "maler" not in await p.inner_text(".pj-ryd")
            if navn == "telefon": await p.evaluate("scrollTo(0,0)"); await p.click("[data-hop=pjBudget]"); await p.wait_for_timeout(900); y = (await p.locator("#pjBudget").bounding_box())["y"]; assert 60 < y < 500, y; await T.billede(p, "hop")
            assert not p.fejl, p.fejl; assert await p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"); await p.context.close()
        await b.close()
    print("OK: træk, slip, fortryd, find og oprydning i projekter")


if __name__ == "__main__": asyncio.run(main())
