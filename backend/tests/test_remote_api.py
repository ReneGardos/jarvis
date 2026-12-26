"""Universel styring mod den rigtige app og Postgres: isolation, styring, HTTPS-vejen, pause/stop, rettigheder og nødstop."""
from datetime import datetime, timedelta, timezone

from app.db.models import Device, DeviceAction, Job, RemoteSession, RemoteViewer
from app.db.session import SessionLocal
from app.db.tenant import system_session
from app.services import devices as dv
from app.services import remote as R
from sqlalchemy import select, update
from app.db.models import User
from test_tenant_api import client, run, users  # noqa: F401

JPG = b"\xff\xd8\xff-billede"


async def setup(caps=("look", "remote_start", "shell", "computer_task")):
    tok = dv.new_token()
    async with system_session(SessionLocal) as s:
        uid = await s.scalar(select(User.id).where(User.email == "a@jarvis.test"))
        d = Device(user_id=uid, name="Stue-pc", platform="linux", status="active", token_hash=dv.sha(tok), version="1.7.0", capabilities=list(caps), last_seen_at=datetime.now(timezone.utc))
        s.add(d)
        await s.commit()
        return uid, d.id, {"X-Device-Token": tok}


def test_session_over_https(users):  # noqa: F811
    _, A, B = users

    async def go():
        uid, did, D = await setup()
        me, ip = {"client": "telefon1", "name": "iPhone"}, {"client": "ipad1", "name": "iPad"}
        async with client() as c:
            assert (await c.post(f"/api/devices/{did}/remote", json=me, headers=B)).status_code == 404
            r = await c.post(f"/api/devices/{did}/remote", json=me, headers=A)
            assert r.status_code == 200, r.text
            sid = r.json()["id"]
            assert (await c.post(f"/api/devices/{did}/remote", json=ip, headers=A)).json()["id"] == sid        # samme session på alle enheder
            jobs = (await c.get("/api/device/next?wait=0", headers=D)).json()
            assert jobs[0]["action"] == "remote_start" and jobs[0]["args"]["session"] == sid
            body = R.pack({"n": 1, "w": 4, "h": 2}, JPG)
            assert (await c.post(f"/api/remote/device/{sid}", content=body, headers={"X-Device-Token": "jdv_forkert"})).status_code == 401
            assert (await c.post(f"/api/remote/device/{sid}", content=b"skrald", headers=D)).status_code == 400
            assert (await c.post(f"/api/remote/device/{sid}", content=body, headers=D)).json()["state"] == "open"
            f = await c.get(f"/api/remote/{sid}/frame?client=telefon1&name=iPhone", headers=A)
            meta, jpg = R.unpack(f.content)
            assert jpg == JPG and meta["mine"] is True and meta["state"] == "open" and f.headers["x-frame"]
            for path in (f"/api/remote/{sid}", f"/api/remote/{sid}/frame?client=ondond"):
                assert (await c.get(path, headers=B)).status_code == 404
            ev = [{"k": "click", "x": 0.5, "y": 0.5}]
            assert (await c.post(f"/api/remote/{sid}/input", json={**ip, "events": ev}, headers=A)).status_code == 409   # iPad styrer ikke
            assert (await c.post(f"/api/remote/{sid}/input", json={**me, "events": ev}, headers=A)).status_code == 200
            empty = R.pack({"n": 0})
            assert (await c.post(f"/api/remote/device/{sid}", content=empty, headers=D)).json()["in"][0]["k"] == "click"
            assert (await c.post(f"/api/remote/{sid}/take", json=ip, headers=A)).json()["controller"] == "ipad1"
            n = f.headers["x-frame"]                                                      # uændret skærm: kun den nye tilstand
            m, j = R.unpack((await c.get(f"/api/remote/{sid}/frame?client=telefon1&after={n}&seen=open|1|iPhone", headers=A)).content)
            assert j == b"" and m["mine"] is False and m["who"] == "iPad"
            await c.post(f"/api/remote/{sid}/state/pause", headers=A)
            await c.post(f"/api/remote/{sid}/input", json={**ip, "events": ev}, headers=A)
            r = (await c.post(f"/api/remote/device/{sid}", content=empty, headers=D)).json()
            assert r["state"] == "paused" and r["in"] == []
            assert (await c.get("/api/control/overview", headers=B)).json()["devices"] == []
            o = (await c.get("/api/control/overview", headers=A)).json()
            assert o["sessions"][0]["id"] == sid and {v["name"] for v in o["sessions"][0]["viewers"]} == {"iPhone", "iPad"} and o["devices"][0]["live"]
            # ingen kigger → lukkes
            async with system_session(SessionLocal) as s:
                old = datetime.now(timezone.utc) - timedelta(minutes=5)
                await s.execute(update(RemoteSession).values(created_at=old))
                await s.execute(update(RemoteViewer).values(seen_at=old))
                await s.commit()
            assert (await c.get("/api/control/overview", headers=A)).json()["sessions"] == []
            assert (await c.post(f"/api/remote/device/{sid}", content=empty, headers=D)).json()["state"] == "closed"
            assert (await c.get(f"/api/remote/{sid}/frame?client=telefon1", headers=A)).status_code == 410
    run(go())


