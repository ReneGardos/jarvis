"""Universal Device Manager: register, niveauer, godkendelser, idempotens, isolation og broen – mod en simuleret bro."""
import asyncio
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.services import network as nw


# ------------------------------------------------------------------ rene
def F(sid, **k):
    base = {"stable_id": sid, "name": k.pop("name", sid), "ip": k.pop("ip", "192.168.1.10"), "kind": k.pop("kind", "tv"),
            "can": k.pop("can", ["play", "pause", "volume", "status"]), "protocols": ["dlna"], "confidence": 0.8}
    return nw.clean_found({**base, **k})


def test_clean_found_rejects_bad_and_foreign_input():
    assert F("udn:abc")["category"] == "tv" and F("udn:abc")["ip"] == "192.168.1.10"
    assert nw.clean_found({"stable_id": "udn:x", "ip": "8.8.8.8"}) is None                       # ikke hjemmenettet
    assert nw.clean_found({"stable_id": "evil", "ip": "192.168.1.2"}) is None                    # ukendt id-form
    assert nw.clean_found({"stable_id": "udn:x"}) is None                                        # ingen adresse
    assert nw.clean_found({"stable_id": "ha:light.stue", "kind": "light"})["ip"] == ""           # HA-entitet uden IP er ok
    assert nw.clean_found("ikke et objekt") is None
    f = nw.clean_found({"stable_id": "udn:x", "ip": "192.168.1.2", "kind": "rumskib", "mac": "ikke-mac", "name": "x" * 500,
                        "confidence": 7, "can": ["play", 5, "x" * 99]})
    assert f["category"] == "other" and f["mac"] == "" and len(f["discovered_name"]) == 80 and f["confidence"] == 1.0
    assert f["capabilities"] == ["play", "x" * 40]


def test_reconcile_dedupes_by_stable_id_mac_and_marks_offline():
    existing = [{"id": 1, "stable_id": "udn:tv", "mac": "", "ip": "192.168.1.10", "online": True},
                {"id": 2, "stable_id": "ip:192.168.1.20", "mac": "a8:00:00:00:00:02", "ip": "192.168.1.20", "online": True},
                {"id": 3, "stable_id": "udn:radio", "mac": "", "ip": "192.168.1.30", "online": False},
                {"id": 4, "stable_id": "udn:printer", "mac": "", "ip": "192.168.1.40", "online": True}]
    found = [F("udn:tv", ip="192.168.1.11"),                              # ny IP → samme enhed
             F("mac:a8:00:00:00:00:02", ip="192.168.1.21", mac="a8:00:00:00:00:02"),   # bedre id → samme enhed (MAC)
             F("udn:radio", ip="192.168.1.30"),                           # tilbage online
             F("udn:ny", ip="192.168.1.50"), F("udn:ny", ip="192.168.1.50")]   # dublet i samme søgning
    plan = nw.reconcile(existing, found)
    assert [i for i, _ in plan["update"]] == [1, 2, 3]
    assert [f["stable_id"] for f in plan["create"]] == ["udn:ny"] and plan["offline"] == [4]
    types = [e["type"] for e in plan["events"]]
    assert types.count("ip_changed") == 2 and "online" in types and "new" in types and "offline" in types
    # en delvis/fejlet søgning markerer ikke noget offline
    assert nw.reconcile(existing, found, full=False)["offline"] == []
    # tilfældige (telefon-)MAC-adresser bruges aldrig til at slå to enheder sammen
    rnd = [{"id": 9, "stable_id": "host:a", "mac": "da:00:00:00:00:01", "ip": "192.168.1.9", "online": True}]
    assert nw.reconcile(rnd, [F("host:b", mac="da:00:00:00:00:01", ip="192.168.1.9")])["create"]


