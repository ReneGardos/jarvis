"""HTTP-test af /api/jobagent mod Postgres (kører i CI): planlagte ansøgninger sendes af hjerteslaget, Send nu, status."""
from datetime import datetime, timedelta, timezone

from app.services import jobagent as J
from test_tenant_api import client, run, users  # noqa: F401

PROFILE = {"id": "jobsoeg", "stillinger": ["lager"], "cv": "Fem års erfaring fra PostNords lager med truckcertifikat B. " * 3,
           "navn": "Mette Jensen", "email": "mette@mail.dk", "aktiv": True, "auto": True, "tidspunkt": "straks"}


def test_jobagent_tick_sends_due_and_send_now(users, monkeypatch):  # noqa: F811
    _, a, _ = users
    sent = []

    async def fake_send(db, uid, s, e, files, basis="standing:jobs"):
        sent.append((e["id"], basis))
        return {**e, "status": "sendt", "dato": J.dk_date(datetime.now(timezone.utc)), "sentAt": datetime.now(timezone.utc).isoformat(), "sendAt": ""}

    async def yes(db, uid):
        return True

    async def no_replies(db, uid, logl, now):
        return []
    monkeypatch.setattr(J, "send_one", fake_send)
    monkeypatch.setattr(J, "_auto_ok", yes)
    monkeypatch.setattr(J, "_mail_ok", yes)
    monkeypatch.setattr(J, "check_replies", no_replies)
    past = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    future = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    log = [{"id": "a1", "status": "planlagt", "sendAt": past, "email": "job@coop.dk", "titel": "Lager", "tekst": "x" * 300},
           {"id": "a2", "status": "planlagt", "sendAt": future, "email": "job@salling.dk", "titel": "Lager", "tekst": "x" * 300},
           {"id": "a3", "status": "klar", "email": "job@netto.dk", "titel": "Lager", "tekst": "x" * 300}]

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/jobagent/status")).status_code == 401
            assert (await c.put("/api/sync/jobsoeg", json={"base_rev": 0, "data": [PROFILE]}, headers=a)).status_code == 200
            assert (await c.put("/api/sync/ansog", json={"base_rev": 0, "data": log}, headers=a)).status_code == 200
            r = await c.post("/api/jobagent/tick", headers=a)
            assert r.status_code == 200, r.text
            assert [x[0] for x in sent] == ["a1"] and sent[0][1] == "standing:jobs"
            data = (await c.get("/api/sync/ansog", headers=a)).json()
            by = {x["id"]: x for x in data["data"]}
            assert by["a1"]["status"] == "sendt" and by["a2"]["status"] == "planlagt" and data["rev"] == 3     # reserveret, sendt
            st = (await c.get("/api/jobagent/status", headers=a)).json()
            assert st["naeste"][0]["id"] == "a2" and st["auto_ok"] is True
            assert (await c.post("/api/jobagent/send", json={"id": "a3"}, headers=a)).status_code == 400
            r = await c.post("/api/jobagent/send", json={"id": "a3", "confirm": True}, headers=a)
            assert r.status_code == 200 and sent[-1] == ("a3", "user")
            assert (await c.post("/api/jobagent/send", json={"id": "a3", "confirm": True}, headers=a)).status_code == 409
            r = (await c.post("/api/jobagent/stop", json={"id": "a2"}, headers=a)).json()
            assert r["stoppet"] is True and r["entry"]["status"] == "klar"
            assert (await c.post("/api/jobagent/stop", json={"id": "a1"}, headers=a)).json()["stoppet"] is False
            assert (await c.get("/api/sync/ansog", headers=a)).json()["data"][1]["grund"].startswith("Stoppet")
            assert (await c.post("/api/jobagent/run", json={"settings": {"stillinger": []}}, headers=a)).status_code == 400
    run(scenario())
