"""Enheder uden computer derhjemme: producenternes skyer (LG ThinQ, Home Connect, SmartThings, Sonos) – mod falske API'er."""
import json
import os

import pytest

from app.services import device_cloud as DC
from app.services import network as nw

OVEN_PROFILE = {"property": [{"location": {"locationName": "UPPER"},
                              "operation": {"ovenOperationMode": {"type": "enum", "mode": ["r", "w"], "value": {"r": ["STOP"], "w": ["START", "STOP"]}}},
                              "temperature": {"targetTemperatureC": {"type": "range", "mode": ["w"], "value": {"w": {"min": 30, "max": 250, "step": 5}}},
                                              "unit": "C"},
                              "runState": {"currentState": {"type": "enum", "mode": ["r"], "value": {"r": ["INITIAL", "PREHEATING"]}}}}]}
AC_PROFILE = {"property": {"operation": {"airConOperationMode": {"type": "enum", "mode": ["r", "w"], "value": {"w": ["POWER_ON", "POWER_OFF"]}}}}}
FRIDGE_PROFILE = {"property": {"temperature": {"targetTemperature": {"type": "range", "mode": ["r"], "value": {"r": {"min": 1, "max": 7}}}}}}


# ------------------------------------------------------------------ rene
def test_lg_profile_drives_what_jarvis_can_do():
    assert DC.lg_region("DK") == "eic" and DC.lg_region("US") == "aic" and DC.lg_region("KR") == "kic"
    h = DC.lg_headers("tok", "dk", "jarvis-1")
    assert h["x-country"] == "DK" and h["x-api-key"] == DC.LG_API_KEY and h["x-service-phase"] == "OP" and len(h["x-message-id"]) == 22
    assert DC.lg_caps(OVEN_PROFILE) == ["on", "off", "set", "status"]
    assert DC.lg_caps(AC_PROFILE) == ["on", "off", "status"]
    assert DC.lg_caps(FRIDGE_PROFILE) == ["status"]                      # kun-læs → kan kun ses
    assert DC.lg_payload(OVEN_PROFILE, "on") == {"operation": {"ovenOperationMode": "START"}, "location": {"locationName": "UPPER"}}
    assert DC.lg_payload(OVEN_PROFILE, "set", "180") == {"temperature": {"targetTemperatureC": 180}, "location": {"locationName": "UPPER"}}
    assert DC.lg_payload(AC_PROFILE, "off") == {"operation": {"airConOperationMode": "POWER_OFF"}}
    with pytest.raises(DC.CloudError, match="mellem 30 og 250"):
        DC.lg_payload(OVEN_PROFILE, "set", 400)
    with pytest.raises(DC.CloudError, match="tillader ikke"):
        DC.lg_payload(FRIDGE_PROFILE, "on")
    found = DC.lg_found([{"deviceId": "d1", "deviceInfo": {"deviceType": "DEVICE_OVEN", "alias": "Ovn", "modelName": "LSE4616"}},
                         {"deviceId": "d2", "deviceInfo": {"deviceType": "DEVICE_AIR_CONDITIONER", "alias": "Aircon"}}, {"deviceInfo": {}}],
                        {"d1": OVEN_PROFILE, "d2": AC_PROFILE})
    assert [(f["stable_id"], f["kind"], f["can"]) for f in found] == [("lg:d1", "appliance", ["on", "off", "set", "status"]),
                                                                       ("lg:d2", "thermostat", ["on", "off", "status"])]
    assert all(nw.clean_found(f) for f in found)                       # passer ind i registret uden IP
    assert DC.lg_state_text({"runState": {"currentState": "PREHEATING"}, "temperature": {"targetTemperature": 180, "unit": "C"}}) == "PREHEATING · 180 °C"