def test_levels_permissions_and_capabilities():
    assert nw.level_for("tv", "scan") == 1 and nw.level_for("tv", "status") == 2 and nw.level_for("tv", "off") == 3
    assert nw.level_for("camera", "snapshot") == 4 and nw.level_for("tv", "mirror") == 4 and nw.level_for("cover", "open") == 4
    assert nw.level_for("computer", "on") == 3 and nw.level_for("computer", "off") == 4
    for cmd in ("open", "off", "on", "set"):
        assert nw.level_for("lock", cmd) == 5 and nw.level_for("alarm", cmd) == 5
    assert nw.level_for("lock", "status") == 2
    assert nw.default_permission("camera") == 2 and nw.default_permission("speaker") == 3
    assert nw.allowed(["volume_step"], "volume_up") and nw.allowed(["mute"], "unmute") and not nw.allowed(["play"], "off")
    tv = {"name": "Stue-TV", "stable_id": "udn:tv", "capabilities": ["play", "volume", "play_url", "mirror", "status"]}
    assert nw.command_for(tv, "volume", 140) == ("net_control", {"device": "udn:tv", "command": "volume", "value": 100})
    assert nw.command_for(tv, "play_url", radio="P3") == ("net_play", {"device": "udn:tv", "radio": "P3"})
    assert nw.command_for(tv, "mirror")[0] == "net_mirror"
    with pytest.raises(ValueError, match="kan ikke “Sluk”"):
        nw.command_for(tv, "off")
    with pytest.raises(ValueError, match="Ukendt kommando"):
        nw.command_for(tv, "selvdestruktion")
    with pytest.raises(ValueError):
        nw.command_for(tv, "play_url", url="file:///etc/passwd")
    acts = {a["command"]: a for a in nw.actions_for({**tv, "category": "tv", "permission_level": 3})}
    assert acts["mirror"]["needs_approval"] and not acts["mirror"]["permitted"] and acts["play"]["permitted"]
    lock = nw.actions_for({"capabilities": ["status"], "category": "lock", "permission_level": 4})
    assert [a["command"] for a in lock] == ["status"]


def test_display_name_prefers_your_own_name():
    o = SimpleNamespace(name="", discovered_name="LG OLED", ip="192.168.1.2")
    assert nw.display_name(o) == "LG OLED" and nw.display_name({"name": "Stue-TV", "discovered_name": "LG"}) == "Stue-TV"


# ------------------------------------------------------------------ HTTP mod Postgres
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Resten kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_jobs_api import fake  # noqa: E402,F401
from test_tenant_api import client, run, users  # noqa: E402,F401

CAPS = ["net_scan", "net_control", "net_play", "net_mirror", "ha_states", "ha_service"]
TV = {"stable_id": "udn:tv-1", "name": "LG OLED", "ip": "192.168.1.30", "kind": "tv", "brand": "LG", "model": "OLED55",
      "protocols": ["dlna", "lg"], "can": ["play", "pause", "volume", "mute", "off", "status", "play_url", "mirror"], "confidence": 0.9}
CAM = {"stable_id": "ha:camera.indkoersel", "name": "Indkørsel", "kind": "camera", "protocols": ["homeassistant"],
       "can": ["snapshot", "status"], "confidence": 0.95}
LOCK = {"stable_id": "ha:lock.hoveddoer", "name": "Hoveddør", "kind": "lock", "protocols": ["homeassistant"], "can": ["status"]}


async def _bridge(c, headers, name="Hjemme"):
    code = (await c.post("/api/devices/pair", headers=headers)).json()["code"]
    r = await c.post("/api/device/claim", json={"code": code, "name": name, "platform": "linux", "capabilities": CAPS, "version": "1.4.0"})
    assert r.status_code == 200, r.text
    return r.json()


async def _sync(c, tok, devices, full=True):
    r = await c.post("/api/device/network/sync", json={"devices": devices, "full": full, "network": {"ip": "192.168.1.9",
                                                                                                    "cidr": "192.168.1.0/24"},
                                                       "drivers": [{"name": "dlna", "protocols": ["dlna"], "actions": ["play"]}]},
                     headers=tok)
    assert r.status_code == 200, r.text
    return r.json()


