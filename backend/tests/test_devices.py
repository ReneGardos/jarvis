"""3.2: computerstyring – parring, kø, resultat, isolation og agent-værktøj mod en simuleret Mac."""
import asyncio
import os
from datetime import datetime, timedelta, timezone

import pytest

from app.services import devices as dv


# ------------------------------------------------------------------ rene
def test_validate_actions_and_arguments():
    assert dv.validate("open_url", {"url": "https://dr.dk", "x": 1}) == {"url": "https://dr.dk"}
    with pytest.raises(ValueError):
        dv.validate("open_url", {"url": "file:///etc/passwd"})
    with pytest.raises(ValueError):
        dv.validate("rm_rf", {})
    with pytest.raises(ValueError, match="Mangler"):
        dv.validate("say", {"text": "  "})
    assert dv.validate("volume", {"level": "150"}) == {"level": 100}
    with pytest.raises(ValueError):
        dv.validate("media", {"command": "explode"})
    assert dv.ACTIONS["shell"].risk == 4 and dv.ACTIONS["look"].risk == 0


def test_validate_network_devices():
    assert dv.validate("net_scan", {"seconds": "99"}) == {"seconds": 12} and dv.validate("net_scan", {}) == {"seconds": 4}
    assert dv.validate("net_control", {"device": " Stue TV ", "command": "PAUSE", "value": "x"}) == {"device": "Stue TV", "command": "pause"}
    assert dv.validate("net_control", {"device": "tv", "command": "volume", "value": "140"})["value"] == 100
    assert dv.validate("net_control", {"device": "tv", "command": "key", "value": "HOME"})["value"] == "home"
    for bad in ({"device": "tv", "command": "explode"}, {"device": "tv", "command": "volume"}, {"device": "tv", "command": "key", "value": "f13"},
                {"command": "pause"}):
        with pytest.raises(ValueError):
            dv.validate("net_control", bad)
    assert dv.validate("net_play", {"device": "tv", "radio": "P3"}) == {"device": "tv", "radio": "P3"}
    assert dv.validate("net_play", {"device": "tv", "url": "https://x.dk/a.mp4"})["url"] == "https://x.dk/a.mp4"
    for bad in ({"device": "tv"}, {"device": "tv", "url": "file:///etc/passwd"}, {"radio": "P3"}):
        with pytest.raises(ValueError):
            dv.validate("net_play", bad)
    assert dv.ACTIONS["net_scan"].risk == 0 and dv.ACTIONS["net_mirror"].risk == 3
    assert dv.summarize("net_control", {"device": "Stue TV", "command": "volume", "value": 30}).endswith("Stue TV – volume 30")
    assert dv.summarize("net_play", {"device": "Køkken", "radio": "P3"}).endswith("Køkken – P3")


def test_codes_tokens_and_online():
    c = dv.new_pair_code()
    assert len(c) == 8 and not set(c) & set("0O1IL")
    assert dv.normalize_code(" ab-cd 23 ") == "ABCD23"
    t = dv.new_token()
    assert t.startswith("jdv_") and len(dv.sha(t)) == 64
    now = datetime.now(timezone.utc)
    assert dv.is_online(now - timedelta(seconds=30), now) and not dv.is_online(now - timedelta(minutes=5), now)
    assert not dv.is_online(None)
    assert dv.summarize("open_app", {"name": "Spotify"}).endswith("Spotify")
    big = dv.trim_result({"image": "x" * 2_000_000, "text": "ok"})
    assert "image" not in big and big["text"] == "ok"


def test_full_control_actions_and_step_prompt():
    assert dv.validate("computer_task", {"task": "Find åbningstider", "max_steps": "500"})["max_steps"] == 60
    assert dv.validate("scroll", {}) == {"amount": -5}
    for t in ("Betal min regning", "overfør 500 kr til Ole", "Skift min adgangskode"):
        with pytest.raises(ValueError, match="selv"):
            dv.validate("computer_task", {"task": t})
    assert dv.validate("computer_task", {"task": "Vis min betalingsservice-oversigt"})["task"]
    with pytest.raises(ValueError):
        dv.validate("computer_task", {"task": "Åbn siden", "start_url": "http://x.dk"})
    with pytest.raises(ValueError):
        dv.validate("click", {})
    assert dv.ACTIONS["eboks_fetch"].risk == 2
    m = dv.step_messages("Find posten", "Safari", [{"id": 3, "text": "Log på", "x": 10, "y": 20}, {"bad": 1}], ["åbnede e-boks.dk"], 2, 30)
    assert m[0]["role"] == "system" and "MitID" in m[0]["content"]
    assert "[3] Log på (10,20)" in m[1]["content"] and "Skridt 2 af højst 30" in m[1]["content"]