def test_home_connect_requests():
    f = DC.hc_found([{"haId": "SIEMENS-HB-1", "name": "Ovn", "type": "Oven", "brand": "SIEMENS", "enumber": "HB676G", "connected": True},
                     {"haId": "BOSCH-SMV-2", "name": "Opvasker", "type": "Dishwasher", "brand": "BOSCH", "connected": False}])
    assert f[0]["can"] == ["on", "off", "status", "set", "stop"] and f[0]["brand"] == "Siemens" and f[1]["can"] == ["status"]
    m, p, b = DC.hc_request("X", "Oven", "set", "200")
    assert (m, p) == ("PUT", "/api/homeappliances/X/programs/active")
    assert b["data"]["options"] == [{"key": "Cooking.Oven.Option.SetpointTemperature", "value": 200, "unit": "°C"}]
    assert DC.hc_request("X", "Oven", "off", None)[2]["data"]["value"].endswith("Standby")
    assert DC.hc_request("X", "Dishwasher", "off", None)[2]["data"]["value"].endswith("Off")
    assert DC.hc_request("X", "Oven", "stop")[0] == "DELETE"
    for bad in (("Oven", "set", 500), ("Dishwasher", "set", 60)):
        with pytest.raises(DC.CloudError):
            DC.hc_request("X", *bad)
    assert DC.hc_status_text([{"key": "BSH.Common.Status.OperationState", "value": "BSH.Common.EnumType.OperationState.Run"},
                              {"key": "BSH.Common.Status.RemoteControlStartAllowed", "value": True}]) == "Run · fjernstart tilladt"


def test_smartthings_categories_and_commands():
    tv = {"deviceId": "t1", "label": "Stue-TV", "ocf": {"deviceType": "oic.d.tv", "manufacturerName": "Samsung"},
          "components": [{"id": "main", "capabilities": [{"id": c} for c in ("switch", "audioVolume", "audioMute", "mediaPlayback", "tvChannel")]}]}
    lock = {"deviceId": "l1", "label": "Hoveddør", "components": [{"id": "main", "capabilities": [{"id": "lock"}, {"id": "battery"}]}]}
    lamp = {"deviceId": "p1", "label": "Lampe", "components": [{"id": "main", "capabilities": [{"id": "switch"}, {"id": "switchLevel"}]}]}
    oven = {"deviceId": "o1", "label": "Ovn", "name": "Samsung Oven", "components": [{"id": "main", "capabilities": [{"id": "ovenOperatingState"}, {"id": "switch"}]}]}
    f = {x["stable_id"]: x for x in DC.st_found([tv, lock, lamp, oven])}
    assert f["st:t1"]["kind"] == "tv" and {"on", "off", "volume", "mute", "play", "status"} <= set(f["st:t1"]["can"])
    assert f["st:l1"]["kind"] == "lock" and f["st:l1"]["can"] == ["status"]          # låse kan aldrig låses op herfra
    assert f["st:p1"]["kind"] == "light" and "set" in f["st:p1"]["can"] and f["st:o1"]["kind"] == "appliance"
    assert DC.st_commands("volume", 140, set()) == [{"component": "main", "capability": "audioVolume", "command": "setVolume", "arguments": [100]}]
    assert DC.st_commands("set", "40", {"switchLevel"})[0]["arguments"] == [40]
    assert DC.st_commands("off", None, set())[0]["command"] == "off"
    with pytest.raises(DC.CloudError):
        DC.st_commands("set", 99, {"thermostatHeatingSetpoint"})
    assert DC.st_status_text({"components": {"main": {"switch": {"switch": {"value": "on"}}, "audioVolume": {"volume": {"value": 12}}}}}) == "on · lyd 12"


def test_sonos_players_and_requests():
    hh = [{"id": "H1", "groups": [{"id": "G1", "playerIds": ["P1", "P2"], "playbackState": "PLAYBACK_STATE_PLAYING"}],
           "players": [{"id": "P1", "name": "Køkken"}, {"id": "P2", "name": "Stue"}]}]
    f = DC.sonos_found(hh)
    assert [x["stable_id"] for x in f] == ["sonos:P1", "sonos:P2"] and f[0]["state"] == "playing" and f[0]["kind"] == "speaker"
    assert DC.sonos_group_of(hh, "P2") == "G1"
    with pytest.raises(DC.CloudError):
        DC.sonos_group_of(hh, "P9")
    assert DC.sonos_request("G1", "volume", 30) == ("POST", "/groups/G1/groupVolume", {"volume": 30})
    assert DC.sonos_request("G1", "volume_down")[2] == {"volumeDelta": -5}
    assert DC.sonos_request("G1", "status")[0] == "GET"


