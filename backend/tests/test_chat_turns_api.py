"""Chat på serveren mod Postgres: besked gemt med request-id før modelkald, idempotens, svaret vokser, genoptagelse, kun ejeren."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_chat_turn_forloeb(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            rid = "r-2026-12-12-abcdef01"
            r = await c.post("/api/chat/turns", json={"request_id": rid, "conv_id": "c1", "text": "Hvad skal jeg i dag?", "device": "iphone"}, headers=a)
            assert r.status_code == 200 and r.json()["status"] == "pending" and "duplicate" not in r.json(), r.text
            # samme id igen (dobbelttryk, netværket prøver igen) → samme række, ikke en ny
            again = (await c.post("/api/chat/turns", json={"request_id": rid, "conv_id": "c1", "text": "Hvad skal jeg i dag?"}, headers=a)).json()
            assert again["duplicate"] is True and again["user_text"] == "Hvad skal jeg i dag?"
            assert (await c.post("/api/chat/turns", json={"request_id": "kort", "conv_id": "c1"}, headers=a)).status_code == 422
            assert (await c.post("/api/chat/turns", json={"request_id": "ugyldigt id med mellemrum", "conv_id": "c1"}, headers=a)).status_code == 400
            # svaret skrives: status → streaming, og det må kun vokse
            p1 = (await c.patch(f"/api/chat/turns/{rid}", json={"answer": "Du har tandlæge kl. 9 og"}, headers=a)).json()
            assert p1["status"] == "streaming" and p1["answer"].endswith("og")
            late = (await c.patch(f"/api/chat/turns/{rid}", json={"answer": "Du har"}, headers=a)).json()
            assert late["answer"] == "Du har tandlæge kl. 9 og"                                   # forsinket mellemmelding ignoreres
            # appen lukkes midt i svaret → ufærdige svar kan hentes (også fra en anden enhed)
            opened = (await c.get("/api/chat/turns/open", headers=a)).json()
            assert [t["request_id"] for t in opened] == [rid] and opened[0]["answer"].startswith("Du har tandlæge")
            # B ser intet og kan ikke røre A's besked
            assert (await c.get("/api/chat/turns/open", headers=b)).json() == []
            assert (await c.get(f"/api/chat/turns/{rid}", headers=b)).status_code == 404
            assert (await c.patch(f"/api/chat/turns/{rid}", json={"status": "done"}, headers=b)).status_code == 404
            # færdig: det endelige svar gælder; en forsinket "streaming" åbner den ikke igen
            done = (await c.patch(f"/api/chat/turns/{rid}", json={"answer": "Du har tandlæge kl. 9.", "status": "done", "model": "groq:gpt-oss-120b"}, headers=a)).json()
            assert done["status"] == "done" and done["answer"] == "Du har tandlæge kl. 9." and done["model"].startswith("groq")
            assert (await c.patch(f"/api/chat/turns/{rid}", json={"status": "streaming"}, headers=a)).json()["status"] == "done"
            assert (await c.get("/api/chat/turns/open", headers=a)).json() == []
            assert (await c.patch(f"/api/chat/turns/{rid}", json={"status": "måske"}, headers=a)).status_code == 400
            # B kan godt bruge det samme request-id til sin egen besked (unik pr. bruger)
            assert (await c.post("/api/chat/turns", json={"request_id": rid, "conv_id": "x", "text": "hej"}, headers=b)).json().get("duplicate") is None
    run(scenario())