def test_bridge_sync_registry_and_isolation(users):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            br = await _bridge(c, a)
            tok = {"X-Device-Token": br["token"]}
            s = await _sync(c, tok, [TV, CAM, {"stable_id": "udn:x", "ip": "8.8.8.8"}])
            assert s["new"] == 2 and s["scan_minutes"] == 15
            devs = (await c.get("/api/network/devices", headers=a)).json()
            assert sorted(d["name"] for d in devs) == ["Indkørsel", "LG OLED"]
            assert (await c.get("/api/network/devices", headers=b)).json() == []           # en anden bruger ser intet
            tv = next(d for d in devs if d["stable_id"] == "udn:tv-1")
            assert tv["permission_level"] == 3 and tv["bridge"] == "Hjemme" and tv["controllable"]
            cam = next(d for d in devs if d["category"] == "camera")
            assert cam["permission_level"] == 2                                              # følsomme enheder starter lavt
            assert (await c.get(f"/api/network/devices/{tv['id']}", headers=b)).status_code == 404
            assert (await c.patch(f"/api/network/devices/{tv['id']}", json={"name": "Stue-TV"}, headers=b)).status_code == 404
            # samme TV med ny IP → ingen dublet; kameraet mangler → offline
            s2 = await _sync(c, tok, [{**TV, "ip": "192.168.1.31"}])
            assert s2["new"] == 0 and s2["offline"] == 1 and any(e["type"] == "ip_changed" for e in s2["events"])
            devs = (await c.get("/api/network/devices", headers=a)).json()
            assert len(devs) == 2 and {d["online"] for d in devs} == {True, False}
            ov = (await c.get("/api/network/overview", headers=a)).json()
            assert ov["bridges"] == 1 and ov["devices"] == 2 and ov["offline"] == 1 and ov["health"] == "ok"
            det = (await c.get(f"/api/network/devices/{tv['id']}", headers=a)).json()
            assert det["drivers"][0]["name"] == "dlna" and {x["command"] for x in det["actions"]} >= {"play", "mirror"}
            # broindstillinger går tilbage til broen ved næste sync (fjernkonfiguration)
            r = await c.patch(f"/api/network/bridges/{br['device_id']}", json={"name": "Kontor", "scan_minutes": 60}, headers=a)
            assert r.json()["name"] == "Kontor" and (await _sync(c, tok, [TV]))["scan_minutes"] == 60
            assert (await c.patch(f"/api/network/bridges/{br['device_id']}", json={"scan_minutes": 5}, headers=b)).status_code == 404
            # flere broer på samme konto (hjem + kontor)
            br2 = await _bridge(c, a, "Sommerhus")
            await _sync(c, {"X-Device-Token": br2["token"]}, [{**TV, "stable_id": "udn:tv-2", "name": "Sommerhus-TV"}])
            assert len((await c.get("/api/network/bridges", headers=a)).json()) == 2
            assert len((await c.get(f"/api/network/devices?bridge_id={br2['device_id']}", headers=a)).json()) == 1
            assert [d["name"] for d in (await c.get("/api/network/devices?q=sommer", headers=a)).json()] == ["Sommerhus-TV"]
            # glem en enhed
            assert (await c.delete(f"/api/network/devices/{tv['id']}", headers=a)).status_code == 200
            assert (await c.get(f"/api/network/devices/{tv['id']}", headers=a)).status_code == 404
            assert (await c.post("/api/device/network/sync", json={"devices": []}, headers={"X-Device-Token": "jdv_falsk"})).status_code == 401
    run(scenario())