def test_remote_start_of_appliances_always_needs_approval():
    assert nw.level_for("appliance", "on") == 4 and nw.level_for("appliance", "set") == 4
    assert nw.level_for("appliance", "off") == 3 and nw.level_for("appliance", "stop") == 3
    assert nw.level_for("thermostat", "set") == 3
    assert nw.is_cloud(type("B", (), {"platform": "cloud"})()) and not nw.is_cloud(type("B", (), {"platform": "linux"})())
    assert DC.oauth_url("sonos", "cid", "https://x/cb", "st").startswith(DC.SONOS_AUTH + "?client_id=cid")
    assert "r%3Adevices%3A%2A" in DC.oauth_url("smartthings", "cid", "https://x/cb", "st")


def test_cloud_refresh_schedule():
    from datetime import datetime, timedelta, timezone
    now = datetime(2026, 12, 12, 20, 0, tzinfo=timezone.utc)
    B = lambda settings, last: type("B", (), {"settings": settings, "last_scan_at": last})()  # noqa: E731
    assert nw.cloud_due(B({"scan_minutes": 60}, None), now)
    assert not nw.cloud_due(B({"scan_minutes": 60}, now - timedelta(minutes=30)), now)
    assert nw.cloud_due(B({"scan_minutes": 60}, now - timedelta(minutes=61)), now)
    assert nw.cloud_due(B({}, now - timedelta(hours=2)), now)                 # standard: hver time
    assert not nw.cloud_due(B({"scan_minutes": 0}, None), now)               # 0 = kun når du beder om det
    assert all(DC.PROVIDERS[p].get("setup") for p in ("homeconnect", "smartthings", "sonos"))


def test_self_setup_goals_parse_and_scrub():
    from app.services import cloud_setup as CS
    from app.services import devices as dv
    for kind in ("lg_token", "st_pat", "hc_app", "sonos_app", "oauth_approve", "hc_approve"):
        task, url = CS.goal_for(kind, label="Sonos", redirect="https://x/api/network/clouds/callback", url="https://api.sonos.com/login")
        assert url.startswith("https://") and "ALDRIG adgangskoder" in task
        dv.validate("computer_task", {"task": task, "start_url": url, "max_steps": 45})      # går igennem serverens egne regler
    assert "https://x/api/network/clouds/callback" in CS.goal_for("sonos_app", redirect="https://x/api/network/clouds/callback")[0]
    assert CS.parse("lg_token", "Færdig.\nNØGLE: thinqpat_abcdef1234567890") == {"token": "thinqpat_abcdef1234567890"}
    assert CS.parse("lg_token", "Jeg fandt ingen nøgle") == {}
    assert CS.parse("sonos_app", "CLIENT_ID: 1234-abcd-5678 CLIENT_SECRET: s3cr3t-value") == {"client_id": "1234-abcd-5678", "client_secret": "s3cr3t-value"}
    assert CS.parse("hc_app", "CLIENT_ID: ABCDEF123456") == {"client_id": "ABCDEF123456"}
    assert CS.parse("oauth_approve", "GODKENDT") == {"approved": True}
    res = {"result": "NØGLE: thinqpat_abcdef1234567890", "log": ["skrev thinqpat_abcdef1234567890"], "steps": 9}
    clean = CS.scrub(res, ["thinqpat_abcdef1234567890"])
    assert "thinqpat_abcdef1234567890" not in str(clean) and clean["steps"] == 9
    with pytest.raises(ValueError):
        CS.goal_for("ukendt")
    # uden Mac: skycomputeren får samme opgave, men med dens egne værktøjer (ask i stedet for tell+wait)
    for kind in ("lg_token", "st_pat", "hc_app", "sonos_app", "oauth_approve", "hc_approve"):
        task, url = CS.goal_for(kind, label="Sonos", redirect="https://x/cb", url="https://login.x/a", via="sky")
        assert task.startswith(f"Åbn først {url} med goto") and "tell" not in task and "på din Mac" not in task
        assert "ALDRIG adgangskoder" in task and ("hvor svar er" in task)
    assert CS.pick_via(None, mac_online=True, sky_ready=True) == "mac"
    assert CS.pick_via(None, mac_online=False, sky_ready=True) == "sky"
    assert CS.pick_via(None, mac_online=False, sky_ready=False) is None
    assert CS.pick_via("sky", mac_online=True, sky_ready=True) == "sky"
    assert CS.pick_via("mac", mac_online=False, sky_ready=True) is None