# ------------------------------------------------------------------ HTTP mod Postgres
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Resten kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_jobs_api import fake  # noqa: E402,F401
from test_tenant_api import client, run, users  # noqa: E402,F401


async def _pair(c, headers, name="Renés Mac"):
    code = (await c.post("/api/devices/pair", headers=headers)).json()["code"]
    r = await c.post("/api/device/claim", json={"code": code.lower(), "name": name, "capabilities": ["look", "say", "hax"]})
    assert r.status_code == 200, r.text
    return r.json()


def test_pair_queue_result_and_isolation(users):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            dev = await _pair(c, a)
            tok = {"X-Device-Token": dev["token"]}
            # koden kan kun bruges én gang
            lst = (await c.get("/api/devices", headers=a)).json()
            assert len(lst) == 1 and lst[0]["online"] and lst[0]["capabilities"] == ["look", "say"]
            assert (await c.get("/api/devices", headers=b)).json() == []
            did = dev["device_id"]
            q = (await c.post(f"/api/devices/{did}/actions", json={"action": "say", "args": {"text": "Hej"}, "wait": False},
                              headers=a)).json()
            assert q["status"] == "queued"
            assert (await c.post(f"/api/devices/{did}/actions", json={"action": "say", "args": {"text": "x"}},
                                 headers=b)).status_code == 404
            assert (await c.post(f"/api/devices/{did}/actions", json={"action": "open_url", "args": {"url": "ftp://x"}},
                                 headers=a)).status_code == 400
            got = (await c.get("/api/device/next?wait=0", headers=tok)).json()
            assert [g["action"] for g in got] == ["say"] and got[0]["args"] == {"text": "Hej"}
            assert (await c.get("/api/device/next?wait=0", headers=tok)).json() == []      # ikke dobbelt
            r = await c.post(f"/api/device/actions/{q['id']}/result", json={"ok": True, "result": {"said": True}}, headers=tok)
            assert r.status_code == 200
            assert (await c.post(f"/api/device/actions/{q['id']}/result", json={"ok": True}, headers=tok)).status_code == 409
            done = (await c.get(f"/api/device-actions/{q['id']}", headers=a)).json()
            assert done["status"] == "done" and done["result"] == {"said": True}
            assert (await c.get(f"/api/device-actions/{q['id']}", headers=b)).status_code == 404
            # fjernet computer → nøglen virker ikke mere
            assert (await c.delete(f"/api/devices/{did}", headers=a)).status_code == 200
            assert (await c.get("/api/device/next?wait=0", headers=tok)).status_code == 401
            assert (await c.post("/api/device/claim", json={"code": "ABCDEFGH"})).status_code == 400
            assert (await c.get("/api/device/next?wait=0", headers={"X-Device-Token": "jdv_falsk"})).status_code == 401
    run(scenario())


def test_wait_returns_result_from_device(users):  # noqa: F811
    _, a, _ = users

    async def scenario():
        async with client() as c:
            dev = await _pair(c, a)
            tok = {"X-Device-Token": dev["token"]}

            async def mac():
                for _ in range(20):
                    got = (await c.get("/api/device/next?wait=1", headers=tok)).json()
                    if got:
                        await c.post(f"/api/device/actions/{got[0]['id']}/result",
                                     json={"ok": True, "result": {"app": "Safari"}}, headers=tok)
                        return
            req = c.post(f"/api/devices/{dev['device_id']}/actions", json={"action": "frontmost"}, headers=a)
            res, _ = await asyncio.gather(req, mac())
            j = res.json()
            assert j["status"] == "done" and j["result"]["app"] == "Safari"
    run(scenario())


