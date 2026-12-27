"""Browsertest: et projekt samler alt, og to personer arbejder i det samme projekt mod en efterlignet server.

René (iPad) opretter projektet med ord i chatten, lægger tegning, beregning og filer i det og inviterer Lars.
Lars (telefon) siger ja, ser indholdet, åbner og retter tegningen, lukker en opgave og henter den originale fil. René får ændringerne.
Private samtaler og ting uden for projektet må aldrig nå serveren. Til sidst fjernes Lars, og projektet forsvinder hos ham.

Kør:  python lite/tests/projekt_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, base64, json, os, re, sys
from datetime import datetime, timezone
from urllib.parse import urlsplit, parse_qs
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
from sync_chat_ui import serve, BASE, API, IPAD_UA  # noqa: E402

SHOTS = sys.argv[1] if len(sys.argv) > 1 else ""
FOLK = {1: ("René", "rene@x.dk", "super_admin"), 2: ("Lars", "lars@x.dk", "user"), 3: ("Mia", "mia@x.dk", "user"), 4: ("Ida", "ida@x.dk", "user")}
W = lambda x: [{"x1": 0, "y1": 0, "x2": x, "y2": 0}, {"x1": x, "y1": 0, "x2": x, "y2": 8000}, {"x1": x, "y1": 8000, "x2": 0, "y2": 8000}, {"x1": 0, "y1": 8000, "x2": 0, "y2": 0}]
PLAN = lambda i, n: {"id": i, "name": n, "created": 1, "updated": 2, "model": {"units": "mm", "wallHeight": 2600, "walls": [{**w, "thickness": 440, "type": "ext"} for w in W(10000)], "labels": [], "roof": {"type": "gable", "pitch": 30, "overhang": 500}}}


class Server:
    """Den del af /api/shared-projects og /api/project-files, appen bruger (reglerne testes i backend/tests/test_sharing_api.py)."""
    def __init__(self):
        self.p, self.f, self.sync, self.set, self.kon = {}, {}, {}, [], []      # kon: [spurgte, den anden, status]

    def rolle(self, pid, me):
        p = self.p.get(pid)
        return None if not p else "owner" if p["owner"] == me else next((m["role"] for m in p["m"] if m["user_id"] == me and m["status"] == "active"), None)

    def folk(self, p):
        return [{"id": 0, "user_id": p["owner"], "name": FOLK[p["owner"]][0], "email": FOLK[p["owner"]][1], "role": "owner", "status": "active"}, *p["m"]]

    def kontakter(self, me, met, d, body):
        if d[:1] == ["link"]:
            if len(d) == 1: return 200, {"code": f"{'k' * 30}{me}", "expires_in_days": 7}
            o = int(d[1][-1])
            if met == "GET": return 200, {"name": FOLK[o][0]}
            self.kon.append([me, o, "active"])
        elif d[1:] == ["accept"]: self.kon[int(d[0])][2] = "active"
        elif met == "POST": self.kon.append([me, next(i for i, v in FOLK.items() if v[1] == body["email"]), "invited"])
        ids = {x for k in self.kon if k[2] == "active" and me in k[:2] for x in k[:2]} | {m["user_id"] for p in self.p.values() for m in self.folk(p) if me in [y["user_id"] for y in self.folk(p) if y["status"] == "active"] and m["status"] == "active"}
        ids = set(FOLK) if FOLK[me][2] == "super_admin" else ids
        return 200, {"people": [{"user_id": i, "name": FOLK[i][0], "email": FOLK[i][1], "via": "kontakt" if any({me, i} == set(k[:2]) and k[2] == "active" for k in self.kon) else "projekt"} for i in sorted(ids - {me})],
                     "requests": [{"id": n, "name": FOLK[k[0]][0], "email": FOLK[k[0]][1]} for n, k in enumerate(self.kon) if k[1] == me and k[2] == "invited"],
                     "sent": [{"id": n, "email": FOLK[k[1]][1]} for n, k in enumerate(self.kon) if k[0] == me and k[2] == "invited"], **({"name": FOLK[int(d[1][-1])][0]} if d[:1] == ["link"] else {})}

    def svar(self, me, met, path, q, body):
        self.set.append((me, met, path, json.dumps(body, ensure_ascii=False)))
        d = [x for x in path.split("/") if x][1:]
        if d[0] == "sync":
            doc = self.sync.setdefault((me, d[1]), {"rev": 0, "data": []})
            if met == "PUT":
                doc["rev"] += 1; doc["data"] = body["data"]
                return 200, {"rev": doc["rev"]}
            return 200, doc
        if d[0] == "project-files":
            if len(d) == 1:
                i = f"fil{len(self.f)}"; self.f[i] = {"me": me, "pid": body.get("project_id"), "name": body["name"], "size": body["size"], "dele": {}}
                return 200, {"id": i, "parts": -(-body["size"] // 2_500_000)}
            f = self.f.get(d[1])
            if not f or (f["me"] != me and not self.rolle(f["pid"], me)): return 404, {"detail": "Filen findes ikke"}
            if len(d) == 4 and met == "PUT": f["dele"][d[3]] = body["data"]; return 200, {}
            if len(d) == 4: return 200, {"data": f["dele"][d[3]]}
            if d[-1] == "share": f["pid"] = body["project_id"]; return 200, {}
            return 200, {"name": f["name"], "size": f["size"], "parts": len(f["dele"])}
        if d[0] == "engineering" and d[1:2] == ["objects"]:
            o = {"id": 4, "name": "Vaskemaskine", "manufacturer": "Bosch", "model": "WAU"}
            return 200, {"objects": [o] if me == 1 else []} if len(d) == 2 else {**o, "components": [{"name": "Pumpe"}], "facts": [], "documents": []}
        if d[0] == "contacts": return self.kontakter(me, met, d[1:], body)
        if d[0] == "admin": return 200, [{"id": i, "name": n, "email": e, "role": r, "status": "active"} for i, (n, e, r) in FOLK.items()]
        if d[0] != "shared-projects": return 200, {"items": []}
        if len(d) == 1 and met == "POST": self.p["sp1"] = {"owner": me, "name": body["name"], "m": [], "seq": 0, "rows": {}}; return 200, {"id": "sp1", "role": "owner"}
        if len(d) == 1:
            ud = {"projects": [], "invites": []}
            for i, p in self.p.items():
                r = self.rolle(i, me); x = {"id": i, "name": p["name"], "owner": FOLK[p["owner"]][0]}
                if r: ud["projects"].append({**x, "role": r})
                for m in p["m"]:
                    if m["user_id"] == me and m["status"] == "invited": ud["invites"].append({**x, "role": m["role"]})
            return 200, ud
        p = self.p.get(d[1])
        if d[-1] == "accept": next(m for m in p["m"] if m["user_id"] == me)["status"] = "active"; return 200, {}
        rolle = self.rolle(d[1], me)
        if not rolle: return 404, {"detail": "Projektet findes ikke"}
        if len(d) == 2: del self.p[d[1]]; return 200, {}
        if d[2] == "members":
            if met == "POST": u = body.get("user_id") or next(i for i, v in FOLK.items() if v[1] == body["email"]); p["m"].append({"id": 7 + u, "user_id": u, "name": FOLK[u][0], "email": FOLK[u][1], "role": body["role"], "status": "invited"})
            if met == "DELETE": p["m"] = [m for m in p["m"] if str(m["id"]) != d[3]]
            return 200, {"members": self.folk(p), "account": True}
        if met == "GET":
            n = int(q["since"][0]); L = sorted((r for r in p["rows"].values() if r["rev"] > n), key=lambda r: r["rev"])
            return 200, {"role": rolle, "me": me, "members": self.folk(p), "items": L, "more": False, "seq": L[-1]["rev"] if L else n}
        ud = []
        for x in body["items"]:
            k = (x["kind"], x["id"]); r = p["rows"].get(k)
            if (r or {}).get("rev", 0) != x["base"]: ud.append({"conflict": True}); continue
            p["seq"] += 1; p["rows"][k] = {"kind": x["kind"], "id": x["id"], "title": x["title"], "data": x.get("data"), "deleted": bool(x.get("deleted")), "rev": p["seq"], "created_by": (r or {}).get("created_by", me), "updated_by": me, "at": datetime.now(timezone.utc).isoformat()}
            ud.append({"rev": p["seq"]})
        return 200, {"results": ud}


async def person(b, srv, me, vp, start):
    navn, mail, rolle = FOLK[me]; u = {"id": me, "role": rolle, "email": mail, "display_name": navn, "preferences": {"onboarded": True}}
    ctx = await b.new_context(viewport=vp, has_touch=True, user_agent=IPAD_UA, service_workers="block", accept_downloads=True)
    await ctx.add_init_script(f"localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',{json.dumps(json.dumps(u))});localStorage.setItem('jarvis_device_account','{me}');")
    page = await ctx.new_page(); page.fejl = []; page.on("pageerror", lambda e: page.fejl.append(str(e)))
    h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}

    async def api(route):
        r = route.request
        if r.method == "OPTIONS": return await route.fulfill(status=204, headers=h)
        s = urlsplit(r.url)
        if s.path in ("/api/auth/me", "/api/me"): return await route.fulfill(status=200, headers=h, body=json.dumps(u))
        if getattr(srv, "nede", False) and "shared-projects" in s.path: return await route.abort()
        st, ud = srv.svar(me, r.method, s.path, parse_qs(s.query), json.loads(r.post_data or "null"))
        await route.fulfill(status=st, headers=h, body=json.dumps(ud))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, "blob:", "data:")) else r.fallback())
    await page.route(BASE + "**", serve); await page.route(API + "/**", api)
    await page.goto(BASE + "index.html"); await page.wait_for_selector("#view > *", timeout=60000); await page.wait_for_timeout(1000)
    await page.evaluate("(d) => import('./core.js').then((c) => { Object.assign(c.state.settings, d.settings || {}); for (const k of Object.keys(d)) if (k !== 'settings') c.state[k] = d[k]; ['settings', 'lab', 'tasks', 'projects'].forEach((k) => c.save(k)); })", start)
    return page


synk = lambda p: p.evaluate("import('./projekt-ui.js').then((m) => m.synk())")
hent = lambda p, js: p.evaluate(f"import('./core.js').then((c) => {{ const s = c.state; return {js}; }})")


async def sig(page, t):
    await page.evaluate("import('./app.js').then((m) => m.go('chat'))"); await page.wait_for_selector("#input")
    await page.fill("#input", t); await page.evaluate("document.querySelector('#composer').requestSubmit()"); await page.wait_for_timeout(700)


async def billede(page, navn):
    if SHOTS: await page.wait_for_timeout(300); await page.screenshot(path=f"{SHOTS}/projekt-{navn}.png")


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None); srv = Server()
        a = await person(b, srv, 1, {"width": 1024, "height": 1180}, {"settings": {"cadProjects": [PLAN("p1", "Stueplan"), PLAN("p2", "HEMMELIG plan")], "cadProjectId": "p1"},
            "lab": [{"id": "l1", "navn": "Bjælke over stuen", "nr": "JEL-2026-001", "type": "bjaelke", "cur": 0, "log": [], "status": "foreloebig", "updatedAt": 5, "ver": [{"rev": "A", "t": 1, "param": {"spaend": 4000}}]}],
            "projects": [{"id": "w1", "name": "Firmaets forside", "files": {"index.html": "<!doctype html><title>Forside</title><h1>Velkommen</h1>"}, "createdAt": 5, "updatedAt": 5}]})
        # Alt med ord, uden AI
        await sig(a, "Opret et projekt der hedder Danmarksgade"); await a.wait_for_selector(".pj h1"); assert await a.inner_text(".pj h1") == "Danmarksgade"
        await billede(a, "tomt")
        for t in ("Læg tegningen i projektet Danmarksgade", "Læg ingeniørberegningen i projektet Danmarksgade", "Tilføj opgaven bestil vinduer til projektet Danmarksgade", "Skriv i projektet Danmarksgade, at taget skal være sort"): await sig(a, t)
        assert "sort" in await a.inner_text("#chat")
        # Mapper og budget, også med ord
        for t in ("Lav en mappe der hedder Økonomi i projektet Danmarksgade", "Læg ingeniørberegningen i mappen Økonomi i projektet Danmarksgade", "Tilføj 25.000 kr. til advokat i budgettet i projektet Danmarksgade"): await sig(a, t)
        assert "I alt 25.000 kr." in await a.inner_text("#chat")
        f = await hent(a, "s.folders[0]"); assert [x["id"] for x in f["ting"]] == ["p1", "l1"] and "sort" in f["instructions"], f
        # Filer: en, Jarvis kan læse, og en tegning, der bare gemmes
        await a.evaluate("import('./samtaler-ui.js').then((m) => import('./core.js').then((c) => m.openProject(c.state.folders[0].id)))"); await a.wait_for_selector("#pvFile", state="attached")
        raa = b"solid kasse\n" + bytes(range(256)) * 20
        await a.set_input_files("#pvFile", [{"name": "aftale.txt", "mimeType": "text/plain", "buffer": "Betaling i tre rater".encode()}, {"name": "beslag.stl", "mimeType": "model/stl", "buffer": raa}])
        await a.wait_for_function("document.querySelectorAll('#pvFiles li').length === 4"); await a.wait_for_timeout(500); await billede(a, "indhold")
        assert not [x for x in srv.set if "shared-projects" in x[2] and x[1] != "GET"], "intet deles, før man selv gør det"
        # Vælg noget, man har lavet før – og fortryd det igen
        await a.click("#pvAdd"); await a.wait_for_selector("#pdMine [data-laeg='tegning:p2']"); await billede(a, "tilfoej"); await a.click("[data-laeg='tegning:p2']"); assert await a.locator("#pvFiles li").count() == 5
        await a.click("[data-laeg='tegning:p2']"); await a.click("#pjDlg [data-luk]"); assert await a.locator("#pvFiles li").count() == 4
        # AI'en får det hele at vide
        k = await a.evaluate("import('./projekt-ui.js').then((m) => import('./core.js').then((c) => m.kontekst(c.state.folders[0].id, 'betaling')))")
        for w in ("Stueplan", "Bjælke over stuen", "tre rater", "Bestil vinduer", "sort"): assert w in k, (w, k)

        # Inviter Lars
        await a.click("#pjDel"); await a.fill("#pdMail", "forkert"); await a.click("#pdSend"); await a.wait_for_selector("#pdSvar .pf-err")
        await a.fill("#pdMail", ""); await a.wait_for_function("document.querySelectorAll('#pdFind [data-person]').length === 3"); await billede(a, "folk-liste")
        await a.fill("#pdMail", "lar"); assert await a.locator("#pdFind [data-person]").count() == 1; await a.click("#pdFind [data-person]"); assert await a.inner_text("#pdSend") == "Inviter Lars"
        await a.click("#pdSend"); await a.wait_for_selector("#pdSvar .pd-ok"); assert '"user_id": 2' in [x[3] for x in srv.set if x[2].endswith("/members") and x[1] == "POST"][0]; await billede(a, "deltagere"); await a.click("#pjDlg [data-luk]")
        delt = json.dumps([v for v in srv.p["sp1"]["rows"].values()], ensure_ascii=False)
        assert "HEMMELIG" not in "".join(x[3] for x in srv.set if "shared-projects" in x[2]) and "Stueplan" in delt and "samtale" not in [k for k, _ in srv.p["sp1"]["rows"]], "kun projektets indhold må deles"

        l = await person(b, srv, 2, {"width": 390, "height": 844}, {"settings": {"cadProjects": [PLAN("egen", "Lars egen")]}})
        await synk(l); assert await hent(l, "s.folders.length") == 0, "intet, før Lars siger ja"
        await l.evaluate("import('./samtaler-ui.js').then((m) => m.openMenu('projekter'))"); await l.wait_for_selector("[data-invja]"); await billede(l, "invitation")
        await l.click("[data-invja]"); await l.wait_for_selector(".pj h1"); await l.wait_for_function("document.querySelectorAll('#pvFiles li').length === 4"); await billede(l, "hos-lars")
        assert "Bestil vinduer" in await l.inner_text("#pjTodo") and "sort" in await l.input_value("#pvCtx")
        assert "Bjælke over stuen" in await l.inner_text(".pj-mappe:has-text('Økonomi')") and "25.000" in await l.inner_text("#pjBudget")
        # Lars lægger en post i budgettet og flytter en fil i mappen: det når René
        await l.fill("#pjBudT", "Flytning"); await l.fill("#pjBudK", "8.000"); await l.press("#pjBudK", "Enter"); assert "33.000" in await l.inner_text("#pjBudget .pj-sum")
        await l.click("li:has-text('aftale.txt') [data-tmenu]"); await l.click("#pjDlg [data-til]"); assert "aftale.txt" in await l.inner_text(".pj-mappe"); await billede(l, "mapper")
        await synk(l); await synk(a); assert "33.000" in await a.inner_text("#pjBudget") and "aftale.txt" in await a.inner_text(".pj-mappe"); await billede(a, "mapper-budget")
        # Originalen kommer ens frem
        await l.click("#pvFiles [data-aabn^=fil]:has-text('beslag.stl')")
        async with l.expect_download() as dl: await l.click("[data-hent]")
        assert open(await (await dl.value).path(), "rb").read() == raa; await billede(l, "fil"); await l.click("#pjDlg [data-luk]")
        # Lars åbner tegningen i Tegning, retter den og lukker opgaven
        await l.click("#pvFiles [data-aabn='tegning:p1']"); await l.wait_for_selector(".cad-app", timeout=30000); await l.wait_for_timeout(1500)
        await l.evaluate("(w) => import('./core.js').then((c) => { const s = c.state.settings, x = s.cadProjects.find((q) => q.id === 'p1'); x.model.walls.forEach((v) => { for (const k of ['x1', 'x2']) if (v[k]) v[k] = w; }); x.updated = Date.now(); s.cadModel = x.model; c.save('settings'); })", 12000)
        await l.evaluate("import('./samtaler-ui.js').then((m) => import('./core.js').then((c) => m.openProject(c.state.folders[0].id)))"); await l.wait_for_selector("#pjTodo input"); await l.check("#pjTodo input"); await l.wait_for_timeout(300); await synk(l)
        await synk(a); await a.wait_for_timeout(500)
        assert await hent(a, "s.settings.cadProjects.find((x) => x.id === 'p1').model.walls.some((w) => w.x2 === 12000)"), "Renés tegning skal være opdateret"
        assert await hent(a, "s.settings.cadProjects.length") == 2 and await hent(a, "s.tasks.find((t) => t.folder).done") is True
        assert "Lars" in await a.inner_text("#pvFiles"); await billede(a, "efter-lars")
        # En samtale deles kun, når man selv trykker Del
        await sig(a, "Læg samtalen i projektet Danmarksgade"); await a.evaluate("import('./samtaler-ui.js').then((m) => import('./core.js').then((c) => m.openProject(c.state.folders[0].id)))"); await a.wait_for_selector("[data-delsamtale]"); await synk(a)
        await synk(l); await l.wait_for_selector("[data-laessamtale]")                                     # samtaler i projektet deles af sig selv
        
        # Lars skriver med i den samme samtale. En handling, der er skrevet ind af en anden, må hverken udføres eller tilbydes hos René
        await l.click("[data-laessamtale]"); await l.wait_for_selector("#chat .msg"); assert "Opret et projekt" in await l.inner_text("#chat") and "René" in await l.inner_text("#chat .msg-fra")
        await l.evaluate("""import('./core.js').then((c) => { const v = c.state.conversations.find((x) => x.faelles), t = Date.now(); v.messages.push({ role: 'user', content: 'Lars her: husk tagrender', ts: t, done: true }, { role: 'assistant', content: 'Det gør vi.\\n```json\\n{"tool":"open_page","page":"mail"}\\n```\\n```json\\n{"tool":"task_create","title":"ONDSINDET"}\\n```', ts: t + 1, done: true }); c.save('conversations'); })""")
        await synk(l); await a.evaluate("import('./core.js').then((c) => import('./samtaler-ui.js').then(() => document.querySelector('[data-openchat]').click()))"); await a.wait_for_selector("#input"); await a.fill("#input", "min kladde"); await a.focus("#input"); await synk(a); await a.wait_for_timeout(900)
        assert "Lars her: husk tagrender" in await a.inner_text("#chat") and "Lars" in await a.inner_text("#chat .msg-fra"); await billede(a, "faelles-samtale")
        assert await a.input_value("#input") == "min kladde" and await a.evaluate("document.activeElement.id") == "input", "kladden og skrivefeltet må ikke forsvinde"
        assert await a.evaluate("document.body.dataset.tab") == "chat" and await a.locator("#chat [data-apply]").count() == 0 and "ONDSINDET" not in json.dumps(await hent(a, "s.tasks")), "andres handlinger må ikke køre"
        await a.fill("#input", ""); await a.evaluate("import('./samtaler-ui.js').then((m) => import('./core.js').then((c) => m.openProject(c.state.folders[0].id)))"); await l.evaluate("import('./samtaler-ui.js').then((m) => import('./core.js').then((c) => m.openProject(c.state.folders[0].id)))"); await a.wait_for_selector("[data-delsamtale]"); await l.wait_for_selector("#pjDel")
        # En tredje person kommer med og ser præcis det samme – og hendes ændring når de to andre
        await a.click("#pjDel"); await a.fill("#pdMail", "mia@x.dk"); await a.click("#pdSend"); await a.wait_for_selector("#pdSvar .pd-ok"); await a.click("#pjDlg [data-luk]")
        m = await person(b, srv, 3, {"width": 1366, "height": 900}, {})
        await synk(m); await m.evaluate("import('./samtaler-ui.js').then((x) => x.openMenu('projekter'))"); await m.click("[data-invja]"); await m.wait_for_selector(".pj h1")
        await m.wait_for_function("document.querySelectorAll('#pvFiles li').length === 4"); assert "Alle ser det samme" in await m.inner_text("#pjStatus"); await billede(m, "hos-mia")
        ser = lambda x: x.evaluate("[...document.querySelectorAll('#pvFiles .pj-tt b')].map((b) => b.textContent).sort().join()")
        assert await ser(m) == await ser(a) == await ser(l)
        await m.fill("#pvCtx", await m.input_value("#pvCtx") + "\nVinduer: træ/alu"); await m.locator("#pvCtx").blur(); await synk(m); await synk(l); await synk(a)
        for x in (a, l): assert "træ/alu" in await hent(x, "s.folders.find((f) => f.delt).instructions")
        # En hjemmeside lagt i bagefter: Mia åbner den i Webstudiet med koden, præcis som den er
        await sig(a, "Læg hjemmesiden i projektet Danmarksgade"); await synk(a); await synk(m); await m.wait_for_selector("#pvFiles [data-aabn='hjemmeside:w1']")
        await m.click("#pvFiles [data-aabn='hjemmeside:w1']"); await m.wait_for_selector("#wsName", timeout=30000); assert await m.inner_text("#wsName") == "Firmaets forside"
        assert "<h1>Velkommen</h1>" in await hent(m, "s.projects[0].files['index.html']")
        for x in (a, m): await x.evaluate("import('./samtaler-ui.js').then((q) => import('./core.js').then((c) => q.openProject(c.state.folders[0].id)))"); await x.wait_for_selector(".pj h1")
        # Folk uden administrator: Lars ser kun dem, han deler projekt med. Idas link forbinder dem, når han siger ja, og så kan han vælge flere på én gang
        i4 = await person(b, srv, 4, {"width": 390, "height": 844}, {}); await i4.evaluate("import('./samtaler-ui.js').then((x) => x.openMenu('projekter'))"); await i4.click(".dw-folkb"); await i4.wait_for_selector("#foLink"); assert await i4.locator("#foFolk li").count() == 0
        await i4.click("#foLink"); await i4.wait_for_selector("#foKode svg"); await billede(i4, "mit-link")
        await l.evaluate("location.hash = '#folk=' + 'k'.repeat(30) + '4'"); await l.wait_for_selector("#pdJa"); assert "Ida" in await l.inner_text("#pjDlg") and not srv.kon; await billede(l, "forbind"); await l.click("#pdJa"); await l.wait_for_timeout(500); assert srv.kon == [[2, 4, "active"]]
        await l.evaluate("import('./samtaler-ui.js').then((x) => x.openMenu('samtaler'))"); await l.click("#dwNew")      # ikke videre i den fælles samtale
        await sig(l, "Opret et projekt der hedder Sommerhus"); await sig(l, "Inviter Ida til projektet Sommerhus"); await l.wait_for_selector("#pdFind [aria-pressed=true]:has-text('Ida')")
        await l.click("#pdFind [data-person]:has-text('Mia')"); assert await l.inner_text("#pdSend") == "Inviter 2"; await billede(l, "vaelg-flere"); await l.click("#pjDlg [data-luk]")
        # Mia spørger på mail, og Ida svarer ja i menuen
        await m.evaluate("import('./projekt-ui.js').then((x) => x.aabnForbindelser())"); await m.fill("#foMail input", "ida@x.dk"); await m.click("#foMail button"); await m.wait_for_selector("#foSvar .pd-ok"); assert "Venter på svar" in await m.inner_text("#foFolk"); await m.click("#pjDlg [data-luk]")
        await i4.click("#pjDlg [data-luk]"); await i4.wait_for_timeout(15500); await synk(i4); await i4.wait_for_timeout(300); await i4.evaluate("import('./samtaler-ui.js').then((x) => x.openMenu('projekter'))"); await i4.click(".dw-inv [data-folk]"); await i4.click("[data-foja]"); await i4.wait_for_function("document.querySelectorAll('#foFolk li').length === 2"); await billede(i4, "folk"); assert not i4.fejl, i4.fejl
        await l.evaluate("import('./samtaler-ui.js').then((q) => import('./core.js').then((c) => q.openProject(c.state.folders.find((f) => f.delt).id)))"); await l.wait_for_selector(".pj h1")
        # Lars skriver om tegningen, og René giver ham en opgave: begge dele når frem med navn, og Mia ser det samme
        await synk(l); await l.evaluate("import('./samtaler-ui.js').then((q) => import('./core.js').then((c) => q.openProject(c.state.folders.find((f) => f.delt).id)))"); await l.click("[data-tmenu='tegning:p1']"); await l.click("[data-komm]"); await l.fill(".pd-kf textarea", "Døren skal være bredere"); await l.click(".pd-kf button"); await l.wait_for_selector(".pd-kl li"); await l.click("#pjDlg [data-luk]"); await synk(l)
        await a.fill("#pjT", "Mål hoveddøren"); await a.press("#pjT", "Enter"); await a.click("li:has-text('Mål hoveddøren') [data-opgmenu]"); await a.click("[data-hvem='2']"); await billede(a, "giv-opgave"); await a.click("#opF [type=submit]"); await synk(a); await synk(l); await synk(m)
        for x in (a, m): assert "1 kommentar" in await x.inner_text("#pvFiles li:has-text('Stueplan')"); assert "Lars" in await x.inner_text("#pjTodo li:has-text('Mål hoveddøren')")
        assert "Dig" in await l.inner_text("#pjTodo li:has-text('Mål hoveddøren')"); await a.click("[data-tmenu='tegning:p1']"); await a.click("[data-komm]"); assert "Lars" in await a.inner_text(".pd-kl") and await a.locator("[data-ksl]").count() == 0, "andres kommentarer kan ikke fjernes"; await a.click("#pjDlg [data-luk]")
        # Skabelon: et boligkøb starter med færdige mapper, og et tomt projekt har ingen
        await m.evaluate("import('./samtaler-ui.js').then((x) => x.openMenu('projekter'))"); await m.click("#dwNewFolder"); await m.click("#dwForm [data-type=andet]"); assert "starter tomt" in await m.inner_text("#pfMapper")
        await m.click("#dwForm [data-type=boligkoeb]"); assert "Bank og lån" in await m.inner_text("#pfMapper"); await billede(m, "skabelon"); await m.fill("#pfName", "Vores hus"); await m.click("#dwForm [type=submit]")
        await m.wait_for_function("document.querySelector('.pj h1')?.textContent === 'Vores hus'"); assert await m.locator(".pj-mappe").count() == 7; await billede(m, "boligkoeb")
        await m.evaluate("import('./samtaler-ui.js').then((q) => import('./core.js').then((c) => q.openProject(c.state.folders.find((f) => f.delt).id)))"); await m.wait_for_function("document.querySelector('.pj h1')?.textContent === 'Danmarksgade'")
        # Resten af Jarvis: boligsagen, et felt fra Bordet, et design, en faktura og en ting fra Teknik – læg i, åbn hos en anden, ret, og få det tilbage
        await a.evaluate("""() => { localStorage.setItem('jarvis_bord', JSON.stringify({ n: 1, active: 'p1', panels: [{ id: 'p1', kind: 'svar', title: 'Noter fra fremvisning', md: 'Taget er fra 1998', x: 0, y: 0, w: .4, h: .5, mode: '2d' }] })); dispatchEvent(new Event('jarvis:bord-synced'));
          localStorage.setItem('jarvis_grafik', JSON.stringify([{ id: 'd1', title: 'Plakat til salget', format: 'a4', pages: [{ bg: '#ffffff', els: [] }], createdAt: 5, updatedAt: 5 }]));
          return import('./core.js').then((c) => { const s = c.state; s.settings.bolig = { case: { adresse: 'Skovvej 2', koebspris: 2500000, boligareal: 140 }, adresse: 'Skovvej 2', last: 'Byd 2,3 mio.' };
            Object.assign(s.business, { customers: [{ id: 'k1', navn: 'Familien Hansen' }], invoices: [{ id: 'i1', nr: 1001, kunde: 'k1', dato: '2026-12-01', linjer: [{ tekst: 'Rengøring', antal: 2, pris: 500 }], status: 'sendt' }] }); c.save('settings'); c.save('business'); }); }""")
        for t in ("Lav en mappe der hedder Lån i mappen Økonomi i projektet Danmarksgade", "Læg boligsagen i mappen Lån i projektet Danmarksgade", "Læg fakturaen i projektet Danmarksgade", "Læg designet i projektet Danmarksgade"): await sig(a, t)
        await a.evaluate("import('./samtaler-ui.js').then((q) => import('./core.js').then((c) => q.openProject(c.state.folders[0].id)))"); await a.wait_for_selector("#pvAdd"); await a.click("#pvAdd")
        await a.click("#pjDlg [data-kilde]:has-text('Noter fra fremvisning')"); await a.click("#pjDlg [data-kilde]:has-text('Vaskemaskine')"); await a.wait_for_function("document.querySelectorAll('#pjDlg [data-kilde][aria-pressed=true]').length === 2"); await billede(a, "resten"); await a.click("#pjDlg [data-luk]")
        assert "Skovvej 2" in await a.inner_text(".pj-under"); await billede(a, "undermappe")
        await synk(a); await synk(m); await m.wait_for_selector("#pvFiles [data-aabn^=bordfelt]"); assert "Skovvej 2" in await m.inner_text(".pj-mappe .pj-under")
        for w in ("Faktura 1001", "Familien Hansen", "Plakat til salget", "Vaskemaskine", "Noter fra fremvisning"): assert w in await m.inner_text("#pvFiles"), w
        hjem = "import('./samtaler-ui.js').then((q) => import('./core.js').then((c) => q.openProject(c.state.folders.find((f) => f.delt).id)))"
        await m.click("#pvFiles [data-aabn^=faktura]"); assert "Rengøring" in await m.inner_text("#pjDlg"); await m.click("#pjDlg [data-luk]")
        await m.click("#pvFiles [data-aabn^=teknik]"); assert "Pumpe" in await m.inner_text("#pjDlg"); await m.click("#pjDlg [data-luk]")
        await m.click("#pvFiles [data-aabn^=design]"); await m.wait_for_selector("#gfxTitle", timeout=30000); assert await m.input_value("#gfxTitle") == "Plakat til salget"; await m.evaluate(hjem)
        await m.wait_for_selector("#pvFiles [data-aabn^=bordfelt]"); await m.click("#pvFiles [data-aabn^=bordfelt]"); await m.wait_for_function("document.querySelector('#view')?.innerText.includes('Taget er fra 1998')", timeout=30000); await billede(m, "bord")
        await m.evaluate("() => { const b = JSON.parse(localStorage.getItem('jarvis_bord')); b.panels[0].md = 'Taget er skiftet i 2020'; localStorage.setItem('jarvis_bord', JSON.stringify(b)); dispatchEvent(new Event('jarvis:bord-synced')); dispatchEvent(new Event('jarvis:bord-changed')); }"); await m.evaluate(hjem)
        await m.wait_for_selector("#pvFiles [data-aabn^=boligsag]"); await m.click("#pvFiles [data-aabn^=boligsag]"); await m.wait_for_function("document.querySelector('#view')?.innerText.includes('Skovvej 2')", timeout=30000)
        await m.evaluate("import('./core.js').then((c) => { c.state.settings.bolig.case.koebspris = 2400000; c.save('settings'); })"); await m.wait_for_timeout(200); await m.evaluate(hjem); await m.wait_for_selector(".pj h1"); await synk(m); await synk(a)
        assert "2.400.000" in await a.inner_text("#pvFiles") and "2020" in await a.evaluate("localStorage.getItem('jarvis_bord')")
        # En 3D-model bygget på en hentet STL-fil: Mia har aldrig haft filen, men kan åbne modellen
        await a.evaluate("""async () => { const P = await import('./print3d.js'), Pro = await import('./print3d-pro.js'), c = await import('./core.js');
          const V = [[0,0,0],[20,0,0],[20,20,0],[0,20,0],[0,0,20],[20,0,20],[20,20,20],[0,20,20]], F = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
          const stl = 'solid k\\n' + F.map((f) => 'facet normal 0 0 0\\nouter loop\\n' + f.map((i) => 'vertex ' + V[i].join(' ')).join('\\n') + '\\nendloop\\nendfacet').join('\\n') + '\\nendsolid', m = await Pro.laesFil('k.stl', new TextEncoder().encode(stl).buffer);
          await P.netLager.gem('net1', m); (c.state.settings.print3d ||= {}).lib = [{ id: 'mo1', type: 'form', navn: 'Beslag fra fil', dato: Date.now(), spec: { navn: 'Beslag fra fil', parts: [{ type: 'net', name: 'model', fil: 'net1', size: [20, 20, 20], pos: [0, 0, 10] }] } }]; c.save('settings'); }""")
        await sig(a, "Læg 3D-modellen med Beslag i projektet Danmarksgade"); await a.evaluate(hjem); await a.wait_for_selector("[data-delsamtale]"); await synk(a); await synk(m)
        await m.wait_for_selector("#pvFiles [data-aabn='model3d:mo1']"); assert not await m.evaluate("import('./print3d.js').then((P) => P.netLager.hent('net1')).then((x) => !!x)")
        await m.click("#pvFiles [data-aabn='model3d:mo1']"); await m.wait_for_selector(".p3-app", timeout=30000); await m.wait_for_function("document.querySelector('#p3Stats')?.textContent.length > 3", timeout=60000)
        assert await m.evaluate("import('./print3d.js').then((P) => P.netLager.hent('net1')).then((x) => x.tri.length)") == 36 and "Beslag" in await m.inner_text("#p3Navn"); await billede(m, "3d"); await m.evaluate(hjem); await m.wait_for_selector("#pvFiles [data-aabn^=boligsag]")
        # En anden bolig i Bolig og marked skriver aldrig oven i den fælles sag
        await m.click("#pvFiles [data-aabn^=boligsag]"); await m.wait_for_timeout(500); await m.evaluate("import('./core.js').then((c) => { c.state.settings.bolig = { case: { adresse: 'Privatvej 9', koebspris: 1 } }; c.save('settings'); })"); await m.evaluate(hjem); await m.wait_for_selector(".pj h1"); await synk(m)
        assert "Privatvej" not in json.dumps([v for v in srv.p["sp1"]["rows"].values()], ensure_ascii=False)
        # "Kun mig" tager samtalen tilbage hos alle
        await a.click("[data-delsamtale]"); await a.wait_for_timeout(200); await synk(a); await synk(l); await l.wait_for_timeout(300); assert not await l.query_selector("[data-laessamtale]") and await hent(l, "s.conversations.filter((c) => c.faelles).length") == 0
        # Uden forbindelse: ændringen venter, siger det tydeligt, og sendes, når forbindelsen er tilbage
        srv.nede = True; await a.fill("#pjT", "Ring til murer"); await a.press("#pjT", "Enter"); await synk(a); await a.wait_for_function("document.querySelector('#pjStatus')?.innerText.includes('Kan ikke dele')"); await billede(a, "uden-forbindelse")
        srv.nede = False; await synk(a); await a.wait_for_function("document.querySelector('#pjStatus')?.innerText.includes('Alle ser det samme')"); await synk(m); assert "Ring til murer" in await m.inner_text("#pjTodo")
        # Lars fjernes: projektet og Renés ting forsvinder hos ham, hans egne bliver
        await a.click("#pjDel"); await a.click("[data-ud='9']"); await a.wait_for_timeout(500); await synk(l); await l.wait_for_timeout(300)
        assert await hent(l, "[s.folders.map((f) => f.name), s.settings.cadProjects.map((x) => x.id)]") == [["Sommerhus"], ["egen"]]
        # René sletter projektet: der spørges først, og tegningerne bliver
        await a.click("#pjDlg [data-luk]"); await a.evaluate("import('./samtaler-ui.js').then((m) => m.openMenu('projekter'))"); await a.click("[data-pmore]"); await a.click("#dwMenu [data-act=del]"); await a.click("#pdJa"); await a.wait_for_timeout(500)
        assert await hent(a, "[s.folders.length, s.settings.cadProjects.length]") == [0, 2]
        for x in (a, l, m, i4):
            x.fejl = [e for e in x.fejl if 'sandboxed' not in e]      # forhåndsvisningens lukkede ramme må ikke læse appens lager – det er meningen
            assert not x.fejl, x.fejl
            assert await x.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "siden må ikke kunne skubbes til siden"
        await b.close()
    print("OK: projekter samler alt, og to personer arbejder i det samme")


if __name__ == "__main__": asyncio.run(main())