# ------------------------------------------------------------------ HTTP mod Postgres
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Resten kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

import httpx  # noqa: E402

from test_tenant_api import client, run, users  # noqa: E402,F401


def lg_cloud(calls):
    def handler(req: httpx.Request):
        calls.append((req.method, req.url.path, req.headers.get("authorization"), json.loads(req.content or b"null")))
        if req.headers.get("authorization") != "Bearer lg-token-123456789":
            return httpx.Response(401, json={"error": {"code": "1218", "message": "Invalid token"}})
        assert req.url.host == "api-eic.lgthinq.com" and req.headers["x-api-key"] == DC.LG_API_KEY
        if req.url.path == "/devices":
            return httpx.Response(200, json={"response": [{"deviceId": "oven1", "deviceInfo": {"deviceType": "DEVICE_OVEN", "alias": "Ovn"}},
                                                           {"deviceId": "ac1", "deviceInfo": {"deviceType": "DEVICE_AIR_CONDITIONER", "alias": "Aircon"}}]})
        if req.url.path.endswith("/profile"):
            return httpx.Response(200, json={"response": OVEN_PROFILE if "oven1" in req.url.path else AC_PROFILE})
        if req.url.path.endswith("/control"):
            assert req.headers["x-conditional-control"] == "true"
            return httpx.Response(200, json={"response": {}})
        if req.url.path.endswith("/state"):
            return httpx.Response(200, json={"response": {"runState": {"currentState": "PREHEATING"}}})
        return httpx.Response(404, json={"error": {"message": "?"}})
    return handler


@pytest.fixture()
def fake_cloud(monkeypatch):
    calls = []
    transport = httpx.MockTransport(lg_cloud(calls))

    async def _http():
        return httpx.AsyncClient(transport=transport)
    monkeypatch.setattr(DC, "_http", _http)
    return calls


