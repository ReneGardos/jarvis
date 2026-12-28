"""Fjernsyn som skærm mod den rigtige app og Postgres: parring med kode, fjernsynets eget login, postkasse, isolation og afbrydelse."""
import asyncio
import time
from datetime import timedelta

from sqlalchemy import select, update

from app.db.models import Device, DeviceAction, TvLink, User
from app.db.session import SessionLocal
from app.db.tenant import system_session
from app.services import devices as dv
from app.services import tv as T
from test_tenant_api import client, run, users  # noqa: F401


def test_pairing_login_mailbox_and_unlink(users):  # noqa: F811
    _, A, B = users

    async def go():
        async with client() as c:
            r = await c.post("/api/tv/start", json={"name": "Stuen"})
            assert r.status_code == 200, r.text
            t = r.json()
            lid = t["id"]
            wait = lambda: c.post(f"/api/tv/{lid}/wait", json={"secret": t["secret"]})  # noqa: E731
            assert (await c.post(f"/api/tv/{lid}/wait", json={"secret": "jtv_forkert-forkert"})).status_code == 404
            assert (await wait()).json()["status"] == "pending"
            # kun en indlogget bruger med den rigtige kode kan sige ja
            assert (await c.post("/api/tv/claim", json={"code": t["code"]})).status_code == 401
            assert (await c.post("/api/tv/claim", json={"code": "ZZZZZZ"}, headers=A)).status_code == 400
            assert (await c.post("/api/tv/look", json={"code": t["code"].lower()}, headers=A)).json()["name"] == "Stuen"
            r = await c.post("/api/tv/claim", json={"code": t["code"], "phone": "iPhone"}, headers=A)
            assert r.status_code == 200 and r.json()["name"] == "Stuen" and r.json()["phone"] == "iPhone", r.text
            assert (await c.post("/api/tv/claim", json={"code": t["code"]}, headers=B)).status_code == 400          # koden virker kun én gang
            # fjernsynet får sit eget login – én gang
            w = (await wait()).json()
            assert w["status"] == "linked" and w["user"]["email"] == "a@jarvis.test" and w["link"] == lid
            TV = {"Authorization": "Bearer " + w["access_token"]}
            assert (await c.get("/api/auth/me", headers=TV)).json()["email"] == "a@jarvis.test"
            assert (await wait()).status_code == 404                                                           # hemmeligheden er brugt
            # postkassen: kun kendte beskeder, kun samme konto
            r = await c.post(f"/api/tv/{lid}/send", json={"to": "tv", "msgs": [{"k": "move", "dx": 4, "dy": 1}, {"k": "exec"}, {"k": "tap"}]}, headers=A)
            assert r.json()["n"] == 2, r.text
            assert (await c.post(f"/api/tv/{lid}/send", json={"to": "tv", "msgs": []}, headers=B)).status_code == 404
            assert (await c.post(f"/api/tv/{lid}/send", json={"to": "alle", "msgs": []}, headers=A)).status_code == 422
            assert (await c.get(f"/api/tv/{lid}/recv?as=tv&wait=0", headers=B)).status_code == 404
            got = (await c.get(f"/api/tv/{lid}/recv?as=tv&wait=0", headers=TV)).json()
            assert [m["k"] for m in got["msgs"]] == ["move", "tap"] and got["msgs"][0]["dx"] == 4
            assert (await c.get(f"/api/tv/{lid}/recv?as=ctl&wait=0", headers=A)).json() == {"msgs": [], "last": 0, "online": True}
            again = (await c.get(f"/api/tv/{lid}/recv?as=tv&wait=0&after={got['last']}", headers=TV)).json()
            assert again["msgs"] == [] and again["last"] == got["last"]
            await c.post(f"/api/tv/{lid}/send", json={"to": "ctl", "msgs": [{"k": "state", "page": "chat"}]}, headers=TV)
            assert (await c.get(f"/api/tv/{lid}/recv?as=ctl&wait=0", headers=A)).json()["msgs"][0]["page"] == "chat"
            # den, der venter, bliver vækket med det samme
            t0 = time.monotonic()
            task = asyncio.create_task(c.get(f"/api/tv/{lid}/recv?as=tv&wait=8&after={got['last']}", headers=TV))
            await asyncio.sleep(0.4)
            await c.post(f"/api/tv/{lid}/send", json={"to": "tv", "msgs": [{"k": "key", "v": "Enter"}]}, headers=A)
            r = await task
            assert r.json()["msgs"][0]["v"] == "Enter" and time.monotonic() - t0 < 5
            assert [x["id"] for x in (await c.get("/api/tv", headers=A)).json()] == [lid] and (await c.get("/api/tv", headers=B)).json() == []
            # afbryd: fjernsynet er logget af med det samme
            assert (await c.delete(f"/api/tv/{lid}", headers=B)).status_code == 404
            assert (await c.delete(f"/api/tv/{lid}", headers=A)).status_code == 200
            assert (await c.get("/api/auth/me", headers=TV)).status_code == 401
            assert (await c.get(f"/api/tv/{lid}/recv?as=ctl&wait=0", headers=A)).status_code == 410
            assert (await c.get("/api/tv", headers=A)).json() == []
    run(go())


