"""HTTP-test af telefonen mod Postgres (kører i CI): opsætning af nummer, webhook og salgsspærren. Bland er falsk."""
from app.services import phone as P
from test_tenant_api import client, run, users  # noqa: F401


def test_answer_and_hook(users, monkeypatch):  # noqa: F811
    _, a, _ = users
    calls, notes = [], []

    async def token(db, uid):
        return "nøgle"

    async def bland(t, method, path, twilio_key="", **kw):
        calls.append((method, path, twilio_key, kw))
        if path == "/v1/inbound":
            return {"inbound_numbers": [{"phone_number": "+4522334455"}]}
        if path == "/v1/calls/c-1":
            return {"call_id": "c-1", "inbound": True, "to": "+4522334455", "from": "+4599887766", "summary": "Hansen vil ringes op", "completed": True}
        if path == "/v1/calls/c-2":
            return {"call_id": "c-2", "inbound": False, "to": "+4522334455"}
        return {"status": "success"}

    async def fake_notify(db, title, body="", **kw):
        notes.append((title, body))

    monkeypatch.setattr(P, "bland_token", token)
    monkeypatch.setattr(P, "bland", bland)
    monkeypatch.setattr("app.services.notify.notify", fake_notify)

    async def scenario():
        async with client() as c:
            assert (await c.put("/api/phone/answer", json={"number": "22334455"})).status_code == 401
            r = await c.put("/api/phone/settings", json={"twilio_key": "hemmelig"}, headers=a)
            assert r.json()["twilio"] is True and "hemmelig" not in r.text
            assert "hemmelig" not in (await c.get("/api/phone/status", headers=a)).text
            assert (await c.put("/api/phone/answer", json={"number": "11223344"}, headers=a)).status_code == 400
            r = await c.put("/api/phone/answer", json={"number": "22334455", "owner": "René"}, headers=a)
            assert r.status_code == 200, r.text
            method, path, key, kw = calls[-1]
            assert (method, path, key) == ("POST", "/v1/inbound/%2B4522334455", "hemmelig")
            hook = kw["json"]["webhook"]
            assert hook.startswith("https://") or hook.startswith("http://")
            hook = "/api/phone/hook/" + hook.split("/api/phone/hook/")[1]
            assert (await c.post("/api/phone/hook/forkert", json={"call_id": "c-1"})).status_code == 404
            for _ in range(2):                                        # samme opkald to gange giver én besked
                assert (await c.post(hook, json={"call_id": "c-1", "summary": "opdigtet"})).status_code == 200
            assert (await c.post(hook, json={"call_id": "c-2"})).status_code == 200
            assert (await c.post(hook, json={"call_id": "../../x"})).status_code == 200
            assert notes == [("Jarvis tog telefonen: +4599887766", "Hansen vil ringes op")]
            r = await c.post("/api/phone/call", json={"to": "22334455", "task": "Aftal et møde om rengøring", "purpose": "salg", "confirmed": True}, headers=a)
            assert r.status_code == 400 and "§ 10" in r.json()["detail"]
    run(scenario())