def test_commands_levels_approvals_idempotency_and_revoke(users):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            br = await _bridge(c, a)
            tok = {"X-Device-Token": br["token"]}
            await _sync(c, tok, [TV, CAM, LOCK])
            devs = {d["stable_id"]: d for d in (await c.get("/api/network/devices", headers=a)).json()}
            tv, cam, lock = devs["udn:tv-1"], devs["ha:camera.indkoersel"], devs["ha:lock.hoveddoer"]
            # niveau 3: lægges i kø til broen
            r = (await c.post(f"/api/network/devices/{tv['id']}/actions", json={"command": "volume", "value": 20, "wait": False,
                                                                                 "idempotency_key": "k-1"}, headers=a)).json()
            assert r["request_status"] == "queued" and r["level"] == 3 and r["action"] == "net_control"
            again = (await c.post(f"/api/network/devices/{tv['id']}/actions", json={"command": "volume", "value": 20, "wait": False,
                                                                                     "idempotency_key": "k-1"}, headers=a)).json()
            assert again["id"] == r["id"] and again["request_status"] == "duplicate"                  # ingen dobbelt kommando
            got = (await c.get("/api/device/next?wait=0", headers=tok)).json()
            assert [g["args"] for g in got] == [{"device": "udn:tv-1", "command": "volume", "value": 20}]
            await c.post(f"/api/device/actions/{got[0]['id']}/result", json={"ok": True, "result": {"volume": 20}}, headers=tok)
            res = (await c.get(f"/api/network/commands/{r['id']}", headers=a)).json()
            assert res["status"] == "done" and res["device_name"] == "LG OLED"
            assert (await c.get(f"/api/network/commands/{r['id']}", headers=b)).status_code == 404
            # det enheden ikke kan → 400; ukendt → 400
            assert (await c.post(f"/api/network/devices/{tv['id']}/actions", json={"command": "open"}, headers=a)).status_code == 400
            # niveau 4 over enhedens loft (kamera starter på 2) → 403
            assert (await c.post(f"/api/network/devices/{cam['id']}/actions", json={"command": "snapshot"}, headers=a)).status_code == 403
            await c.patch(f"/api/network/devices/{cam['id']}", json={"permission_level": 4}, headers=a)
            p = (await c.post(f"/api/network/devices/{cam['id']}/actions", json={"command": "snapshot"}, headers=a)).json()
            assert p["request_status"] == "awaiting_approval" and p["approval"] == "pending" and p["level"] == 4
            assert (await c.get("/api/device/next?wait=0", headers=tok)).json() == []          # broen får den IKKE før godkendelse
            appr = (await c.get("/api/network/approvals", headers=a)).json()
            assert appr[0]["id"] == p["id"] and appr[0]["device_name"] == "Indkørsel"
            assert (await c.get("/api/network/approvals", headers=b)).json() == []
            assert (await c.post(f"/api/network/commands/{p['id']}/approve", headers=b)).status_code == 404
            ok = (await c.post(f"/api/network/commands/{p['id']}/approve", headers=a)).json()
            assert ok["status"] == "queued" and ok["approval"] == "approved"
            got = (await c.get("/api/device/next?wait=0", headers=tok)).json()
            assert got[0]["action"] == "net_control" and got[0]["args"]["command"] == "snapshot"
            assert (await c.post(f"/api/network/commands/{p['id']}/approve", headers=a)).status_code == 400   # kun én gang
            # afvis
            p2 = (await c.post(f"/api/network/devices/{cam['id']}/actions", json={"command": "snapshot"}, headers=a)).json()
            assert (await c.post(f"/api/network/commands/{p2['id']}/reject", headers=a)).json()["status"] == "cancelled"
            # niveau 5: låsen kan aldrig låses op – heller ikke med højeste tilladelse
            await c.patch(f"/api/network/devices/{lock['id']}", json={"permission_level": 4}, headers=a)
            r5 = await c.post(f"/api/network/devices/{lock['id']}/actions", json={"command": "open"}, headers=a)
            assert r5.status_code in (400, 403)
            assert (await c.patch(f"/api/network/devices/{lock['id']}", json={"permission_level": 5}, headers=a)).status_code == 422
            # udløbet godkendelse
            p3 = (await c.post(f"/api/network/devices/{cam['id']}/actions", json={"command": "snapshot"}, headers=a)).json()
            from sqlalchemy import update

            from app.db.models import DeviceAction
            from app.db.session import SessionLocal
            from app.db.tenant import system_session
            async with system_session(SessionLocal) as s:
                await s.execute(update(DeviceAction).where(DeviceAction.id == p3["id"])
                                .values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
                await s.commit()
            assert (await c.post(f"/api/network/commands/{p3['id']}/approve", headers=a)).status_code == 400
            # afventende kommandoer annulleres, når broen fjernes
            p4 = (await c.post(f"/api/network/devices/{cam['id']}/actions", json={"command": "snapshot"}, headers=a)).json()
            assert (await c.delete(f"/api/devices/{br['device_id']}", headers=a)).status_code == 200
            assert (await c.get(f"/api/network/commands/{p4['id']}", headers=a)).json()["status"] == "cancelled"
            assert (await c.get("/api/network/devices", headers=a)).json() == []
            assert (await c.post("/api/device/network/sync", json={"devices": []}, headers=tok)).status_code == 401
    run(scenario())


def test_offline_bridge_and_scan_flow(users):  # noqa: F811
    _, a, _ = users

    async def scenario():
        async with client() as c:
            br = await _bridge(c, a)
            tok = {"X-Device-Token": br["token"]}

            async def bridge():
                for _ in range(30):
                    got = (await c.get("/api/device/next?wait=1", headers=tok)).json()
                    if got:
                        assert got[0]["action"] == "net_scan"
                        await c.post(f"/api/device/actions/{got[0]['id']}/result", json={"ok": True, "result": {
                            "devices": [TV], "count": 1, "network": {"ip": "192.168.1.9", "cidr": "192.168.1.0/24"}}}, headers=tok)
                        return
            res, _ = await asyncio.gather(c.post("/api/network/scan", json={}, headers=a), bridge())
            assert res.json()["scans"][0]["status"] == "done"
            assert [d["name"] for d in (await c.get("/api/network/devices", headers=a)).json()] == ["LG OLED"]
            br_ = (await c.get("/api/network/bridges", headers=a)).json()[0]
            assert br_["network"]["cidr"] == "192.168.1.0/24" and br_["last_scan_at"] and br_["devices"] == 1
            # broen går offline → kommandoer afvises ærligt
            from sqlalchemy import update

            from app.db.models import Device
            from app.db.session import SessionLocal
            from app.db.tenant import system_session
            async with system_session(SessionLocal) as s:
                await s.execute(update(Device).where(Device.id == br["device_id"])
                                .values(last_seen_at=datetime.now(timezone.utc) - timedelta(hours=1)))
                await s.commit()
            tv = (await c.get("/api/network/devices", headers=a)).json()[0]
            r = await c.post(f"/api/network/devices/{tv['id']}/actions", json={"command": "pause"}, headers=a)
            assert r.status_code == 409 and "offline" in r.json()["detail"]
            assert (await c.post("/api/network/scan", json={}, headers=a)).json()["scans"][0]["status"] == "offline"
            assert (await c.get("/api/network/overview", headers=a)).json()["health"] == "offline"
    run(scenario())


def test_agent_controls_within_permission_and_never_self_approves(users, fake):  # noqa: F811
    _, a, _ = users
    replies = iter(['{"tool": "network_devices", "args": {"filter": "styrbare"}}',
                    '{"tool": "network_control", "args": {"enhed": "Indkørsel", "kommando": "snapshot"}}',
                    '{"tool": "network_control", "args": {"enhed": "LG OLED", "kommando": "pause"}}',
                    "Pause er sat på LG OLED. Kamerabilledet venter på din godkendelse."])
    fake.work = lambda m: next(replies)

    async def scenario():
        async with client() as c:
            br = await _bridge(c, a)
            tok = {"X-Device-Token": br["token"]}
            await _sync(c, tok, [TV, CAM])
            cam = next(d for d in (await c.get("/api/network/devices", headers=a)).json() if d["category"] == "camera")
            await c.patch(f"/api/network/devices/{cam['id']}", json={"permission_level": 4}, headers=a)

            async def bridge():
                for _ in range(40):
                    got = (await c.get("/api/device/next?wait=1", headers=tok)).json()
                    for g in got:
                        assert g["args"]["command"] == "pause"         # kameraet må aldrig nå broen uden godkendelse
                        await c.post(f"/api/device/actions/{g['id']}/result", json={"ok": True, "result": {"done": "pause"}},
                                     headers=tok)
                        return
            job = c.post("/api/jobs", json={"goal": "Sæt TV'et på pause og vis kameraet", "agent": "computer", "qa": False}, headers=a)
            res, _ = await asyncio.gather(job, bridge())
            j = res.json()
            steps = [s for s in j["steps"] if s.get("tool") == "network_control"]
            assert len(steps) == 2, j
            appr = (await c.get("/api/network/approvals", headers=a)).json()
            assert appr and appr[0]["approval"] == "pending" and appr[0]["requested_by"].startswith("agent:")
    run(scenario())