def test_lg_without_any_computer_at_home(users, fake_cloud):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            lst = (await c.get("/api/network/clouds", headers=a)).json()
            lg = next(x for x in lst if x["id"] == "lg")
            assert lg["ready"] and not lg["connected"]
            assert next(x for x in lst if x["id"] == "homeconnect")["ready"] is False            # ejeren har ikke lagt nøglen ind
            bad = await c.post("/api/network/clouds/lg/token", json={"token": "forkert-nogle-0000000", "country": "DK"}, headers=a)
            assert bad.status_code == 400 and "nøglen virker ikke" in bad.json()["detail"]
            r = await c.post("/api/network/clouds/lg/token", json={"token": "lg-token-123456789", "country": "DK"}, headers=a)
            assert r.status_code == 200, r.text
            assert r.json()["found"] == 2 and r.json()["name"] == "LG ThinQ"
            # skyforbindelsen er en bro i registret – men ikke en computer
            br = (await c.get("/api/network/bridges", headers=a)).json()
            assert br[0]["cloud"] == "lg" and br[0]["online"] is True
            assert (await c.get("/api/devices", headers=a)).json() == []
            assert (await c.get("/api/network/bridges", headers=b)).json() == []
            devs = {d["stable_id"]: d for d in (await c.get("/api/network/devices", headers=a)).json()}
            oven, ac = devs["lg:oven1"], devs["lg:ac1"]
            assert oven["category"] == "appliance" and set(oven["capabilities"]) == {"on", "off", "set", "status"}
            # slukke (niveau 3) udføres med det samme gennem LG's sky
            r = (await c.post(f"/api/network/devices/{ac['id']}/actions", json={"command": "off"}, headers=a)).json()
            assert r["status"] == "done" and r["request_status"] == "queued", r
            assert fake_cloud[-1][1] == "/devices/ac1/control" and fake_cloud[-1][3] == {"operation": {"airConOperationMode": "POWER_OFF"}}
            # at starte ovnen på afstand kræver godkendelse – også når enhedens loft er 4
            assert (await c.post(f"/api/network/devices/{oven['id']}/actions", json={"command": "set", "value": 180}, headers=a)).status_code == 403
            await c.patch(f"/api/network/devices/{oven['id']}", json={"permission_level": 4}, headers=a)
            n = len(fake_cloud)
            p = (await c.post(f"/api/network/devices/{oven['id']}/actions", json={"command": "set", "value": 180}, headers=a)).json()
            assert p["request_status"] == "awaiting_approval" and len(fake_cloud) == n                # intet sendt til LG endnu
            ok = (await c.post(f"/api/network/commands/{p['id']}/approve", headers=a)).json()
            assert ok["status"] == "done" and fake_cloud[-1][3] == {"temperature": {"targetTemperatureC": 180}, "location": {"locationName": "UPPER"}}
            st = (await c.post(f"/api/network/devices/{oven['id']}/actions", json={"command": "status"}, headers=a)).json()
            assert st["status"] == "done" and st["result"]["state"] == "PREHEATING"
            # søg igen = hent listen fra skyen
            sc = (await c.post("/api/network/scan", json={}, headers=a)).json()
            assert sc["scans"][0]["status"] == "done" and sc["scans"][0]["devices"] == 2
            # afbryd: nøglen slettes og enhederne forsvinder
            assert (await c.delete(f"/api/devices/{br[0]['id']}", headers=a)).status_code == 200
            assert (await c.get("/api/network/devices", headers=a)).json() == []
            assert not next(x for x in (await c.get("/api/network/clouds", headers=a)).json() if x["id"] == "lg")["connected"]
    run(scenario())


def test_oauth_clouds_explain_missing_owner_setup(users):  # noqa: F811
    _, a, _ = users

    async def scenario():
        async with client() as c:
            r = await c.post("/api/network/clouds/sonos/oauth", headers=a)
            assert r.status_code == 409 and "sonos_client_id" in r.json()["detail"] and "/api/network/clouds/callback" in r.json()["detail"]
            r = await c.post("/api/network/clouds/homeconnect/start", headers=a)
            assert r.status_code == 409 and "homeconnect_client_id" in r.json()["detail"]
            cb = await c.get("/api/network/clouds/callback?code=x&state=findes-ikke-0000000000000", follow_redirects=False)
            assert cb.status_code == 302 and "enhed_fejl" in cb.headers["location"]
    run(scenario())


def test_owner_sees_setup_and_can_switch_a_cloud_on(users):  # noqa: F811
    owner, a, _ = users

    async def scenario():
        async with client() as c:
            hc = next(x for x in (await c.get("/api/network/clouds", headers=owner)).json() if x["id"] == "homeconnect")
            assert not hc["ready"] and hc["owner_keys"] == ["homeconnect_client_id"] and hc["setup"]
            sonos = next(x for x in (await c.get("/api/network/clouds", headers=owner)).json() if x["id"] == "sonos")
            assert sonos["redirect"].endswith("/api/network/clouds/callback")
            mine = next(x for x in (await c.get("/api/network/clouds", headers=a)).json() if x["id"] == "homeconnect")
            assert "setup" not in mine and "owner_keys" not in mine                  # almindelige brugere ser ikke ejerens trin
            assert (await c.put("/api/secrets", json={"name": "homeconnect_client_id", "value": "HC-CLIENT-123456"}, headers=owner)).status_code == 200
            hc = next(x for x in (await c.get("/api/network/clouds", headers=a)).json() if x["id"] == "homeconnect")
            assert hc["ready"] is True
            await c.delete("/api/secrets/homeconnect_client_id", headers=owner)
    run(scenario())


