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
        self.kald, self.trin = [], 1
        self.recs = [rec(1, "To aftaler på samme tid 29/12", priority="urgent", area="risiko", source="kalender"), rec(2, "Nordic Kontor venter på svar", source="mail", approval=True),
                     rec(3, "Er regningen fra VVS Fyn kommet to gange?", nature="inferred", action={"type": "open", "go": "bills", "label": "Sammenlign dem"}), rec(4, "Norlys plejer at komme nu", nature="prediction", priority="low")]
        self.vaek, self.level, self.skills = {}, 2, []

    def overview(self):
        aabne = [r for r in self.recs if r["id"] not in self.vaek]
        return {"recommendations": aabne, "cases": [{"id": "kunde:k", "label": "Nordic Kontor", "type": "kunde", "ids": [2, 5], "prepare": 2, "priority": "important"}] if {2, 5} <= {r["id"] for r in aabne} else [], "hours": {"from": "08:00", "to": "17:00", "weekend": False}, "hidden": ["kunde_stille"], "base": "", "working": [{"id": 10, "goal": "Find et nyt lokale", "status": "waiting_steps", "steps": 4, "steps_done": self.trin}, {"id": 9, "goal": "Undersøg priser på vinduer", "status": "waiting_approval"}], "done": [{"id": 8, "goal": "Mødebrief til Holm", "status": "succeeded", "finished_at": "2026-12-27T08:00:00Z"}],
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
        if p.startswith("/api/personal/now"):
            m = int(p.split("=")[1]) if "=" in p else 95
            return {"headline": "Én aftale resten af dagen, 5 t ledig arbejdstid. Det, der har frist nu, tager 1 t 30 min, så det kan nås.", "window": m, "until": {"title": "Tandlæge", "start": "2026-12-28T10:30:00+01:00", "travel": True}, "on": None, "calm": False, "text": "Skriv tilbud til Holm.", "missing": [],
                    "best": {"type": "opgave", "id": "t1", "title": "Skriv tilbud til Holm", "minutes": 90, "basis": "lignende", "score": 60, "why": ["Fristen er overskredet"]}, "others": [{"type": "anbefaling", "id": 2, "title": "Nordic Kontor venter på svar", "minutes": 2, "basis": "skoen", "score": 40, "why": ["Nogen venter på dig", "Du skal kun sige ja"]}],
                    "load": [{"date": f"2026-12-{28 + n}", "free": 300 - 60 * n, "busy": 60, "due": [90, 0, 400, 30][n]} for n in range(4)], "short": {"date": "2026-12-30", "minutes": 100, "tasks": [], "guessed": 1}, "evening": True, "fix": {"solved": True, "moves": [{"id": "t2", "title": "Ryd op i arkivet", "minutes": 100, "from": "2026-12-30", "to": "2027-01-04"}]}}
        if p.startswith("/api/personal/documents/changes"): return {"old": "Lejekontrakt.pdf", "new": "Lejekontrakt v2.pdf", "text": "2 ændringer fra Lejekontrakt.pdf til Lejekontrakt v2.pdf. 1 handler om beløb eller datoer.", "names": {"beloeb": "Beløb"}, "more": 0, "changes": [{"kind": "beloeb", "before": "Huslejen er 8.000 kr. om måneden", "after": "Huslejen er 9.500 kr. om måneden"}, {"kind": "tekst", "before": "Husdyr er tilladt", "after": ""}]}
        if p == "/api/personal/close": return {"done": [{"id": "t1", "title": "Skriv tilbud til Holm", "minutes": 25}], "minutes": 25, "left": [{"id": "t3", "title": "Årsregnskab", "minutes": 240, "to": "2026-12-29", "room": True}], "first": {"title": "Tandlæge", "start": "2026-12-28T10:30:00+01:00"}, "missing": []}
        if p == "/api/personal/case":
            for i in b["ids"]: self.vaek[i] = "accept"
            return {"job_id": 77, "ids": b["ids"]}
        if p.startswith("/api/personal/finance/afford"): return {"svar": "stramt", "tekst": "Det bliver stramt. Når 5.000 kr. er brugt, er der kun 400 kr. tilbage omkring 2/1.", "usikkert": ["Jeg kender ingen fast indkomst."]}
        if p == "/api/personal/prepare":
            for i in b["ids"]: self.vaek[i] = "accept"
            return {"jobs": [{"id": i, "job_id": 77} for i in b["ids"]], "skipped": []}
        if p.startswith("/api/personal/plan/commit"): return {"added": len(b["blocks"]), "calendar": "Google Kalender"}
        if p.startswith("/api/personal/plan"):
            t = lambda h: f"2026-12-28T{h}:00+01:00"
            return {"blocks": [{"id": "a", "title": "Skriv tilbud til Holm", "start": t("08:15"), "end": t("09:45"), "why": "Fristen er overskredet", "guess": False, "minutes": 90, "late": True, "part": 1, "parts": 1}, {"id": "b", "title": "Ring til banken", "start": t("12:30"), "end": t("13:15"), "why": "Frist i dag", "guess": True, "part": 1, "parts": 1}],
                    "events": [{"id": "e", "title": "Tandlæge", "start": t("10:30"), "end": t("11:15"), "location": "Odense C"}], "unplaced": [{"id": "c", "title": "Årsregnskab", "minutes": 240, "why": "Frist i dag", "late": True}], "missing": [], "days": 1,
                    "timeline": [{"kind": "Dokument", "title": "Opsig senest: Lejekontrakt.pdf", "date": "2026-12-31", "time": "", "go": "docs", "sub": ""}]}
        if p == "/api/plans": return {"id": 78, "status": "queued"}
        if p == "/api/jobs/78/advance": return {"job": {"id": 78}}
        if p == "/api/personal/finance":
            return {"privat": {"forfaldne": [{"id": "s", "kreditor": "SKAT", "beloeb": 1240, "forfald": "2026-12-20"}], "naeste_30_dage": [{"id": "n", "kreditor": "Husforsikring", "beloeb": 3890, "forfald": "2027-01-02"}], "faste": [{"key": "n", "kreditor": "Norlys", "beloeb": 480, "hver": "måned", "naeste": "2027-01-20"}], "faste_pr_maaned": 480, "maaneden": {}},
                    "prognose": [{"maaned": "2026-12", "registreret": 1240, "forventet": 0}, {"maaned": "2027-01", "registreret": 3890, "forventet": 480}, {"maaned": "2027-02", "registreret": 0, "forventet": 480}], "firma": {"faktureret": 25000, "tilgode": 12500, "udgifter": 900}, "flow": {"start": 9000, "kilde": "dig", "fra": "2026-12-27", "dagligt": None, "usikkert": ["Jeg kender ingen fast indkomst."], "poster": [{"dato": "2026-12-27", "hvem": "SKAT", "beloeb": -1240, "slags": "regning"}, {"dato": "2027-01-02", "hvem": "Husforsikring", "beloeb": -8900, "slags": "regning"}], "lavest": {"dato": "2027-01-02", "saldo": -1140}, "dage": [{"dato": f"2027-01-{n:02}", "saldo": 7760 if n < 2 else -1140} for n in range(1, 32)]}, "budget_navne": ["Mad", "Bolig", "Andet"], "budget": {"Mad": 2000}, "budget_kilde": "regninger", "kategorier": [{"navn": "Mad", "brugt": 1900, "graense": 2000, "tone": "taet", "takt": 2400}], "mangler": ["Saldo, løn og kortkøb: der er ingen bank forbundet, så Jarvis kender dem ikke."]}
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
    await page.wait_for_function("document.querySelectorAll('.st-r[data-rid]').length === 4 && /Sidst gennemgået/.test(document.querySelector('#stNaar').innerText)")
    t = await page.inner_text("#stUd")
    for x in ("To aftaler på samme tid", "Bygger på", "Mail fra anna@nordic.dk", "Ikke med lige nu: kalender", "1 ting er lagt til senere", "Venter på dit ja", "Forudsigelse"): assert x in t, (x, t)
    await billede("overblik")
    # Lige nu: start, klaret (med målt tid), noget andet, og ugen der ikke går op
    await page.evaluate("import('./core.js').then((C) => { C.state.tasks.push({ id: 't1', title: 'Skriv tilbud til Holm', due: '2026-12-26' }, { id: 't2', title: 'Ryd op i arkivet', due: '2026-12-30' }, { id: 't3', title: 'Årsregnskab', due: '2026-12-27' }); })")
    await page.wait_for_selector(".st-best"); await page.click(".st-uge summary"); n = await page.inner_text("[data-nu]"); assert "som lignende opgaver plejer" in n and "af sted til" in n and "Det går ikke op" in n, n
    await page.click("[data-stab=nustart]"); await page.wait_for_selector("[data-stab=nustop]"); await page.evaluate("import('./core.js').then((C) => { C.state.tasks.find((t) => t.id === 't1').startet -= 25 * 60000; })"); await page.click("[data-stab=nuklar]")
    await page.wait_for_function("document.querySelector('.st-best')?.innerText.includes('Nordic Kontor')"); assert await page.evaluate("import('./core.js').then((C) => { const t = C.state.tasks.find((t) => t.id === 't1'); return [t.done, t.brugt, t.startet ?? null]; })") == [True, 25, None]
    await page.click("[data-stab=nuvis]"); await page.wait_for_selector('.st-r[data-rid="2"][open]'); await page.locator('.st-r[data-rid="2"] > summary').click()
    await page.click("[data-stab=nuandet]"); await page.wait_for_function("document.querySelector('[data-nu]').innerText.includes('Der er ikke mere lige nu')"); await page.click("[data-min='30']"); await page.wait_for_selector(".st-best"); assert any(p.endswith("/now?minutes=30") for _, p, _ in S.kald)
    # Ugen går ikke op: flyt med ét tryk, og fortryd
    due = "import('./core.js').then((C) => ['t2', 't3'].map((i) => C.state.tasks.find((t) => t.id === i).due))"
    await page.click("[data-stab=nufix]"); await page.wait_for_function("document.querySelector('#wlSnack')?.innerText.includes('1 opgave er flyttet')"); assert await page.evaluate(due) == ["2027-01-04", "2026-12-27"]
    # Luk dagen: resten får en dag med plads
    await page.wait_for_selector("[data-stab=nuluk]"); await page.click("[data-stab=nuluk]"); await page.wait_for_selector("[data-luk]"); await billede("luk"); await page.click("[data-stab=nuflyt]"); await page.wait_for_function("document.querySelector('[data-luk]')?.innerText.includes('Dagen er lukket')"); assert await page.evaluate(due) == ["2027-01-04", "2026-12-29"]
    # Agenternes arbejde følger med af sig selv
    S.trin = 3; await page.wait_for_function("document.querySelector('#stArb').innerText.includes('3 af 4 trin')", timeout=25000); S.trin = 1; await page.locator("[data-job] > summary").first.click(); assert "Se det hele" in await page.inner_text("#stArb")
    # Du venter på
    await page.locator("[data-hjem=venter] summary").click(); await page.fill("[data-nyt=venter] [name=hvem]", "Anna"); await page.fill("[data-nyt=venter] [name=dato]", "2026-01-05"); await page.click("[data-nyt=venter] [type=submit]"); await page.wait_for_selector("[data-hj=svaret]"); assert "Tid til at følge op" in await page.inner_text("[data-hjem=venter]"); await page.click("[data-hj=svaret]"); assert not await page.locator("[data-hj=svaret]").count()
    # Én ad gangen: kun ét kort, svar går til det næste
    await page.click("[data-stab=en]"); await page.wait_for_selector(".st-trin"); synlige = "[...document.querySelectorAll('.st-r[data-rid]')].filter((r) => r.offsetParent).map((r) => +r.dataset.rid)"; assert await page.evaluate(synlige) == [1] and "4 ting tilbage" in await page.inner_text(".st-trin"); await billede("en")
    await page.click(".st-her [data-stab=snooze]"); await page.wait_for_function("document.querySelector('.st-trin').innerText.includes('3 ting')"); assert await page.evaluate(synlige) == [2]
    await page.click(".st-trin [data-stab=en]"); await page.wait_for_selector(".st-trin", state="detached"); assert len(await page.evaluate(synlige)) == 3; S.vaek.clear(); await page.click("#stNy"); await page.wait_for_function("document.querySelectorAll('.st-r[data-rid]').length === 4")
    # En sag løses med ét samlet udkast
    S.recs.append(rec(5, "Nordic Kontor skylder 2.500 kr.")); await page.click("#stNy"); await page.wait_for_selector("[data-stab=sag]"); await billede("sag"); await page.click("[data-stab=sag]"); await page.wait_for_function("!document.querySelector('[data-stab=sag]')"); assert [b for m, p, b in S.kald if p.endswith("/case")] == [{"ids": [2, 5]}]
    S.recs.pop(); S.vaek.clear(); await page.click("#stNy"); await page.wait_for_function("document.querySelectorAll('.st-r[data-rid]').length === 4")
    # Nej tak + fortryd
    await page.locator('.st-r[data-rid="1"] [data-stab=reject]').click(); await page.wait_for_function("document.querySelectorAll('.st-r[data-rid]').length === 3")
    await page.click("#wlSnack button"); await page.wait_for_function("document.querySelectorAll('.st-r[data-rid]').length === 4")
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
    # Ret tiden, og lav planen om uden det fravalgte
    await page.select_option("[data-min]", "120"); await page.wait_for_timeout(300); assert [b for m, p, b in S.kald if p.endswith("/personal/plan")][-1]["minutes"] == {"a": 120}
    await page.wait_for_selector("[data-blok]"); await page.locator("[data-blok]").nth(1).uncheck(); await page.click("[data-stab=omlaeg]"); await page.wait_for_selector("[data-alle]"); assert [b for m, p, b in S.kald if p.endswith("/personal/plan")][-1]["skip"] == ["b"]
    # Hjem: indkøb, fast pligt og rejse
    await fane("Hjem"); await page.fill('[data-nyt=indkoeb] [name=navn]', "mælk og brød"); await page.press('[data-nyt=indkoeb] [name=navn]', "Enter"); await page.wait_for_function("document.querySelectorAll('[data-hj=hak]').length === 2")
    await page.locator("[data-hj=hak]").first.click(); assert await page.locator("[data-hj=hak].on").count() == 1
    await page.locator(".st-ret summary", has_text="fast pligt").click(); await page.fill('[data-nyt=fast] [name=navn]', "Skift filter"); await page.fill('[data-nyt=fast] [name=sidst]', "2026-01-01"); await page.click('[data-nyt=fast] [type=submit]'); await page.wait_for_selector("[data-hj=gjort]"); assert "Skulle være gjort" in await page.inner_text("#stUd")
    await page.locator(".st-ret summary", has_text="rejse").click(); await page.fill('[data-nyt=rejse] [name=navn]', "Rom"); await page.fill('[data-nyt=rejse] [name=fra]', "2030-01-02"); await page.click('[data-nyt=rejse] [type=submit]'); await page.wait_for_selector("[data-hj=pak]"); await billede("hjem")
    await page.click("[data-hj=gjort]"); assert "Næste gang" in await page.inner_text("#stUd")
    # Familiens uge: tilføj, aflys én gang, og skift hvem der kører
    await page.locator(".st-ret summary", has_text="fast aktivitet").click(); await page.fill('[data-nyt=aktivitet] [name=hvem]', "Emma"); await page.fill('[data-nyt=aktivitet] [name=hvad]', "fodbold"); await page.fill('[data-nyt=aktivitet] [name=fra]', "17:00"); await page.fill('[data-nyt=aktivitet] [name=til]', "18:00"); await page.check('[data-nyt=aktivitet] [name=koer]'); await page.click('[data-nyt=aktivitet] [type=submit]')
    await page.wait_for_selector("[data-hj=aflys]"); assert "Emma: Fodbold" in await page.inner_text("#stUd") and "Du kører." in await page.inner_text(".st-fam"); await billede("familie"); await page.click("[data-hj=aflys]"); assert "Aflyst" in await page.inner_text(".st-fam"); await page.click("[data-hj=koer]"); assert await page.get_attribute("[data-hj=koer]", "aria-pressed") == "false"
    # Slå op: gæt kan skilles ad og fortrydes
    await fane("Slå op"); await page.fill("#stSoeg input", "nordic"); await page.press("#stSoeg input", "Enter"); await page.wait_for_selector(".st-c li"); await billede("opslag")
    assert await page.locator("[data-stab=skil]").count() == 1; await page.click("[data-stab=skil]"); await page.wait_for_function("[...document.querySelectorAll('.st-c li')].filter((l) => l.offsetParent).length === 1")
    await page.click("#wlSnack button"); await page.wait_for_function("[...document.querySelectorAll('.st-c li')].filter((l) => l.offsetParent).length === 2")
    await fane("Økonomi"); await page.wait_for_selector(".st-tal"); assert "ingen bank forbundet" in await page.inner_text("#stUd"); await page.locator(".st-ret summary", has_text="budgettet").click(); await page.fill("#stBud [name=Bolig]", "8000"); await billede("oekonomi"); await page.click("#stBud button"); await page.wait_for_timeout(200); assert any((b or {}).get("budget") == {"Mad": 2000, "Bolig": 8000} for m, p, b in S.kald if p.endswith("/settings"))
    # Kurven kan læses dag for dag, og "har jeg råd" regnes ud
    await page.focus("[data-kurve]"); await page.keyboard.press("ArrowRight"); assert "2. jan" in await page.inner_text("[data-kurve] figcaption"); await page.fill("#stRaad [name=beloeb]", "5000"); await page.click("#stRaad button"); await page.wait_for_function("document.querySelector('#stRaadSvar').innerText.includes('stramt')")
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
    assert S.level == 1 and any((b or {}).get("quiet", {}).get("to") == "07:00" for m, p, b in S.kald if p.endswith("/settings")); await page.fill("#stBase input", "Danmarksgade 31, Ikast"); await page.click("#stBase button"); await page.wait_for_timeout(200); assert any((b or {}).get("base") == "Danmarksgade 31, Ikast" for m, p, b in S.kald if p.endswith("/settings")); await billede("regler")
    # Læs op: samme stemme som resten af appen, og et tryk mere stopper
    await fane("Overblik"); await page.wait_for_selector("[data-stab=laes]"); await page.evaluate("window.SAGT = []; speechSynthesis.speak = (u) => SAGT.push(u.text); 0"); await page.click("[data-stab=laes]"); await page.wait_for_function("window.SAGT.length === 1"); assert "bedste næste skridt er" in (await page.evaluate("SAGT[0]"))
    # Chatten: sætningen giver kortet uden AI, og knappen på det virker
    S.vaek.clear(); await page.evaluate("import('./app.js').then((A) => A.go('chat'))"); await page.wait_for_selector("#input"); await page.fill("#input", "Hvem mangler jeg at svare?"); await page.press("#input", "Enter")
    await page.wait_for_selector("#chat .st-r"); assert await page.locator("#chat .st-r").count() == 1 and "Nordic Kontor venter på svar" in await page.inner_text("#chat"); await page.wait_for_timeout(500)
    if OUT: await page.screenshot(path=str(OUT / f"stab-chat-{name}.png"))
    await page.click("#chat [data-stab=done]"); await page.wait_for_function("document.querySelector('#chat').innerText.includes('Der er ikke mere lige nu')"); assert S.vaek == {2: "done"}
    await page.fill("#input", "Hvad er ændret i lejekontrakten?"); await page.press("#input", "Enter"); await page.wait_for_selector("#chat .st-diff"); assert "9.500" in await page.inner_text("#chat .st-diff ins"); await page.wait_for_timeout(500)
    if OUT: await page.screenshot(path=str(OUT / f"stab-aendret-{name}.png"))
    # Med stemmen: samme svar, læst op af samtalen selv og derfor ikke to gange
    n = await page.evaluate("window.SAGT.length"); svar = await page.evaluate("import('./app.js').then((A) => A.stemmeForretning('Læs min plan op'))"); assert "Skriv tilbud til Holm" in svar and await page.evaluate("window.SAGT.length") == n, svar
    assert "bedste" in (await page.evaluate("import('./app.js').then((A) => A.stemmeForretning('Giv mig en briefing'))")) and await page.evaluate("import('./app.js').then((A) => A.stemmeForretning('Hvad er hovedstaden i Peru'))") is None
    assert not errors, errors; await b.close(); print("ok", name)


async def main():
    if OUT: OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844}); await run(p, "computer", {"width": 1280, "height": 860})
asyncio.run(main())
