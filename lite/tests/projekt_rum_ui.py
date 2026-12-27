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
            assert not p.fejl, p.fejl; assert await p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"); await p.context.close()
        await b.close()
    print("OK: træk, slip, fortryd, find og oprydning i projekter")


if __name__ == "__main__": asyncio.run(main())