def test_heartbeat_refreshes_due_clouds(users, fake_cloud):  # noqa: F811
    _, a, _ = users

    async def scenario():
        async with client() as c:
            r = await c.post("/api/network/clouds/lg/token", json={"token": "lg-token-123456789", "country": "DK"}, headers=a)
            bid = r.json()["bridge_id"]
            from sqlalchemy import update

            from app.db.models import Device
            from app.db.session import SessionLocal
            from app.db.tenant import system_session
            async with system_session(SessionLocal) as s:
                from datetime import datetime, timedelta, timezone
                await s.execute(update(Device).where(Device.id == bid).values(last_scan_at=datetime.now(timezone.utc) - timedelta(hours=2)))
                await s.commit()
            n = len([x for x in fake_cloud if x[1] == "/devices"])
            out = await nw.refresh_due_clouds()
            assert out["ok"] >= 1 and len([x for x in fake_cloud if x[1] == "/devices"]) == n + 1
            assert (await nw.refresh_due_clouds())["due"] == 0                      # lige hentet → ikke igen før om en time
            await c.delete(f"/api/devices/{bid}", headers=a)
    run(scenario())


def test_jarvis_sets_up_lg_by_itself_on_the_mac(users, fake_cloud):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/network/clouds/lg/auto", json={"country": "DK"}, headers=a)).status_code == 409   # ingen Mac
            code = (await c.post("/api/devices/pair", headers=a)).json()["code"]
            mac = (await c.post("/api/device/claim", json={"code": code, "name": "Renés Mac", "capabilities": ["computer_task", "look"]})).json()
            tok = {"X-Device-Token": mac["token"]}
            lg = next(x for x in (await c.get("/api/network/clouds", headers=a)).json() if x["id"] == "lg")
            assert lg["auto"] is True
            r = (await c.post("/api/network/clouds/lg/auto", json={"country": "DK"}, headers=a)).json()
            assert r["kind"] == "lg_token" and r["device"] == "Renés Mac"
            got = (await c.get("/api/device/next?wait=0", headers=tok)).json()
            assert got[0]["action"] == "computer_task" and got[0]["args"]["start_url"] == "https://connect-pat.lgthinq.com"
            assert "ALDRIG adgangskoder" in got[0]["args"]["task"]
            # Mac'en melder nøglen → serveren forbinder selv og sletter nøglen fra loggen
            await c.post(f"/api/device/actions/{got[0]['id']}/result", json={"ok": True, "result": {
                "result": "NØGLE: lg-token-123456789", "log": ["læste lg-token-123456789"], "steps": 11}}, headers=tok)
            done = (await c.get(f"/api/device-actions/{r['action_id']}", headers=a)).json()
            assert done["result"]["setup"]["ok"] is True and "2 apparater" in done["result"]["setup"]["message"], done
            assert "lg-token-123456789" not in json.dumps(done)
            assert next(x for x in (await c.get("/api/network/clouds", headers=a)).json() if x["id"] == "lg")["connected"]
            assert len((await c.get("/api/network/devices", headers=a)).json()) == 2
            assert (await c.get(f"/api/device-actions/{r['action_id']}", headers=b)).status_code == 404
            # almindelige brugere kan ikke få Jarvis til at registrere ejerens apps
            assert (await c.post("/api/network/clouds/homeconnect/auto", json={}, headers=a)).status_code == 409
            # forkert/ingen nøgle fundet → ærlig besked, intet forbundet
            r2 = (await c.post("/api/network/clouds/smartthings/auto", json={}, headers=a)).json()
            assert r2["kind"] == "st_pat"
            got = (await c.get("/api/device/next?wait=0", headers=tok)).json()
            await c.post(f"/api/device/actions/{got[0]['id']}/result", json={"ok": True, "result": {"result": "Siden krævede login"}}, headers=tok)
            d2 = (await c.get(f"/api/device-actions/{r2['action_id']}", headers=a)).json()
            assert d2["result"]["setup"]["ok"] is False and "fandt ikke nøglen" in d2["result"]["setup"]["message"]
            for br in (await c.get("/api/network/bridges", headers=a)).json():
                await c.delete(f"/api/devices/{br['id']}", headers=a)
            await c.delete(f"/api/devices/{mac['device_id']}", headers=a)
    run(scenario())