def test_computer_agent_looks_at_screen_via_device(users, fake):  # noqa: F811
    _, a, _ = users
    replies = iter(['{"tool": "computer_look", "args": {"action": "frontmost"}}', "Du har Excel åbent."])
    fake.work = lambda m: next(replies)

    async def scenario():
        async with client() as c:
            dev = await _pair(c, a)
            tok = {"X-Device-Token": dev["token"]}

            async def mac():
                for _ in range(30):
                    got = (await c.get("/api/device/next?wait=1", headers=tok)).json()
                    if got:
                        assert got[0]["action"] == "frontmost"
                        await c.post(f"/api/device/actions/{got[0]['id']}/result",
                                     json={"ok": True, "result": {"app": "Microsoft Excel"}}, headers=tok)
                        return
            job = c.post("/api/jobs", json={"goal": "Hvad har jeg åbent?", "agent": "computer", "qa": False}, headers=a)
            res, _ = await asyncio.gather(job, mac())
            j = res.json()
            assert j["status"] == "succeeded", j
            step = next(s for s in j["steps"] if s.get("tool") == "computer_look")
            assert step["ok"]
            log = (await c.get(f"/api/devices/{dev['device_id']}/actions", headers=a)).json()
            assert log[0]["requested_by"] == "agent:computer" and log[0]["status"] == "done"
    run(scenario())


def test_agent_typing_requires_approval(users, fake):  # noqa: F811
    _, a, _ = users
    fake.work = lambda m: ('{"tool": "computer_input", "args": {"action": "type_text", "text": "Hej"}}'
                           if not any("afventer" in x["content"] for x in m) else "Venter på godkendelse.")

    async def scenario():
        async with client() as c:
            await _pair(c, a)
            j = (await c.post("/api/jobs", json={"goal": "Skriv hej", "agent": "computer", "qa": False}, headers=a)).json()
            assert j["status"] == "waiting_approval" and j["pending_approvals"], j
    run(scenario())


def test_roest_audio_is_delivered_once_and_not_kept(users):  # noqa: F811
    """Røst: Mac'en sender lyd; appen får den én gang; derefter ligger lyden ikke i databasen."""
    _, a, _ = users
    assert dv.ACTIONS["speak_audio"].risk == 0
    assert dv.validate("speak_audio", {"text": "Hej"}) == {"text": "Hej"}

    async def scenario():
        async with client() as c:
            dev = await _pair(c, a)
            tok = {"X-Device-Token": dev["token"]}
            wav = "data:audio/wav;base64," + "UklGR" * 10

            async def mac():
                for _ in range(20):
                    got = (await c.get("/api/device/next?wait=1", headers=tok)).json()
                    if got:
                        assert got[0]["action"] == "speak_audio"
                        await c.post(f"/api/device/actions/{got[0]['id']}/result",
                                     json={"ok": True, "result": {"audio": wav, "rate": 24000}}, headers=tok)
                        return
            req = c.post(f"/api/devices/{dev['device_id']}/actions", json={"action": "speak_audio", "args": {"text": "Hej René"}}, headers=a)
            res, _ = await asyncio.gather(req, mac())
            j = res.json()
            assert j["status"] == "done" and j["result"]["audio"] == wav
            again = (await c.get(f"/api/device-actions/{j['id']}", headers=a)).json()
            assert "audio" not in again["result"] and again["result"]["audio_sent"] is True
    run(scenario())


def test_autopilot_step_and_tell(users, monkeypatch):  # noqa: F811
    _, a, _ = users
    seen = {}

    def fake_make_llm(db, forced, agent=""):
        async def llm(messages, tier, json_mode):
            seen["msgs"], seen["json"] = messages, json_mode
            return '{"do":"click","id":3}'
        return (llm,)
    import app.services.assistant as assistant
    monkeypatch.setattr(assistant, "make_llm", fake_make_llm)

    async def scenario():
        async with client() as c:
            dev = await _pair(c, a)
            tok = {"X-Device-Token": dev["token"]}
            body = {"goal": "Hent posten i e-Boks", "app": "Safari", "elements": [{"id": 3, "text": "Log på", "x": 5, "y": 9}],
                    "history": [], "step": 1}
            r = await c.post("/api/device/step", json=body, headers=tok)
            assert r.status_code == 200 and r.json()["text"] == '{"do":"click","id":3}'
            assert seen["json"] is True and "[3] Log på" in seen["msgs"][1]["content"]
            assert (await c.post("/api/device/step", json=body)).status_code == 401
            t = await c.post("/api/device/tell", json={"text": "Godkend i MitID-appen"}, headers=tok)
            assert t.status_code == 200 and t.json()["ok"] in (True, False)
            assert (await c.post("/api/device/tell", json={"text": "x"})).status_code == 401
    run(scenario())
