"""Browsertest – Teknik: billede → undersøgelse med fremskridt → dele, 3D, fejl, plan og viden. Telefon, iPad og computer.

Serveren er falsk og produktet simuleret; testen viser, at siden virker, ikke at AI'en genkender rigtigt.
Kør:  python lite/tests/teknik_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, base64, json, mimetypes, pathlib, re, struct, sys, zlib
from urllib.parse import urlsplit
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE, API = "https://jarvis.test/", "https://jarvis-backend-gilt-seven.vercel.app"
SIZES = {"telefon": (390, 844), "ipad": (820, 1180), "computer": (1440, 900)}


def png(w=640, h=480):
    raw = b"".join(b"\0" + bytes(c for x in range(w) for c in (60 + x * 100 // w, 90 + y * 90 // h, 130)) for y in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))  # noqa: E731
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b"")


def box(x, y, z, a, b, c):
    p = [(x + a * i, y + b * j, z + c * k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    return [(p[q[0]], p[q[1]], p[q[2]]) for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)) for q in ((f[0], f[1], f[2]), (f[0], f[2], f[3]))]


def stl():
    t = box(0, 0, 0, 80, 60, 50) + box(90, 20, 15, 40, 20, 20) + box(140, 10, 5, 12, 40, 40)
    return b"\0" * 80 + struct.pack("<I", len(t)) + b"".join(struct.pack("<12fH", 0, 0, 0, *p, *q, *r, 0) for p, q, r in t)


EV = {"url": "https://nordvask.example/manual.pdf", "title": "NV-7412 X Service Manual", "origin": "manufacturer", "site": "nordvask.example", "doc_version": "Rev. C", "published": "2024-01-01", "retrieved_at": "2026-12-25", "quote": "The drain pump removes water from the tub"}
F = lambda i, k, t, s="manufacturer", n="", c="Afløbspumpe", e=None: {"id": i, "object_id": 7, "component_id": 1, "component": c, "kind": k, "name": n, "text": t, "status": s, "confidence": .8, "evidence": [EV] if e is None else e}  # noqa: E731
FACTS = [F(1, "function", "Pumper vandet ud af karret, når programmet tømmer"), F(2, "part_number", "NV-55102"), F(3, "failure", "Pumpen brummer uden at tømme", n="Blokeret filter"), F(4, "effect", "Vandet bliver stående i maskinen", "hypothesis", "Pumpen stopper", e=[]),
         F(5, "spec", "230 V, 50 Hz", n="Spænding", c="")]
KINDS = {"function": "Funktion", "part_number": "Delnummer", "failure": "Typisk fejl", "effect": "Virkning på resten", "spec": "Specifikation", "note": "Notat"}
SAFE = [{"key": "apparat", "name": "Apparat med stik", "text": "Træk stikket ud, og luk for vandet, hvis der er vand på, før du åbner noget."}]
IDENT = {"name": "Nordvask NV-7412 X (vaskemaskine)", "type": "vaskemaskine", "manufacturer": "Nordvask", "model": "NV-7412 X", "serial": "", "status": "identified", "confidence": .98, "conflicts": [], "missing": [], "damage": [{"what": "Kalk", "where": "ved lågen"}],
         "evidence": [{"kind": "model_read", "text": "Modelnummeret NV-7412 X er læst på billedet", "weight": .5}, {"kind": "maker_read", "text": "Mærket Nordvask er læst på billedet", "weight": .2}, {"kind": "docs", "text": "Modellen findes i dokumentationen: NV-7412 X Service Manual [1]", "weight": .2}]}
CAUSES = [{"name": "Blokeret pumpefilter", "component": "Afløbspumpe", "level": "probable", "likelihood": .7, "why": "En brummende lyd ved tømning passer på et filter, der er stoppet.", "distinguish": "Lyden kommer kun, når maskinen tømmer.", "checks": ["Træk stikket ud", "Åbn filteret, og se efter fremmedlegemer"],
           "professional_checks": [], "confirmed_when": "Der sidder noget i filteret", "evidence": [EV], "solved_before": 0}, {"name": "Slidte tromlelejer", "component": "Tromle", "level": "possible", "likelihood": .4, "why": "Giver rumlen ved høj fart.", "distinguish": "", "checks": ["Drej tromlen med hånden"], "professional_checks": [], "evidence": []}]
STEPS = [("vision", "Vision Agent", "Ser på billederne", "1 billede, 2 tekster læst"), ("identify", "Object Identification Agent", "Genkender tingen", "Nordvask NV-7412 X – genkendt"), ("research", "Technical Documentation Agent", "Finder manualer og dokumentation", "9 kilder, 2 fra fabrikanten"), ("store", "Knowledge Management Agent", "Gemmer og forbinder viden", "14 nye")]
COMPS = [{"id": 1, "name": "Afløbspumpe", "category": "pumpe", "seen": True}, {"id": 2, "name": "Tromle", "category": "beholder", "seen": False}, {"id": 3, "name": "Motor", "category": "drev", "seen": False}, {"id": 4, "name": "Styreprint", "category": "styring", "seen": False}, {"id": 5, "name": "Dørlås", "category": "sikkerhed", "seen": False}]
CAD = {"name": "pumpe.stl", "format": "STL", "units": "", "size": [152, 60, 50], "parts": [{"name": f"Del {i}", "count": 1, "size": [1, 1, 1]} for i in (1, 2, 3)], "facts": ["36 trekanter i 3 løse dele"], "limits": ["Filen angiver ikke måleenhed. Tallene er normalt millimeter, men det skal bekræftes."], "assembly": [], "dimensions": [], "texts": []}


class Server:
    def __init__(self):
        self.polls, self.calls, self.diag, self.sent, self.down = 0, [], None, None, False
        mm = lambda v: {"mm": v, "text": f"{v} mm", "status": "manufacturer", "evidence": [{**EV, "quote": "848 x 598 x 590 mm"}]}  # noqa: E731
        self.geo = {"form": "box", "dims": {"width": mm(598), "height": mm(848)}, "other": [], "complete": False, "parts": [{"name": "Tromle", "shape": "cylinder", "zone": "midt", "share": 0.45}, {"name": "Afløbspumpe", "shape": "box", "zone": "bund", "share": 0.2}, {"name": "Motor", "shape": "box", "zone": "bund", "share": 0.2}]}
        self.care = {"owned": {"nickname": "Vaskemaskinen", "place": "Bryggers", "warranty_until": "2027-05-01"}, "cost": 45.5, "log": [{"id": 1, "kind": "service", "day": "2026-10-02", "text": "Rens pumpefilteret. Mønt i filteret.", "cost": 45.5, "data": {}}, {"id": 2, "kind": "sound", "day": "2026-10-02", "text": "", "cost": None, "data": {"normal": True, "situation": "", "peaks": [{"hz": 50, "db": 0}], "bands": [-1, -8, -15, -30, -40, -50], "beat_strength": 0}}],
                     "items": [{"id": 1, "object_id": 7, "title": "Rens pumpefilteret", "interval_days": 91, "last_done": "2026-10-02", "next_due": "2026-12-20", "how": "Skru filteret ud, og skyl det.", "status": "manufacturer", "evidence": [EV], "professional": False, "due": "late"},
                               {"id": 2, "object_id": 7, "title": "Afkalk maskinen", "interval_days": 182, "last_done": "", "next_due": "2027-06-20", "how": "", "status": "hypothesis", "evidence": [], "professional": False, "due": "ok"}]}

    def inv(self, status="done", n=4):
        steps = [{"key": k, "agent": k, "agent_name": a, "label": l, "status": "done" if i < n else "running" if i == n else "pending", "note": note if i < n else ""} for i, (k, a, l, note) in enumerate(STEPS)]
        return {"id": 3, "title": IDENT["name"], "question": "Hvorfor brummer den?", "first": {"text": "En frontbetjent vaskemaskine.", "answer": ""} if n else {}, "marks": [{"id": 11, "kind": "plate", "label": "Typeskilt", "note": "", "box": [120, 560, 300, 930]}, {"id": 11, "kind": "part", "label": "Låge", "note": "ok", "box": [330, 180, 860, 700]}, {"id": 11, "kind": "damage", "label": "Kalk", "note": "korrosion", "box": [700, 640, 820, 760]}] if n else [], "answer": None, "status": status, "object_id": 7 if status == "done" else None, "images": [11], "cover": 11, "identity": IDENT if n > 1 else {}, "steps": steps, "safety": SAFE if n > 1 else [], "sources": [], "notes": [], "unknown": ["Omdrejningstal"],
                "created_at": "2026-12-25T10:00:00+00:00", "files": [{"id": 11, "kind": "image", "name": "b.jpg"}, {"id": 12, "kind": "cad", "name": "pumpe.stl", "cad": CAD}], "stored": {"diagnosis_id": 5}, "diagnosis": {"symptom": "Hvorfor brummer den?", "causes": CAUSES, "questions": ["Kommer lyden ved tømning?"]} if status == "done" else None}

    def answer(self, m, p, body):
        self.calls.append((m, p))
        obj = {"id": 7, "name": IDENT["name"], "type": "vaskemaskine", "manufacturer": "Nordvask", "model": "NV-7412 X", "domain_label": "Husholdning og forbrugerelektronik", "status": "identified", "status_label": "Genkendt", "confidence": .98, "documented": 12,
               "summary": "En frontbetjent vaskemaskine til hjemmet.", "system": {"geometry": self.geo, "explanation": "Vandet løber ind i karret, og motoren drejer tromlen. Til sidst tømmer pumpen maskinen.", "links": [{"from": "Motor", "to": "Tromle", "how": "rem"}, {"from": "Styreprint", "to": "Motor", "how": "signal"}, {"from": "Styreprint", "to": "Afløbspumpe", "how": "el"}, {"from": "Dørlås", "to": "Styreprint", "how": "signal"}]},
               "components": COMPS, "facts": FACTS, "counts": {"manufacturer": 4, "hypothesis": 1}, "safety": SAFE, "related": [{"id": 8, "name": "Nordvask NV-7400", "why": "Samme delnummer: NV-55102"}],
               "owned": self.care["owned"], "documents": [{"title": "NV-7412 X Service Manual", "url": EV["url"], "doc_label": "Servicemanual", "doc_type": "service", "origin": "manufacturer", "site": "nordvask.example", "doc_version": "Rev. C", "retrieved_at": "2026-12-25", "exact_model": True}], "investigations": [{"id": 3, "title": IDENT["name"], "status": "done", "cover": 11}], "diagnoses": [self.diag] if self.diag else []}
        diag = {"id": 5, "symptom": "Hvorfor brummer den?", "outcome": "open", "causes": CAUSES, "questions": [], "plan": None}
        if p.endswith("/dimensions"):
            self.geo["dims"]["depth"] = {"mm": body["depth"], "text": "", "status": "user", "evidence": []}
            self.geo["complete"] = True
            return self.geo
        if p.endswith("/care") or p.endswith("/owned") or "/service" in p:
            if p.endswith("/done"):
                self.care["items"][0].update(due="ok", next_due="2027-03-27")
                self.care["log"].insert(0, {"id": 9, "kind": "service", "day": body["day"], "text": "Rens pumpefilteret.", "cost": body["cost"], "data": {}})
            return self.care
        if p.endswith("/log"):
            if body["kind"] == "sound":
                self.sound = body["sound"]
            return self.care
        if p == "/overview":
            return {"knowledge": 14, "objects_list": [obj], "due": [{**self.care["items"][0], "object": "Vaskemaskinen"}], "kinds": KINDS}
        if p == "/research-history":
            return {"investigations": [{k: v for k, v in self.inv().items() if k in ("id", "object_id", "title", "status", "cover", "created_at")}]}
        if p == "/investigations" and m == "POST":
            self.sent = body
            return self.inv("queued", 0)
        if p == "/investigations/3":
            self.polls += 1
            return self.inv("running", self.polls) if self.sent and self.polls < 4 else self.inv()
        if p == "/objects/7":
            return obj
        if p.startswith("/components/"):
            c = next(x for x in COMPS if x["id"] == int(p.split("/")[-1]))
            return {**c, "object": obj, "profile": {k: [f for f in FACTS if f["kind"] == k and f["component"]] for k in KINDS} if c["id"] == 1 else {}, "used_by": [{"component": "Styreprint"}] if c["id"] == 1 else [], "same_kind_in": [{"object_id": 8, "object": "Nordvask NV-7400"}] if c["id"] == 1 else []}
        if p == "/ask":
            return {"answer": "Den pumper vandet ud [1].", "lines": ["Afløbspumpe: Funktion: Pumper vandet ud [Fra fabrikanten]"]}
        if p == "/diagnose":
            self.diag = diag
            return diag
        if p == "/repair-plan":
            self.diag = {**diag, "plan": {"cause": "Blokeret pumpefilter", "cause_level": "probable", "cause_index": 0, "difficulty": "let", "time": "", "professional": False, "solution": "Rens filteret foran pumpen.", "from_manufacturer": True, "before": ["Træk stikket ud", "Luk for vandet"], "steps": ["Stil et fad under filteret", "Skru filteret ud, og rens det"],
                                          "professional_steps": [], "tools": ["Fad", "Klud"], "parts": [{"name": "Filterpakning", "part_number": ""}], "verify": ["Kør et tømmeprogram"], "safety": SAFE, "evidence": [EV]}}
            return self.diag
        if p == "/diagnoses/5/outcome" and body["outcome"] in ("ruled_out", "confirmed"):
            c = self.diag["causes"][body["cause"]]
            c["tested"] = body["outcome"]
            c["level"] = "confirmed" if body["outcome"] == "confirmed" else "possible"
            return self.diag
        if p == "/diagnoses/5/outcome":
            return {**(self.diag or diag), "outcome": "solved", "outcome_label": "løst", "cause": "Blokeret pumpefilter", "causes": [{**CAUSES[0], "level": "confirmed"}, CAUSES[1]]}
        if p == "/knowledge/verify":
            return FACTS[0]
        return self.inv()


async def run(p, name, size):
    b = await p.chromium.launch(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx = await b.new_context(viewport={"width": size[0], "height": size[1]}, service_workers="block", has_touch=name != "computer")
    await ctx.add_init_script("""localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x',name:'R'}));localStorage.setItem('jarvis_device_account','1');localStorage.setItem('jarvis_onboarded','1');""")
    page, srv, errors = await ctx.new_page(), Server(), []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}

    async def serve(route):
        f = ROOT / (route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html")
        if not f.is_file():
            return await route.fulfill(status=404, body="")
        await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": "text/javascript" if f.suffix in (".js", ".mjs") else mimetypes.guess_type(str(f))[0] or "application/octet-stream"})

    async def api(route):
        r, u = route.request, urlsplit(route.request.url).path
        if r.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h)
        if u.startswith("/api/engineering/files/"):
            cad = u.endswith("/12")
            return await route.fulfill(status=200, body=stl() if cad else png(), headers={**h, "content-type": "application/octet-stream" if cad else "image/png"})
        if u.startswith("/api/engineering") and srv.down:
            return await route.abort()
        if u.startswith("/api/engineering"):
            if u.endswith("/run"):
                await asyncio.sleep(6)
            return await route.fulfill(status=200, headers=h, body=json.dumps(srv.answer(r.method, u[len("/api/engineering"):], json.loads(r.post_data or "{}") if r.method in ("POST", "PUT") else None)))
        if u in ("/api/auth/me", "/api/me"):
            return await route.fulfill(status=200, headers=h, body=json.dumps({"id": 1, "email": "r@x", "role": "super_admin"}))
        if u.startswith("/api/sync"):
            return await route.abort()
        return await route.fulfill(status=200, headers=h, body=json.dumps([] if u in ("/api/jobs", "/api/agent-registry", "/api/custom-agents") else {"items": []}))
    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API, "blob:", "data:")) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)

    async def sec(k):
        """Et afsnit under Dele og viden."""
        if await page.locator(".tk-tabs [data-tab=alt].on").count() == 0:
            await page.click("[data-tab='alt']")
            await page.wait_for_selector(f"[data-sec={k}]")
        if not await page.evaluate(f"document.querySelector('[data-sec={k}]').open"):
            await page.click(f"[data-sec={k}] > summary")
        await page.wait_for_function(f"document.querySelector('[data-sec={k}] > .tk-body').childElementCount > 0")

    async def shot(n):
        await page.wait_for_function("!document.querySelector('.vt-enter')?.getAnimations().length")      # siden er gledet på plads
        assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"{name}/{n}: siden kan rulles sidelæns"
        small = await page.evaluate("[...document.querySelectorAll('.tk button, .tk label.btn')].filter(e => { const r = e.getBoundingClientRect(); return r.width && Math.max(r.height, 0) < 34 }).map(e => e.className + ':' + e.textContent.trim().slice(0, 30))")
        assert not small, f"{name}/{n}: for små knapper {small}"
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=str(SHOTS / f"{name}-{n}.png"), full_page=True)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("#view")
    await page.wait_for_timeout(1200)
    await page.evaluate("document.dispatchEvent(new CustomEvent('jarvis-go', { detail: 'teknik' }))")
    await page.wait_for_selector(".tk-row")
    # Egen del i menuen: tre indgange, der åbner hver sin visning, også når man lige har stået et andet sted i Teknik
    await page.evaluate("document.querySelector('#tabs button[data-tab=menu]').click()")
    await page.wait_for_selector("#sheet:not(.hidden) [data-tool=teknikfejl]")
    assert await page.evaluate("[...document.querySelectorAll('#sheet [data-cat=\"Teknik og reparation\"] button')].map(b => b.dataset.tool).join()") == "teknik,teknikfejl,teknikviden"
    await page.wait_for_timeout(400)
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        await page.screenshot(path=str(SHOTS / f"{name}-0-menu.png"))
    # menuen er længere end skærmen: rul ned til Teknik, som man selv ville gøre
    await page.evaluate("document.querySelector('#sheet [data-tool=teknikfejl]').scrollIntoView({ block: 'center' })")
    # menuen glider op; vent, til den ligger stille (en langsom maskine er ikke færdig efter 400 ms)
    await page.wait_for_function("(() => { const r = document.querySelector('#sheet [data-tool=teknikfejl]').getBoundingClientRect(); return r.height && r.bottom < innerHeight; })()", timeout=10000)
    await page.click("#sheet [data-tool=teknikfejl]")
    await page.wait_for_function("document.querySelector('.tk [data-send]')?.textContent === 'Find fejlen'")
    await page.wait_for_selector(".tk-row[data-obj]")
    await shot("0-fejl")
    await page.click(".tk-row[data-obj]")
    await page.wait_for_selector(".tk-sym")                                 # direkte til fejlfindingen
    await page.evaluate("document.querySelector('#sheet [data-tool=teknikviden]').click()")
    await page.wait_for_selector(".tk-find input")
    assert await page.locator(".tk-cam").count() == 0
    await page.evaluate("document.querySelector('#sheet [data-tool=teknik]').click()")
    await page.wait_for_selector(".tk-cam")
    await page.wait_for_selector(".tk-row")
    srv.down = True                                                        # serveren svarer ikke: det, man har skrevet, må ikke forsvinde
    await page.fill(".tk-new [data-text]", "Kladde")
    await page.evaluate("document.dispatchEvent(new CustomEvent('jarvis-go', { detail: 'teknik' }))")
    await page.wait_for_selector("[data-igen]")
    assert await page.locator(".tk-cam").count() == 1
    srv.down = False
    await page.click("[data-igen]")
    await page.wait_for_selector(".tk-row")
    await page.locator(".tk-new [data-in]").nth(1).set_input_files([{"name": "maskine.png", "mimeType": "image/png", "buffer": png()}])
    await page.wait_for_selector(".tk-thumbs img")
    await page.locator(".tk-new [data-in]").nth(1).set_input_files([{"name": "pumpe.stl", "mimeType": "model/stl", "buffer": stl()}])
    await page.wait_for_selector(".tk-file")
    await page.fill(".tk-new [data-text]", "Hvorfor brummer den?")
    await shot("1-start")
    await page.click(".tk-new [data-send]")
    await page.wait_for_selector(".tk-prog .tk-bar")
    await page.click("[data-steps] summary")
    await page.wait_for_selector(".tk-steps .running")
    assert srv.sent["images"][0].startswith("data:image/jpeg") and srv.sent["files"][0]["name"] == "pumpe.stl" and srv.sent["question"] == "Hvorfor brummer den?"
    await shot("2-i-gang")
    await page.wait_for_function("document.querySelector('.tk-svar')?.textContent.includes('Set på billedet')")      # første svar, længe før det hele er færdigt
    assert await page.evaluate("document.querySelector('[data-steps]').open"), "trinene klapper sammen, når siden opdateres"
    await page.wait_for_selector("[data-obj='7']", timeout=20000)
    assert "Genkendt" in await page.inner_text(".tk-id") and "Ingen er bekræftet" in await page.inner_text(".tk-diag")
    await page.wait_for_function("[...document.querySelectorAll('.tk-scanimg img')].every(i => i.naturalWidth > 0)")
    assert await page.locator(".tk-mark").count() == 3 and "Typeskilt" in await page.inner_text(".tk-marks")
    m = await page.evaluate("(() => { const a = document.querySelector('.tk-mark.plate').getBoundingClientRect(), b = document.querySelector('.tk-scanimg img').getBoundingClientRect(); return [(a.left - b.left) / b.width, a.width / b.width]; })()")
    assert abs(m[0] - .56) < .02 and abs(m[1] - .37) < .02, m                 # rammen ligger dér, hvor AI'en pegede
    await shot("3-faerdig")

    await page.click("[data-view3d]")
    await page.wait_for_selector(".tk-stage canvas")
    await page.wait_for_function("document.querySelector('.tk-stage').dataset.ready === '3'")
    pix = "(() => { const c = document.querySelector('.tk-stage canvas'), t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const g = t.getContext('2d'); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, t.width, t.height).data; let l = t.width, r = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) { const x = ((i - 3) / 4) % t.width; if (x < l) l = x; if (x > r) r = x; } return r - l; })()"
    await page.wait_for_timeout(500)
    assert await page.evaluate(pix) > 50, "3D-modellen er ikke tegnet"
    before = await page.evaluate("document.querySelector('.tk-stage canvas').toDataURL()")
    await page.locator("[data-ex]").fill("80")
    await page.wait_for_timeout(500)
    assert await page.evaluate("document.querySelector('.tk-stage canvas').toDataURL()") != before, "adskil ændrer ikke billedet"
    await page.click("[data-p='1']")
    assert "40 × 20 × 20" in await page.inner_text(".tk-pi")
    await shot("4-3d")
    await page.click("[data-p='1']")
    await page.locator("[data-ex]").fill("0")
    await page.evaluate("document.querySelector('.tk-stage').scrollIntoView({ block: 'center' })")
    await page.wait_for_timeout(900)
    bx = await page.locator(".tk-stage canvas").bounding_box()
    await page.mouse.click(bx["x"] + bx["width"] * .5, bx["y"] + bx["height"] * .5)
    await page.wait_for_function("document.querySelector('.tk-pi').textContent.includes('Del')")

    await page.click("[data-obj='7']")
    await page.wait_for_selector(".tk-tabs")
    await page.wait_for_selector(".tk-ring")
    await page.wait_for_selector(".tk-scanbox .tk-mark")
    assert "98" in await page.inner_text(".tk-ring")
    assert await page.get_attribute(".tk-tiles a", "href") == EV["url"]
    await shot("5-overblik")
    await page.click("[data-tabgo=fejl]")
    await page.wait_for_selector(".tk-sym")
    await sec("dele")
    await page.locator("g[data-comp='1']").click()
    await page.wait_for_selector(".tk-comp h4")
    assert "Fra fabrikanten" in await page.inner_text(".tk-one") and "AI-antagelse" in await page.inner_text(".tk-one")
    await page.fill(".tk-one [data-ask] input", "Hvad gør den?")
    await page.click(".tk-one [data-ask] button")
    await page.wait_for_selector(".tk-answer")
    await page.locator(".tk-one .tk-fact summary").first.click()
    await shot("6-dele")
    await page.locator(".tk-one [data-ok]").first.click()
    await page.wait_for_timeout(300)
    assert ("POST", "/knowledge/verify") in srv.calls
    await sec("dokumenter")
    assert "Servicemanual" in await page.inner_text(".tk-docs")
    await sec("model")
    assert "Fundet: Bredde 598 mm, Højde 848 mm" in await page.inner_text(".tk-bp")          # manualen havde ikke dybden: mål selv
    await page.fill(".tk-bp [name=depth]", "590")
    await page.click(".tk-bp [type=submit]")
    await page.wait_for_selector(".tk-sheet svg")
    assert await page.locator(".tk-sheet svg text", has_text="590 *").count() == 2
    await shot("13-tegning")
    await page.evaluate("Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })")
    for kind, head in (("pdf", b"%PDF-"), ("dxf", b"0\nSECTION"), ("stl", b"\0\0\0\0")):
        async with page.expect_download() as dl:
            await page.click(f"[data-bp={kind}]")
        data = pathlib.Path(await (await dl.value).path()).read_bytes()
        assert data[:len(head)] == head and len(data) > 800, kind
        if SHOTS and kind == "pdf":
            (SHOTS / f"{name}-maaltegning.pdf").write_bytes(data)
    await page.click("[data-built]")
    await page.wait_for_selector(".tk-stage canvas")
    await page.wait_for_function("document.querySelector('.tk-stage').dataset.ready === '4'")
    await page.locator("[data-ex]").fill("60")
    await page.click("[data-p='1']")
    assert "skønnet størrelse" in await page.inner_text(".tk-pi")
    await shot("14-model")
    await page.click("[data-tab='fejl']")
    await page.fill(".tk-sym textarea", "Den brummer")
    await page.click(".tk-sym button")
    await page.wait_for_selector("[data-diag]")
    await page.locator("[data-plan='0']").click()
    await page.wait_for_selector(".tk-plan")
    assert "delnummer ikke fundet" in await page.inner_text(".tk-plan")
    await shot("7-fejl")
    await page.click("[data-out='solved']")
    await page.wait_for_function("document.querySelector('.tk-diag').textContent.includes('Bekræftet')")
    # Vedligehold: marker som gjort med pris, og logbogen følger med
    await page.click("[data-tab='pleje']")
    await page.locator(".tk-svc summary").first.click()
    await page.fill("[data-done='1'] [name=cost]", "1.250,50")
    await shot("9-vedligehold")
    await page.click("[data-done='1'] [type=submit]")
    await page.wait_for_function("document.querySelector('.tk-log').textContent.includes('1.250,50 kr.')")
    # Overblik: rapport og mærkat er rigtige filer
    await page.click("[data-tab='overblik']")
    await page.evaluate("Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })")
    async with page.expect_download() as dl:
        await page.click("[data-pdf]")
    pdf = pathlib.Path(await (await dl.value).path()).read_bytes()
    assert (await dl.value).suggested_filename == "Vaskemaskinen.pdf" and pdf[:5] == b"%PDF-" and len(pdf) > 1500
    async with page.expect_download() as dl:
        await page.click("[data-qr]")
    label = pathlib.Path(await (await dl.value).path()).read_bytes()
    assert label[:4] == b"\x89PNG"
    if SHOTS:
        (SHOTS / f"{name}-maerkat.png").write_bytes(label)
        (SHOTS / f"{name}-rapport.pdf").write_bytes(pdf)
    await shot("10-overblik")
    # Lyd: den falske mikrofon bipper, så der er noget at måle
    await page.click("[data-tab='fejl']")
    await page.click("[data-rec]")
    await page.wait_for_selector(".tk-bars", timeout=20000)
    assert srv.sound["peaks"] and "Forskel fra normalt" in await page.inner_text(".tk-snd")
    await shot("12-lyd")
    # Guiden: nej → næste årsag → ja → plan
    srv.diag = {"id": 5, "symptom": "Den brummer", "outcome": "open", "outcome_label": "åben", "cause": "", "note": "", "plan": None, "questions": [], "causes": [dict(CAUSES[0]), dict(CAUSES[1])]}
    await sec("viden")
    await page.evaluate("location.hash = '#teknik=7'")                      # som når mærkaten scannes
    await page.wait_for_selector(".tk-own")
    await page.click("[data-tab='fejl']")
    await page.click("[data-guide]")
    await page.wait_for_selector(".tk-yn")
    await shot("11-guide")
    await page.click("[data-g=ruled_out]")
    await page.wait_for_function("document.querySelector('.tk-guide h3').textContent === 'Slidte tromlelejer'")
    await page.click("[data-g=confirmed]")
    await page.wait_for_selector("[data-gplan]")
    await page.click("[data-gplan]")
    await page.wait_for_selector(".tk-plan")
    await sec("viden")
    await page.fill(".tk-know textarea", "Remmen blev skiftet i maj")
    await page.click(".tk-know button")
    await page.wait_for_function("document.querySelector('.tk-know textarea')?.value === ''")
    assert ("POST", "/knowledge/update") in srv.calls
    await shot("8-viden")
    errs = [e for e in errors if not re.search(r"Failed to fetch|NetworkError|Load failed", e)]
    assert not errs, errs
    await b.close()
    print(f"OK {name}")


async def main():
    async with async_playwright() as p:
        for n, s in SIZES.items():
            await run(p, n, s)

asyncio.run(main())
