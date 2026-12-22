"""Browsertest: Enheder (Universal Device Manager) – broer, søgning, overblik, kort, inventar, detaljer, kommandoer,
tilladelser og godkendelser mod en falsk server (telefon + computer).

Kør:  python lite/tests/enheder_ui.py [mappe-til-skærmbilleder]
"""
import asyncio, json, mimetypes, pathlib, sys
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
BASE = "http://jarvis.test/"
API = "https://jarvis-backend-gilt-seven.vercel.app"


def dev(i, name, cat, label, caps, online=True, bridge=5, **k):
    return {"id": i, "bridge_id": bridge, "bridge": "Hjemme" if bridge == 5 else "Kontor", "stable_id": f"udn:{i}", "name": name, "custom_name": "",
            "discovered_name": name, "ip": f"192.168.1.{i}", "mac": "", "hostname": "", "manufacturer": k.get("brand", ""), "model": k.get("model", ""),
            "category": cat, "category_label": label, "os": "", "protocols": k.get("protocols", ["dlna"]), "capabilities": caps, "services": [],
            "state": k.get("state", ""), "confidence": 0.8, "online": online, "permission_level": k.get("perm", 3), "hidden": False,
            "controllable": any(c != "status" for c in caps), "how": k.get("how", ""), "first_seen_at": "2026-12-12T10:00:00Z",
            "last_seen_at": "2026-12-12T17:00:00Z"}


DEVICES = [dev(30, "Stue-TV", "tv", "TV", ["play", "pause", "volume", "mute", "off", "status", "play_url", "mirror", "key"], brand="LG", model="OLED55"),
           dev(60, "Køkken", "speaker", "Højttaler/radio", ["play", "pause", "volume", "status", "play_url"], brand="Sonos"),
           dev(70, "Indkørsel", "camera", "Kamera", ["snapshot", "status"], perm=2, protocols=["homeassistant"]),
           dev(80, "Ukendt vært", "other", "Ukendt enhed", [], online=False),
           dev(90, "Kontor-printer", "printer", "Printer", [], bridge=6, brand="HP")]


def actions_for(d):
    lv = {"status": 2, "snapshot": 4, "mirror": 4}
    out = []
    for c in d["capabilities"]:
        level = lv.get(c, 3)
        out.append({"command": c, "label": {"play": "Afspil", "pause": "Pause", "volume": "Lydstyrke", "mute": "Lydløs", "off": "Sluk", "status": "Status",
                                            "play_url": "Afspil adresse/radio", "mirror": "Del Mac-skærm", "key": "Knap", "snapshot": "Billede"}.get(c, c),
                    "level": level, "needs_approval": level == 4, "blocked": False, "permitted": level <= d["permission_level"]})
    return out


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0].split("#")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else (mimetypes.guess_type(str(f))[0] or "application/octet-stream")
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})


