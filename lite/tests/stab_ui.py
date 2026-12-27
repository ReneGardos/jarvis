"""Browsertest: Stabschefen. Siden (anbefalinger, slå op, økonomi, rapport, færdigheder, regler) og kortet i chatten, på telefon og computer.
Serveren er falsk og holder styr på svarene. Kør:  python lite/tests/stab_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, re, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


def rec(i, title, **kw):
    return {"id": i, "title": title, "kind": "x", "source": "app", "priority": "important", "nature": "fact", "area": "pligt", "status": "open", "approval": False, "found": "Mailen “Hvornår kommer I?” kom for 4 dage siden, og du har ikke svaret.", "why": "Det er en, du kender fra dine kunder.",
            "advice": "Jeg skriver et udkast til et svar. Det bliver ikke sendt, før du siger ja.", "benefit": "Ingen venter unødigt på dig.", "evidence": [{"label": "Mail fra anna@nordic.dk, 23/12", "source": "Mail (rene@gmail.com)", "certainty": "external"}],
            "action": {"type": "job", "label": "Skriv et udkast", "agent": "assistant"}, **kw}


class Server:
    def __init__(self):
        self.kald = []
        self.recs = [rec(1, "To aftaler på samme tid 29/12", priority="urgent", area="risiko", source="kalender"), rec(2, "Nordic Kontor venter på svar", source="mail", approval=True),
                     rec(3, "Er regningen fra VVS Fyn kommet to gange?", nature="inferred", action={"type": "open", "go": "bills", "label": "Sammenlign dem"}), rec(4, "Norlys plejer at komme nu", nature="prediction", priority="low")]
        self.vaek, self.level, self.skills = {}, 2, []

    def overview(self):
        return {"recommendations": [r for r in self.recs if r["id"] not in self.vaek], "hours": {"from": "08:00", "to": "17:00", "weekend": False}, "hidden": ["kunde_stille"], "working": [{"id": 10, "goal": "Find et nyt lokale", "status": "waiting_steps", "steps": 4, "steps_done": 1}, {"id": 9, "goal": "Undersøg priser på vinduer", "status": "waiting_approval"}], "done": [{"id": 8, "goal": "Mødebrief til Holm", "status": "succeeded", "finished_at": "2026-12-27T08:00:00Z"}],
                "level": self.level, "levels": [{"id": 0, "navn": "Se og fortælle", "tekst": "Han sætter ikke noget i gang."}, {"id": 1, "navn": "Forberede", "tekst": "Udkast og planer."}, {"id": 2, "navn": "Klare det ufarlige selv", "tekst": "Små ting, der kan laves om."}],
                "fixed": [{"navn": "Altid dig selv", "tekst": "Betaling og sletning."}], "quiet": {"on": True, "from": "22:00", "to": "06:00"}, "at": "2026-12-27T10:14:00Z", "missing": ["kalender"], "snoozed": 1}

    def svar(self, m, p, b):
        self.kald.append((m, p, b))
        if p == "/api/personal/overview": return self.overview()
        if p.startswith("/api/personal/refresh"): return {"refreshed": {}, **self.overview()}
        if (x := re.fullmatch(r"/api/personal/recommendations/(\d+)", p)):
            i = int(x[1])
            if b["what"] == "open": self.vaek.pop(i, None)
            else: self.vaek[i] = b["what"]
            return {"id": i, "status": b["what"], "job_id": 77 if b["what"] == "accept" else None}
        if p == "/api/jobs/77/run": return {"id": 77, "status": "waiting_approval"}
        if p.startswith("/api/personal/context/unlink"): return {"ok": True}
        if p.startswith("/api/personal/context"):
            w = {"rel": "til", "why": "Tilbuddet er skrevet til kunden", "certainty": "verified", "via": "Nordic Kontor", "link": "kunde:k|tilbud:q"}
            return {"node": {"id": "kunde:k", "type": "kunde", "label": "Nordic Kontor"}, "items": [{"id": "tilbud:q", "type": "tilbud", "label": "Tilbud 7", "at": "2026-12-01", "source": "Firma", "certainty": "user", "distance": 1, "path": [w]},
                    {"id": "opgave:t", "type": "opgave", "label": "Ring til Nordic Kontor om vinduer", "at": "2026-12-28", "source": "Opgaver", "certainty": "user", "distance": 1, "path": [{**w, "why": "“Nordic Kontor” står i opgaven", "certainty": "inferred", "link": "kunde:k|opgave:t"}]}],
                    "others": [{"id": "lead:n", "label": "Nordic Lys", "type": "lead"}], "missing": [], "types": {"kunde": "Kunde", "tilbud": "Tilbud", "opgave": "Opgave"}, "certainty": {"inferred": "Sluttet af Jarvis"}, "text": "Kunde: Nordic Kontor"}
        if p == "/api/personal/prepare":
            for i in b["ids"]: self.vaek[i] = "accept"
            return {"jobs": [{"id": i, "job_id": 77} for i in b["ids"]], "skipped": []}
        if p.startswith("/api/personal/plan/commit"): return {"added": len(b["blocks"]), "calendar": "Google Kalender"}
        if p.startswith("/api/personal/plan"):
            t = lambda h: f"2026-12-28T{h}:00+01:00"
            return {"blocks": [{"id": "a", "title": "Skriv tilbud til Holm", "start": t("08:15"), "end": t("09:45"), "why": "Fristen er overskredet", "guess": False, "part": 1, "parts": 1}, {"id": "b", "title": "Ring til banken", "start": t("12:30"), "end": t("13:15"), "why": "Frist i dag", "guess": True, "part": 1, "parts": 1}],
                    "events": [{"id": "e", "title": "Tandlæge", "start": t("10:30"), "end": t("11:15"), "location": "Odense C"}], "unplaced": [{"id": "c", "title": "Årsregnskab", "minutes": 240, "why": "Frist i dag", "late": True}], "missing": [], "days": 1,
                    "timeline": [{"kind": "Dokument", "title": "Opsig senest: Lejekontrakt.pdf", "date": "2026-12-31", "time": "", "go": "docs", "sub": ""}]}
        if p == "/api/plans": return {"id": 78, "status": "queued"}
        if p == "/api/jobs/78/advance": return {"job": {"id": 78}}
        if p == "/api/personal/finance":
            return {"privat": {"forfaldne": [{"id": "s", "kreditor": "SKAT", "beloeb": 1240, "forfald": "2026-12-20"}], "naeste_30_dage": [{"id": "n", "kreditor": "Husforsikring", "beloeb": 3890, "forfald": "2027-01-02"}], "faste": [{"key": "n", "kreditor": "Norlys", "beloeb": 480, "hver": "måned", "naeste": "2027-01-20"}], "faste_pr_maaned": 480, "maaneden": {}},
                    "prognose": [{"maaned": "2026-12", "registreret": 1240, "forventet": 0}, {"maaned": "2027-01", "registreret": 3890, "forventet": 480}, {"maaned": "2027-02", "registreret": 0, "forventet": 480}], "firma": {"faktureret": 25000, "tilgode": 12500, "udgifter": 900}, "budget_navne": ["Mad", "Bolig", "Andet"], "budget": {"Mad": 2000}, "budget_kilde": "regninger", "kategorier": [{"navn": "Mad", "brugt": 1900, "graense": 2000, "tone": "taet", "takt": 2400}], "mangler": ["Saldo, løn og kortkøb: der er ingen bank forbundet, så Jarvis kender dem ikke."]}
        if p.startswith("/api/personal/report"):
            return {"kind": "dag", "title": "Uge 52" if "uge" in p else "Dagsoverblik 27/12", "top": [{"title": "To aftaler på samme tid", "advice": "Find en anden tid"}], "sections": [{"title": "Aftaler", "items": ["kl. 13.00 Tandlæge"], "more": 0}], "missing": [], "text": "Dagsoverblik"}
        if p == "/api/personal/skills/draft":
            return {"navn": "Regning fra Norlys", "beskrivelse": "Læg regningen i Regninger", "mangler": "", "definition": {"trin": ["Find beløb og frist", "Læg den i Regninger"], "vaerktoejer": ["bill_add"], "naar": {"haendelse": "mail", "betingelser": {"match": "all", "rules": []}}, "kontrol": [], "ind": ["fra", "emne"], "ud": "x", "fortryd": "Slet regningen"}}
        if p == "/api/personal/skills" and m == "POST":
            self.skills = [{"id": 5, "status": "draft", "version": 1, "auto": False, "kan_auto": True, "hvorfor_ikke_auto": "", "starter": "Når der kommer en mail, og fra indeholder @norlys.dk", "tal": {"antal": 0}, "proevet": False, "koersler": [], **b}]; return self.skills[0]
        if p == "/api/personal/skills": return {"skills": self.skills, "tools": {"bill_add": {"text": "Læg en regning i listen.", "risk": 1}, "mail_send": {"text": "Send en mail.", "risk": 3}}, "events": {}}
        if p == "/api/personal/skills/5/run":
            self.skills[0].update(status="tested", proevet=True, koersler=[{"id": 1, "status": "ok", "test": True, "version": 1, "reasons": [], "created_at": "2026-12-27T10:00:00Z"}]); return {"execution": 1, "job_id": 77}
        if p == "/api/personal/skills/5" and m == "PATCH":
            self.skills[0].update(b); return self.skills[0]
        if p == "/api/personal/skills/5" and m == "PUT":
            self.skills[0].update(b, status="draft", version=2, proevet=False, auto=False); return self.skills[0]
        if p == "/api/personal/settings":
            self.level = b.get("level", self.level); return {"level": self.level, "quiet": b.get("quiet")}
        return None


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"; f = ROOT / path
    if f.is_file(): await route.fulfill(body=f.read_bytes(), content_type=mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    else: await route.fulfill(status=404, body="")


async def run(p, name, viewport):
    S = Server(); H = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}

    async def ude(route):
        q = route.request
        if "/api/" not in q.url: return await route.abort()
        if q.method == "OPTIONS": return await route.fulfill(status=204, headers=H)
        r = S.svar(q.method, q.url[q.url.index("/api/"):], json.loads(q.post_data) if q.post_data else None)
        return await (route.abort() if r is None else route.fulfill(status=200, headers=H, content_type="application/json", body=json.dumps(r)))
    b = await p.chromium.launch(); ctx = await b.new_context(viewport=viewport, service_workers="block", has_touch=name == "telefon", is_mobile=name == "telefon")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page(); page.set_default_timeout(20000); errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
    await page.route("**/*", ude); await page.route(BASE + "**", serve)
    await page.goto(BASE + "index.html"); await page.wait_for_function("document.querySelector('#view')?.children.length > 0", timeout=90000); await page.wait_for_timeout(800)
    await page.evaluate("""async () => { const C = await import('./core.js'), s = C.state; s.settings.wlStarted = true; s.settings.newsSeen = 9999; s.settings.kcHome = false; s.settings.forbind = { dismissed: true, seen: true }; C.save('settings'); (await import('./app.js')).go('stab'); }""")

    async def billede(n):
        await page.wait_for_function("!document.querySelector('.vt-enter')?.getAnimations().length")     # sidens egen overgang er slut
        smal = await page.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert smal[0] <= smal[1], (n, smal)
        smaa = await page.evaluate("[...document.querySelectorAll('.st-side button, .st-side summary')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 34 && !b.classList.contains('st-link')).map((b) => b.innerText)"); assert not smaa, (n, smaa)
        if OUT: await page.wait_for_timeout(350); await page.screenshot(path=str(OUT / f"stab-{n}-{name}.png"), full_page=True)
    fane = lambda t: page.locator("#stF button", has_text=t).click()
    # Overblik: vigtigst først, første foldet ud, kilde og manglende kilde vises
    await page.wait_for_function("document.querySelectorAll('.st-r').length === 4 && /Sidst gennemgået/.test(document.querySelector('#stNaar').innerText)")
    t = await page.inner_text("#stUd")
    for x in ("To aftaler på samme tid", "Bygger på", "Mail fra anna@nordic.dk", "Ikke med lige nu: kalender", "1 ting er lagt til senere", "Venter på dit ja", "Forudsigelse"): assert x in t, (x, t)
    await billede("overblik")
    # Nej tak + fortryd
    await page.locator('.st-r[data-rid="1"] [data-stab=reject]').click(); await page.wait_for_function("document.querySelectorAll('.st-r').length === 3")
    await page.click("#wlSnack button"); await page.wait_for_function("document.querySelectorAll('.st-r').length === 4")
    # Ja med en besked og en valgt agent: opgaven startes, og kortet siger det
    k = page.locator('.st-r[data-rid="2"]'); await k.locator("summary").first.click(); await k.locator(".st-ret summary").click(); await k.locator("[data-note]").fill("Skriv, at vi kommer torsdag"); await k.locator("[data-agent]").select_option("secretary")
    await k.locator("[data-stab=accept]").click(); await page.wait_for_function("document.querySelector('.st-r[data-rid=\"2\"]')?.innerText.includes('Sat i gang') || !document.querySelector('.st-r[data-rid=\"2\"]')")
    ja = [b for m, p, b in S.kald if p.endswith("/recommendations/2")]; assert ja == [{"what": "accept", "note": "Skriv, at vi kommer torsdag", "agent": "secretary"}], ja
    await page.wait_for_timeout(300); assert ("POST", "/api/jobs/77/run", {}) in S.kald
    # Et større mål, og flere ting klar på én gang
    await page.fill("#stMaal input", "Find et nyt lokale til firmaet"); await page.click("#stMaal button"); await page.wait_for_timeout(500); assert ("POST", "/api/plans", {"goal": "Find et nyt lokale til firmaet"}) in S.kald and "1 af 4 trin" in await page.inner_text("#stUd")
    S.vaek.clear(); S.recs[3]["action"] = {"type": "job", "label": "Undersøg"}; await page.click("#stNy"); await page.wait_for_selector("[data-stab=alt]"); await page.click("[data-stab=alt]"); await page.wait_for_timeout(500)
    assert [b for m, p, b in S.kald if p.endswith("/prepare")] == [{"ids": [1, 2, 4]}]
    # Plan: vælg en ting fra, og læg resten i kalenderen
    await fane("Plan"); await page.wait_for_selector("[data-blok]"); await billede("plan"); await page.locator("[data-blok]").nth(1).uncheck(); await page.click("[data-stab=kalender]"); await page.wait_for_timeout(300)
    assert [[x["title"] for x in b["blocks"]] for m, p, b in S.kald if p.endswith("/plan/commit")] == [["Skriv tilbud til Holm"]]
    # Hjem: indkøb, fast pligt og rejse
    await fane("Hjem"); await page.fill('[data-nyt=indkoeb] [name=navn]', "mælk og brød"); await page.press('[data-nyt=indkoeb] [name=navn]', "Enter"); await page.wait_for_function("document.querySelectorAll('[data-hj=hak]').length === 2")
    await page.locator("[data-hj=hak]").first.click(); assert await page.locator("[data-hj=hak].on").count() == 1
    await page.locator(".st-ret summary", has_text="fast pligt").click(); await page.fill('[data-nyt=fast] [name=navn]', "Skift filter"); await page.fill('[data-nyt=fast] [name=sidst]', "2026-01-01"); await page.click('[data-nyt=fast] [type=submit]'); await page.wait_for_selector("[data-hj=gjort]"); assert "Skulle være gjort" in await page.inner_text("#stUd")
    await page.locator(".st-ret summary", has_text="rejse").click(); await page.fill('[data-nyt=rejse] [name=navn]', "Rom"); await page.fill('[data-nyt=rejse] [name=fra]', "2030-01-02"); await page.click('[data-nyt=rejse] [type=submit]'); await page.wait_for_selector("[data-hj=pak]"); await billede("hjem")
    await page.click("[data-hj=gjort]"); assert "Næste gang" in await page.inner_text("#stUd")
    # Slå op: gæt kan skilles ad og fortrydes
    await fane("Slå op"); await page.fill("#stSoeg input", "nordic"); await page.press("#stSoeg input", "Enter"); await page.wait_for_selector(".st-c li"); await billede("opslag")
    assert await page.locator("[data-stab=skil]").count() == 1; await page.click("[data-stab=skil]"); await page.wait_for_function("[...document.querySelectorAll('.st-c li')].filter((l) => l.offsetParent).length === 1")
    await page.click("#wlSnack button"); await page.wait_for_function("[...document.querySelectorAll('.st-c li')].filter((l) => l.offsetParent).length === 2")
    await fane("Økonomi"); await page.wait_for_selector(".st-tal"); assert "ingen bank forbundet" in await page.inner_text("#stUd"); await page.locator(".st-ret summary", has_text="budgettet").click(); await page.fill("#stBud [name=Bolig]", "8000"); await billede("oekonomi"); await page.click("#stBud button"); await page.wait_for_timeout(200); assert any((b or {}).get("budget") == {"Mad": 2000, "Bolig": 8000} for m, p, b in S.kald if p.endswith("/settings"))
    await fane("Rapport"); await page.wait_for_selector(".st-top"); await page.click("[data-p=uge]"); await page.wait_for_function("document.querySelector('#stUd').innerText.includes('Uge 52')"); await billede("rapport")
    # Færdigheder: beskriv → udkast → gem → prøv → slå til → kør selv → ret giver ny version
    await fane("Færdigheder"); await page.fill("#stW", "Hver gang jeg får en regning fra Norlys, så læg den i Regninger"); await page.click("#stLaer [type=submit]"); await page.wait_for_selector("[data-stab=gem]"); await billede("udkast")
    await page.click("[data-stab=gem]"); await page.wait_for_selector("[data-sid]"); await page.locator("[data-sid] > summary").click(); assert not await page.locator("[data-stab=til]").count()
    page.once("dialog", lambda d: asyncio.ensure_future(d.accept("Faktura fra Norlys på 480 kr."))); await page.click("[data-stab=proev]"); await page.wait_for_function("document.querySelector('[data-sid]').innerText.includes('Prøvet')")
    assert [b for m, p, b in S.kald if p.endswith("/skills/5/run")][0] == {"test": True, "data": {"eksempel": "Faktura fra Norlys på 480 kr."}}
    if not await page.locator("[data-sid][open]").count(): await page.locator("[data-sid] > summary").click()
    await page.click("[data-stab=til]"); await page.wait_for_function("document.querySelector('[data-sid]').innerText.includes('Slået til')")
    if not await page.locator("[data-sid][open]").count(): await page.locator("[data-sid] > summary").click()
    await page.check("[data-stab-auto]"); await page.wait_for_timeout(200); assert S.skills[0]["auto"] is True; await billede("faerdighed")
    await page.click("[data-stab=ret]"); await page.wait_for_selector("#stRet"); await page.fill("#stRet [name=trin]", "Find beløbet\n\nLæg den i Regninger"); await billede("ret"); await page.click("#stRet [type=submit]"); await page.wait_for_function("document.querySelector('[data-sid]')?.innerText.includes('Version 2')")
    assert S.skills[0]["definition"]["trin"] == ["Find beløbet", "Læg den i Regninger"] and S.skills[0]["definition"]["vaerktoejer"] == ["bill_add"]
    await fane("Regler"); await page.wait_for_selector("[name=stLv]"); await page.locator(".st-lv").nth(1).click(); await page.fill("#stTil", "07:00"); await page.wait_for_timeout(300)
    assert S.level == 1 and any((b or {}).get("quiet", {}).get("to") == "07:00" for m, p, b in S.kald if p.endswith("/settings")); await billede("regler")
    # Chatten: sætningen giver kortet uden AI, og knappen på det virker
    S.vaek.clear(); await page.evaluate("import('./app.js').then((A) => A.go('chat'))"); await page.wait_for_selector("#input"); await page.fill("#input", "Hvem mangler jeg at svare?"); await page.press("#input", "Enter")
    await page.wait_for_selector("#chat .st-r"); assert await page.locator("#chat .st-r").count() == 1 and "Nordic Kontor venter på svar" in await page.inner_text("#chat"); await page.wait_for_timeout(500)
    if OUT: await page.screenshot(path=str(OUT / f"stab-chat-{name}.png"))
    await page.click("#chat [data-stab=done]"); await page.wait_for_function("document.querySelector('#chat').innerText.includes('Der er ikke mere lige nu')"); assert S.vaek == {2: "done"}
    assert not errors, errors; await b.close(); print("ok", name)


async def main():
    if OUT: OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}); await run(p, "computer", {"width": 1280, "height": 860})
asyncio.run(main())