def test_expired_code_and_own_logout(users):  # noqa: F811
    _, A, _B = users

    async def go():
        async with client() as c:
            t = (await c.post("/api/tv/start", json={})).json()
            async with SessionLocal() as s:
                await s.execute(update(TvLink).where(TvLink.id == t["id"]).values(expires_at=T.now() - timedelta(minutes=1)))
                await s.commit()
            assert (await c.post("/api/tv/claim", json={"code": t["code"]}, headers=A)).status_code == 400
            assert (await c.post(f"/api/tv/{t['id']}/wait", json={"secret": t["secret"]})).status_code == 410
            # fjernsynet kan selv logge af (samme konto) – og en ny kode virker bagefter
            t = (await c.post("/api/tv/start", json={})).json()
            assert (await c.post("/api/tv/claim", json={"code": t["code"]}, headers=A)).status_code == 200
            w = (await c.post(f"/api/tv/{t['id']}/wait", json={"secret": t["secret"]})).json()
            TV = {"Authorization": "Bearer " + w["access_token"]}
            assert (await c.delete(f"/api/tv/{t['id']}", headers=TV)).status_code == 200
            assert (await c.get("/api/auth/me", headers=TV)).status_code == 401 and (await c.get("/api/auth/me", headers=A)).status_code == 200
    run(go())


def test_cast_starts_jarvis_on_a_computer_without_a_code(users):  # noqa: F811
    """Cast: computeren ved fjernsynet får besked på at åbne siden, og siden er forbundet med det samme."""
    _, A, B = users

    async def go():
        tok = dv.new_token()
        async with system_session(SessionLocal) as s:
            uid = await s.scalar(select(User.id).where(User.email == "a@jarvis.test"))
            d = Device(user_id=uid, name="Stue-pc", platform="windows", status="active", token_hash=dv.sha(tok), version="1.7.2", capabilities=["open_url"], last_seen_at=T.now())
            s.add(d)
            await s.commit()
            did = d.id
        D = {"X-Device-Token": tok}
        async with client() as c:
            assert [(t["kind"], t["id"], t["ready"]) for t in (await c.get("/api/tv/targets", headers=A)).json()] == [("pc", did, True)]
            assert (await c.get("/api/tv/targets", headers=B)).json() == []
            body = {"kind": "pc", "id": did, "base": "http://localhost:3000/", "phone": "iPhone"}
            assert (await c.post("/api/tv/cast", json={**body, "base": "https://evil.dk/"}, headers=A)).status_code == 400
            assert (await c.post("/api/tv/cast", json=body, headers=B)).status_code == 404
            assert (await c.post("/api/tv/cast", json=body)).status_code == 401
            task = asyncio.create_task(c.post("/api/tv/cast", json=body, headers=A))
            job = None
            for _ in range(50):
                jobs = (await c.get("/api/device/next?wait=0", headers=D)).json()
                if jobs:
                    job = jobs[0]
                    break
                await asyncio.sleep(0.1)
            assert job and job["action"] == "open_url" and job["args"]["url"].startswith("http://localhost:3000/tv.html#s=")
            lid, secret = job["args"]["url"].split("#s=")[1].split(".", 1)
            async with system_session(SessionLocal) as s:
                await s.execute(update(DeviceAction).where(DeviceAction.id == job["id"]).values(status="done"))
                await s.commit()
            r = await task
            assert r.status_code == 200 and r.json()["started"] is True and r.json()["name"] == "Stue-pc", r.text
            w = (await c.post(f"/api/tv/{lid}/wait", json={"secret": secret})).json()
            assert w["status"] == "linked" and w["user"]["email"] == "a@jarvis.test" and w["phone"] == "iPhone"
            assert (await c.get("/api/auth/me", headers={"Authorization": "Bearer " + w["access_token"]})).status_code == 200
            assert (await c.post(f"/api/tv/{lid}/wait", json={"secret": secret})).status_code == 404            # engangsnøglen er brugt
    run(go())