async def run(p, name, viewport):
    browser = await p.chromium.launch()
    ctx = await browser.new_context(viewport=viewport, service_workers="block")
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));")
    page = await ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    st = {"bridges": [], "devices": [], "approvals": [], "old": False, "lg": False}
    BR = lambda i, n, online=True: {"id": i, "name": n, "platform": "linux", "version": "1.4.0", "online": online, "last_seen_at": "2026-12-12T17:00:00Z",  # noqa: E731
                                     "last_scan_at": "2026-12-12T17:00:00Z", "last_scan_error": "", "network": {"cidr": "192.168.1.0/24"},
                                     "scan_minutes": 15, "devices": 0, "online_devices": 0, "capabilities": ["net_scan"], "health": "ok" if online else "offline"}

    async def api(route):
        req = route.request
        path, qs = (req.url[len(API):].split("?") + [""])[:2]
        h = {"content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}
        if req.method == "OPTIONS":
            return await route.fulfill(status=204, headers=h, body="")
        body = json.loads(req.post_data or "{}") if req.post_data else {}
        if req.method != "GET":
            calls.append((req.method, path, body))
        code, out = 200, {}
        if st["old"] and path.startswith("/api/network"):
            code, out = 404, {"detail": "Not Found"}
        elif path == "/api/network/overview":
            ds = st["devices"]
            out = {"bridges": len(st["bridges"]), "bridges_online": sum(b["online"] for b in st["bridges"]), "devices": len(ds),
                   "online": sum(d["online"] for d in ds), "offline": sum(not d["online"] for d in ds), "unknown": sum(d["category"] == "other" for d in ds),
                   "controllable": sum(d["controllable"] for d in ds), "pending_approvals": sum(a["status"] == "awaiting" for a in st["approvals"]),
                   "last_scan_at": "2026-12-12T17:00:00Z", "health": "ok" if st["bridges"] else "none"}
        elif path == "/api/network/bridges":
            out = st["bridges"]
        elif path == "/api/network/clouds":
            out = [{"id": "lg", "label": "LG ThinQ", "auth": "token", "covers": "LG-hvidevarer: ovn, vaskemaskine", "how": "Lav en nøgle", "url": "https://connect-pat.lgthinq.com",
                    "ready": True, "token_fallback": False, "connected": st["lg"], "bridge_id": 9 if st["lg"] else None, "error": "", "auto": True},
                   {"id": "homeconnect", "label": "Home Connect", "auth": "device", "covers": "Bosch, Siemens: ovn", "how": "Log ind", "url": "https://developer.home-connect.com",
                    "ready": st.get("hc_ready", False), "token_fallback": False, "connected": False, "bridge_id": None, "error": "",
                    "owner_keys": ["homeconnect_client_id"], "setup": ["Opret konto", "Registrér app (Device Flow)", "Kopiér Client ID"],
                    "redirect": API + "/api/network/clouds/callback"},
                   {"id": "smartthings", "label": "Samsung SmartThings", "auth": "oauth", "covers": "Samsung TV", "how": "Log ind", "url": "https://account.smartthings.com/tokens",
                    "ready": False, "token_fallback": True, "connected": st.get("st", False), "bridge_id": None, "error": "",
                    "auto": not st.get("st", False), "auto_via": "sky"}]
        elif path == "/api/network/clouds/lg/token":
            if body.get("token") != "lg-nogle-1234567890":
                code, out = 400, {"detail": "LG ThinQ: nøglen virker ikke længere – forbind igen"}
            else:
                st["lg"] = True
                st["bridges"].append({**BR(9, "LG ThinQ"), "platform": "cloud", "cloud": "lg", "version": "sky"})
                st["devices"].append(dev(95, "Ovn", "appliance", "Hvidevare", ["on", "off", "set", "status"], bridge=9, brand="LG", protocols=["lgthinq", "cloud"]))
                out = {"bridge_id": 9, "name": "LG ThinQ", "found": 1, "new": 1, "updated": 0, "offline": 0, "events": []}
        elif path.startswith("/api/network/bridges/") and req.method == "PATCH":
            b = next(x for x in st["bridges"] if str(x["id"]) == path.rsplit("/", 1)[1])
            b.update({k: v for k, v in body.items() if k in ("name", "scan_minutes")})
            out = b
        elif path == "/api/network/scan":
            st["devices"] = [dict(d) for d in DEVICES]
            out = {"scans": [{"bridge_id": b["id"], "bridge": b["name"], "status": "done", "devices": 4} for b in st["bridges"]]}
        elif path == "/api/network/devices":
            out = st["devices"]
        elif path.startswith("/api/network/devices/") and path.endswith("/actions"):
            nid = int(path.split("/")[4])
            d = next(x for x in st["devices"] if x["id"] == nid)
            if body["command"] == "snapshot":
                if d["permission_level"] < 4:
                    code, out = 403, {"detail": "Kræver niveau 4 – hæv tilladelsen"}
                else:
                    a = {"id": 500 + len(st["approvals"]), "action": "net_control", "args": {"command": "snapshot"}, "status": "awaiting", "approval": "pending",
                         "level": 4, "level_name": "Følsom", "requested_by": "user", "summary": "Billede", "device_name": d["name"], "created_at": "2026-12-12T17:00:00Z",
                         "expires_at": "2026-12-12T17:15:00Z", "error": "", "result": {}}
                    st["approvals"].insert(0, a)
                    out = {**a, "request_status": "awaiting_approval"}
            elif body["command"] == "off":
                out = {"id": 2, "action": "net_control", "args": {"command": "off"}, "status": "failed", "error": "TV'et venter på dig: vælg Ja på TV'et", "device_name": d["name"],
                       "request_status": "queued"}
            else:
                out = {"id": 3, "action": "net_play" if body["command"] == "play_url" else "net_control", "args": {"command": body["command"], **({"value": body["value"]} if "value" in body else {}), **({"radio": body["radio"]} if body.get("radio") else {})},
                       "status": "done", "result": {"volume": body.get("value"), "playing": "DR P3" if body.get("radio") else None}, "device_name": d["name"],
                       "request_status": "queued"}
        elif path.startswith("/api/network/devices/") and req.method == "PATCH":
            d = next(x for x in st["devices"] if str(x["id"]) == path.rsplit("/", 1)[1])
            d.update({k: v for k, v in body.items() if k in ("permission_level", "hidden")})
            if body.get("name"):
                d["name"] = d["custom_name"] = body["name"]
            out = d
        elif path.startswith("/api/network/devices/") and req.method == "DELETE":
            st["devices"] = [x for x in st["devices"] if str(x["id"]) != path.rsplit("/", 1)[1]]
            out = {"ok": True}
        elif path.startswith("/api/network/devices/"):
            d = next(x for x in st["devices"] if str(x["id"]) == path.rsplit("/", 1)[1])
            out = {**d, "actions": actions_for(d), "bridge_online": True, "drivers": [{"name": "dlna", "label": "DLNA/UPnP", "auth": "ingen", "protocols": ["dlna"]}],
                   "activity": [{"id": 1, "summary": "Lydstyrke", "status": "done", "requested_by": "agent:computer", "created_at": "2026-12-12T16:00:00Z", "error": "", "approval": ""}]}
        elif path == "/api/network/approvals":
            out = st["approvals"]
        elif path.endswith("/approve") or path.endswith("/reject"):
            a = next(x for x in st["approvals"] if str(x["id"]) == path.split("/")[4])
            ok = path.endswith("/approve")
            a.update(status="queued" if ok else "cancelled", approval="approved" if ok else "rejected")
            out = a
        elif path == "/api/network/clouds/smartthings/auto":
            out = {"via": "sky", "provider": "smartthings", "kind": "st_pat", "status": "spoergsmaal",
                   "tekst": "Log ind på SmartThings på skærmen (tryk Åbn skærmen), og tryk Fortsæt, når du er inde",
                   "live_url": "https://6080-box.e2b.app/vnc.html", "billede": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "trin": []}
        elif path == "/api/network/clouds/auto/next":
            st["sky_next"] = st.get("sky_next", 0) + 1
            if st["sky_next"] == 1:
                out = {"via": "sky", "status": "pause", "tekst": "Jarvis arbejder videre …", "trin": []}
            else:
                st["st"] = True
                out = {"via": "sky", "status": "faerdig", "tekst": "NØGLE: [gemt krypteret]", "setup": {"ok": True, "message": "Samsung SmartThings er forbundet: 1 apparater fundet"}}
        elif path == "/api/network/clouds/lg/auto":
            st["auto_polls"] = 0
            out = {"action_id": 777, "kind": "lg_token", "device": "Renés Mac", "message": "Jarvis arbejder på Renés Mac. Log ind i browseren, hvis den beder om det – resten klarer den selv."}
        elif path == "/api/device-actions/777":
            st["auto_polls"] = st.get("auto_polls", 0) + 1
            if st["auto_polls"] < 2:
                out = {"id": 777, "status": "running", "result": {}}
            else:
                if st["auto_polls"] == 2:
                    st["lg"] = True
                if st["lg"] and not any(b["id"] == 9 for b in st["bridges"]):
                    st["bridges"].append({**BR(9, "LG ThinQ"), "platform": "cloud", "cloud": "lg", "version": "sky"})
                    st["devices"].append(dev(95, "Ovn", "appliance", "Hvidevare", ["on", "off", "set", "status"], bridge=9, brand="LG", protocols=["lgthinq", "cloud"]))
                out = {"id": 777, "status": "done", "result": {"result": "NØGLE: [gemt krypteret]", "setup": {"ok": True, "message": "LG ThinQ er forbundet: 1 apparater fundet"}}}
        elif path == "/api/secrets" and req.method == "PUT":
            if body.get("name") == "homeconnect_client_id":
                st["hc_ready"] = True
            out = {"ok": True}
        elif path == "/api/devices/pair":
            out = {"code": "ABCD2345", "device_id": 5}
        elif path == "/api/devices":
            out = [{"id": b["id"], "name": b["name"], "status": "active", "online": True, "capabilities": ["net_scan"]} for b in st["bridges"]]
        elif path.startswith("/api/devices/") and req.method == "DELETE":
            st["bridges"] = [x for x in st["bridges"] if str(x["id"]) != path.rsplit("/", 1)[1]]
            out = {"ok": True}
        await route.fulfill(status=code, headers=h, body=json.dumps(out))

    await page.route("**/*", lambda r: r.abort() if not r.request.url.startswith((BASE, API)) else r.fallback())
    await page.route(BASE + "**", serve)
    await page.route(API + "/**", api)
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab]", state="attached", timeout=90000)
    assert await page.locator('[data-tool="enheder"]').count() >= 1, "Enheder mangler i menuen"
    open_page = "import('./app.js').then((m) => { m.go('chat'); m.go('enheder'); })"

    # 1) ingen bro → fanen Broer med vejledning og kode til Pi, Mac og Windows
    await page.evaluate(open_page)
    await page.wait_for_selector("#udmPair", state="attached", timeout=60000)
    assert "med en computer derhjemme" in (await page.inner_text("#udmBody")).lower()
    await page.click("details:has(#udmPair) > summary")
    await page.click("#udmPair")
    await page.wait_for_selector("#udmPairOut .pair-code")
    txt = await page.inner_text("#udmPairOut")
    assert "hub.sh | bash -s -- ABCD2345" in txt and "get.sh | bash -s -- ABCD2345" in txt and "jarvis-mac pair ABCD2345" in txt, txt
    if SHOTS: await page.screenshot(path=str(SHOTS / f"udm-{name}-1-bro.png"), full_page=True)

    # 1b) uden computer: LG via producentens sky (forkert nøgle → ærlig fejl, rigtig nøgle → apparater i registret)
    assert "uden computer derhjemme" in (await page.inner_text("#udmBody")).lower()
    assert "kræver ejeren" in await page.inner_text("[data-cloud=homeconnect]")
    # ejeren slår Home Connect til direkte i appen (nøglen gemmes krypteret på serveren)
    await page.fill("[data-okeys=homeconnect] input[name=homeconnect_client_id]", "HC-CLIENT-123456")
    await page.click("[data-okeys=homeconnect] button")
    await page.wait_for_selector("[data-cloud=homeconnect] [data-chc]")
    assert ("PUT", "/api/secrets", {"name": "homeconnect_client_id", "value": "HC-CLIENT-123456"}) in calls
    assert await page.locator("[data-cloud=smartthings] form").count() == 1          # personlig nøgle (24 t) uden ejerens opsætning
    # Jarvis gør det selv på Mac'en
    await page.click("[data-cauto=lg]")
    await page.wait_for_function("document.querySelector('[data-cloud=lg] [data-cout]')?.textContent.includes('arbejder på')")
    assert ("POST", "/api/network/clouds/lg/auto", {"country": "DK"}) in calls
    await page.wait_for_function("document.querySelector('[data-cloud=lg]')?.textContent.includes('Forbundet') || document.body.textContent.includes('1 apparater fundet')", timeout=30000)
    assert st["auto_polls"] >= 2
    st["bridges"], st["devices"], st["lg"] = [], [], False
    await page.evaluate(open_page)                                                   # åbn siden igen → henter frisk
    # uden computer: skycomputeren – log ind på skærmen, Fortsæt, Jarvis arbejder videre af sig selv til den er forbundet
    await page.wait_for_selector("[data-cauto=smartthings]")
    assert "ingen computer derhjemme" in (await page.inner_text("[data-cloud=smartthings]"))
    await page.click("[data-cauto=smartthings]")
    await page.wait_for_selector("[data-cloud=smartthings] [data-skylive]")
    assert await page.get_attribute("[data-cloud=smartthings] [data-skylive]", "href") == "https://6080-box.e2b.app/vnc.html"
    assert await page.locator("[data-cloud=smartthings] img.udm-skyshot").count() == 1
    await page.click("[data-cloud=smartthings] [data-skynext]")
    await page.wait_for_function("document.body.textContent.includes('SmartThings er forbundet')")
    await page.wait_for_function("document.querySelector('[data-cloud=smartthings] .badge')?.textContent.includes('forbundet')")
    assert st["sky_next"] == 2 and ("POST", "/api/network/clouds/auto/next", {"godkend": None}) in calls
    st["st"], st["sky_next"] = False, 0
    await page.evaluate(open_page)
    await page.wait_for_selector("[data-ctoken=lg] input")
    await page.fill("[data-ctoken=lg] input", "forkert-0000000000")
    await page.click("[data-ctoken=lg] button")
    await page.wait_for_function("document.querySelector('[data-cloud=lg] [data-cout]').textContent.includes('nøglen virker ikke')")
    await page.fill("[data-ctoken=lg] input", "lg-nogle-1234567890")
    await page.click("[data-ctoken=lg] button")
    await page.wait_for_selector(".udm-dev[data-open='95']")
    assert ("POST", "/api/network/clouds/lg/token", {"token": "lg-nogle-1234567890", "country": "DK"}) in calls
    if SHOTS: await page.screenshot(path=str(SHOTS / f"udm-{name}-1b-sky.png"), full_page=True)
    st["bridges"], st["devices"], st["lg"] = [], [], False

    # 2) to broer (hjem + kontor) → overblik, søg på alle netværk
    st["bridges"] = [BR(5, "Hjemme"), BR(6, "Kontor")]
    await page.evaluate(open_page)
    await page.click("[data-tab-udm=overblik]")
    await page.wait_for_selector("#udmScanAll")
    await page.click("#udmScanAll")
    await page.wait_for_function("document.querySelector('#udmScanOut').textContent.includes('Hjemme: 4 enheder')")
    assert ("POST", "/api/network/scan", {"bridge_id": None, "wait": True}) in calls
    # Beskeden vises, lige før siden har hentet de nye tal – vent på tallene, ikke kun på felterne
    await page.wait_for_function("[...document.querySelectorAll('.udm-tile')].some((t) => t.textContent.startsWith('5Enheder'))", timeout=20000)
    tiles = await page.inner_text(".udm-tiles")
    assert "5" in tiles and "Offline" in tiles, tiles
    assert "Ukendt vært" in await page.inner_text("#udmBody")            # offline-listen
    await page.wait_for_function("!document.querySelector('#view.vt-enter')")
    await page.wait_for_timeout(400)
    wide = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert wide <= 1, f"vandret scroll: {wide}px"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"udm-{name}-2-overblik.png"), full_page=True)

    # 3) kortet: én ø pr. bro, enhederne rundt om
    await page.click("[data-tab-udm=kort]")
    await page.wait_for_selector(".udm-map")
    assert await page.locator(".udm-node.bridge").count() == 2 and await page.locator(".udm-node[data-open]").count() == 5
    assert await page.locator(".udm-link").count() == 5
    if SHOTS: await page.screenshot(path=str(SHOTS / f"udm-{name}-3-kort.png"), full_page=True)

    # 4) inventar: søg og filtrér
    await page.click("[data-tab-udm=enheder]")
    await page.wait_for_selector("#udmQ")
    heads = await page.eval_on_selector_all("#udmInv h3", "els => els.map(e => e.childNodes[0].textContent.trim())")
    assert heads == ["TV og streaming", "Radio og højttalere", "Kameraer", "Printere", "Ukendte enheder"], heads
    await page.fill("#udmQ", "sonos")
    assert await page.locator("#udmInv .udm-dev").count() == 1
    await page.fill("#udmQ", "")
    await page.select_option("#udmStatus", "offline")
    assert await page.locator("#udmInv .udm-dev").count() == 1
    await page.select_option("#udmStatus", "")
    await page.select_option("#udmBridge", "6")
    assert await page.locator("#udmInv .udm-dev").count() == 1
    await page.select_option("#udmBridge", "")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"udm-{name}-4-inventar.png"), full_page=True)

    # 5) detaljer: lydstyrke, radio, en fejl fra TV'et, en grå følsom knap
    await page.click(".udm-dev[data-open='30']")
    await page.wait_for_selector("#udmVolGo")
    assert "DLNA/UPnP" in await page.inner_text("#udmBody") and "AI" in await page.inner_text("#udmBody")
    assert await page.is_disabled("[data-cmd=mirror]"), "skærmdeling kræver niveau 4"
    await page.fill("#udmVol", "35")
    await page.click("#udmVolGo")
    await page.wait_for_function("document.querySelector('#udmOut').textContent.includes('lydstyrke 35')")
    last = calls[-1]
    assert last[1] == "/api/network/devices/30/actions" and last[2]["command"] == "volume" and last[2]["value"] == 35 and last[2]["idempotency_key"].startswith("ui-"), last
    await page.fill("#udmPlay input", "P3")
    await page.click("#udmPlay button")
    await page.wait_for_function("document.querySelector('#udmOut').textContent.includes('DR P3')")
    n = len(calls)
    await page.fill("#udmPlay input", "file:///etc/passwd")
    await page.click("#udmPlay button")
    await page.wait_for_timeout(300)
    assert len(calls) == n, "en fil-adresse må aldrig sendes"
    await page.click("[data-cmd=off]")
    await page.wait_for_function("document.querySelector('#udmOut').textContent.includes('vælg Ja på TV')")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"udm-{name}-5-detaljer.png"), full_page=True)
    await page.click("#udmBack")

    # 6) kamera: hæv tilladelsen → billede kræver godkendelse → godkend
    await page.click(".udm-dev[data-open='70']")
    await page.wait_for_selector("#udmPerm")
    assert await page.is_disabled("[data-cmd=snapshot]")
    await page.select_option("#udmPerm", "4")
    await page.click("#udmSave")
    await page.wait_for_function("document.querySelector('[data-cmd=snapshot]') && !document.querySelector('[data-cmd=snapshot]').disabled")
    assert ("PATCH", "/api/network/devices/70", {"name": "", "permission_level": 4, "hidden": False}) in calls
    await page.click("[data-cmd=snapshot]")
    await page.wait_for_selector(".udm-appr [data-approve]")
    assert "Indkørsel" in await page.inner_text(".udm-appr") and "Niveau 4" in await page.inner_text(".udm-appr")
    if SHOTS: await page.screenshot(path=str(SHOTS / f"udm-{name}-6-godkend.png"), full_page=True)
    await page.click(".udm-appr [data-approve]")
    await page.wait_for_function("document.querySelector('[data-aout]').textContent.includes('Godkendt')")
    assert calls[-1][1].endswith("/approve")

    # 7) broer: omdøb + interval, fjern
    await page.click("[data-tab-udm=broer]")
    await page.wait_for_selector("[data-bridge='6'] [data-bsave]")
    await page.fill("[data-bridge='6'] [data-bname]", "Værksted")
    await page.select_option("[data-bridge='6'] [data-bmin]", "60")
    await page.click("[data-bridge='6'] [data-bsave]")
    await page.wait_for_function("[...document.querySelectorAll('[data-bridge] b')].some(b => b.textContent === 'Værksted')")
    assert ("PATCH", "/api/network/bridges/6", {"name": "Værksted", "scan_minutes": 60}) in calls
    await page.click("[data-bridge='6'] [data-brevoke]")
    await page.wait_for_function("!document.querySelector(\"[data-bridge='6']\")")
    assert ("DELETE", "/api/devices/6", {}) in calls

    # 8) gammel server uden registret → ærlig besked
    st["old"] = True
    await page.evaluate(open_page)
    await page.wait_for_function("document.querySelector('#udmBody')?.textContent.includes('kender ikke enhedsregistret')")
    assert not errors, errors
    await browser.close()
    print(f"ok {name}")


async def main():
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        await run(p, "telefon", {"width": 390, "height": 844})
        await run(p, "computer", {"width": 1280, "height": 800})


asyncio.run(main())