def test_tasks_permissions_and_emergency_stop(users):  # noqa: F811
    _, A, B = users

    async def go():
        uid, did, D = await setup()
        async with client() as c:
            async def start():
                r = await c.post(f"/api/devices/{did}/actions", json={"action": "computer_task", "args": {"task": "find vejret"}, "wait": False}, headers=A)
                assert r.status_code == 200, r.text
                await c.get("/api/device/next?wait=0", headers=D)
                return r.json()["id"]
            aid = await start()
            P = f"/api/device/actions/{aid}/progress"
            assert (await c.post(P, json={"line": "åbnede dmi.dk"}, headers=D)).json() == {"control": ""}
            assert (await c.post(f"/api/device-actions/{aid}/pause", headers=B)).status_code == 404
            assert (await c.post(f"/api/device-actions/{aid}/pause", headers=A)).json()["control"] == "pause"
            assert (await c.post(P, json={}, headers=D)).json() == {"control": "pause"}
            await c.post(f"/api/device-actions/{aid}/resume", headers=A)
            assert (await c.post(P, json={}, headers=D)).json() == {"control": ""}
            t = (await c.get("/api/control/overview", headers=A)).json()["tasks"][0]
            assert t["progress"][0]["text"] == "åbnede dmi.dk" and t["status"] == "running"
            assert (await c.post(f"/api/device-actions/{aid}/stop", headers=A)).json()["status"] == "cancelled"
            assert (await c.post(P, json={}, headers=D)).status_code == 409
            # rettigheder
            r = await c.patch(f"/api/devices/{did}", json={"name": "Kontor", "perm": {"terminal": False, "ukendt": True}}, headers=A)
            assert r.json()["name"] == "Kontor" and r.json()["perm"]["terminal"] is False and "ukendt" not in r.json()["perm"]
            r = await c.post(f"/api/devices/{did}/actions", json={"action": "shell", "args": {"command": "ls"}}, headers=A)
            assert r.status_code == 409 and "Terminal" in r.json()["detail"]
            await c.patch(f"/api/devices/{did}", json={"perm": {"see": False}}, headers=A)
            assert (await c.post(f"/api/devices/{did}/remote", json={"client": "abcd", "name": "x"}, headers=A)).status_code == 409
            await c.patch(f"/api/devices/{did}", json={"perm": {"see": True}}, headers=A)
            # nødstop: opgave, session og agent-job stopper, og intet nyt kan sendes, før det ophæves
            aid = await start()
            sid = (await c.post(f"/api/devices/{did}/remote", json={"client": "abcd", "name": "x"}, headers=A)).json()["id"]
            async with system_session(SessionLocal) as s:
                j = Job(user_id=uid, goal="test", agent="research", status="queued")
                s.add(j)
                await s.commit()
                jid = j.id
            r = await c.post("/api/control/stop", headers=A)
            assert r.status_code == 200 and r.json()["sessions"] == 1 and r.json()["jobs"] == 1, r.text
            async with system_session(SessionLocal) as s:
                assert (await s.get(DeviceAction, aid)).status == "cancelled" and (await s.get(RemoteSession, sid)).status == "closed" and (await s.get(Job, jid)).status == "cancelled"
            assert (await c.post(f"/api/devices/{did}/actions", json={"action": "look", "args": {}}, headers=A)).status_code == 409
            assert (await c.get("/api/control/overview", headers=A)).json()["stopped_at"]
            assert (await c.get("/api/control/overview", headers=B)).json()["stopped_at"] == ""
            await c.post("/api/control/release", headers=A)
            assert (await c.post(f"/api/devices/{did}/actions", json={"action": "look", "args": {}, "wait": False}, headers=A)).status_code == 200
    run(go())


def test_failed_start_is_explained_in_the_app(users):  # noqa: F811
    _, A, _B = users

    async def go():
        _, did, D = await setup()
        me = {"client": "telefon1", "name": "iPhone"}
        async with client() as c:
            for ok, res, err in ((False, {}, "Mac'en mangler din tilladelse"), (True, {"note": "Du kan se, men ikke styre"}, "")):
                sid = (await c.post(f"/api/devices/{did}/remote", json=me, headers=A)).json()["id"]
                act = (await c.get("/api/device/next?wait=0", headers=D)).json()[-1]
                assert act["args"]["session"] == sid
                r = await c.post(f"/api/device/actions/{act['id']}/result", json={"ok": ok, "result": res, "error": err}, headers=D)
                assert r.status_code == 200, r.text
                s = (await c.get(f"/api/remote/{sid}", headers=A)).json()
                assert (s["status"], s["reason"]) == (("open", res["note"]) if ok else ("closed", err)), s
    run(go())