def test_jarvis_sets_up_lg_without_any_computer_on_the_skycomputer(users, fake_cloud, monkeypatch):  # noqa: F811
    from app.services import cloudpc as CP
    owner, a, _ = users
    seen = []

    async def fake_run(db, user_id, *, opgave=None, godkend=None, ny=False):
        seen.append({"opgave": opgave, "godkend": godkend})
        if opgave:
            await CP._save(db, user_id, {"opgave": opgave, "history": []})
            return {"status": "spoergsmaal", "tekst": "Log ind på LG ThinQ på skærmen, og tryk Fortsæt", "live_url": "https://6080-box.e2b.app/vnc.html",
                    "billede": "data:image/jpeg;base64,AAAA", "trin": [{"handling": "goto", "beskrivelse": "åbner connect-pat", "resultat": "ok"}]}
        step = {"handling": "done", "beskrivelse": "", "resultat": "NØGLE: lg-token-123456789", "tanke": "nøglen lg-token-123456789 står på siden"}
        await CP._save(db, user_id, {"opgave": None, "history": [step]})
        return {"status": "faerdig", "tekst": "NØGLE: lg-token-123456789", "trin": [step], "live_url": "https://6080-box.e2b.app/vnc.html"}
    monkeypatch.setattr(CP, "run", fake_run)

    async def scenario():
        async with client() as c:
            lg = next(x for x in (await c.get("/api/network/clouds", headers=owner)).json() if x["id"] == "lg")
            assert lg["auto"] is False and lg["auto_via"] is None                         # hverken Mac eller skycomputer endnu
            r = await c.post("/api/network/clouds/lg/auto", json={}, headers=owner)
            assert r.status_code == 409 and "skycomputeren" in r.json()["detail"]
            assert (await c.put("/api/secrets", json={"name": "e2b_api_key", "value": "e2b_test_0000000000"}, headers=owner)).status_code == 200
            lg = next(x for x in (await c.get("/api/network/clouds", headers=owner)).json() if x["id"] == "lg")
            assert lg["auto"] is True and lg["auto_via"] == "sky"
            mine = next(x for x in (await c.get("/api/network/clouds", headers=a)).json() if x["id"] == "lg")
            assert mine["auto"] is False                                                   # skycomputeren koster penge → kun ejeren
            # 1) Jarvis åbner LG på skycomputeren og beder om login
            r = (await c.post("/api/network/clouds/lg/auto", json={"country": "DK"}, headers=owner)).json()
            assert r["via"] == "sky" and r["status"] == "spoergsmaal" and r["live_url"].startswith("https://")
            assert "connect-pat.lgthinq.com" in seen[0]["opgave"] and "tell" not in seen[0]["opgave"]
            # 2) René har logget ind → Fortsæt → nøglen læses, LG forbindes, nøglen fjernes overalt
            r = (await c.post("/api/network/clouds/auto/next", json={"godkend": None}, headers=owner)).json()
            assert r["setup"]["ok"] is True and "2 apparater" in r["setup"]["message"], r
            assert "lg-token-123456789" not in json.dumps(r)
            names = [x["name"] for x in (await c.get("/api/secrets", headers=owner)).json()]
            assert not any(n.startswith(("devcloud:", "cloudsetup:")) for n in names)       # Jarvis' egne nøgler vises ikke i listen
            st = (await c.get("/api/cloudpc/status", headers=owner)).json()
            assert "lg-token-123456789" not in json.dumps(st)
            assert next(x for x in (await c.get("/api/network/clouds", headers=owner)).json() if x["id"] == "lg")["connected"]
            # opsætningen er afsluttet → et nyt Fortsæt siger det ærligt
            again = (await c.post("/api/network/clouds/auto/next", json={}, headers=owner)).json()
            assert again["status"] == "udloebet"
            assert (await c.post("/api/network/clouds/auto/next", json={}, headers=a)).status_code == 409
            for br in (await c.get("/api/network/bridges", headers=owner)).json():
                await c.delete(f"/api/devices/{br['id']}", headers=owner)
            await c.post("/api/cloudpc/stop", headers=owner)
            await c.delete("/api/secrets/e2b_api_key", headers=owner)
    run(scenario())

