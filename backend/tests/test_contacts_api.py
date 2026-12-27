"""Folk: man kan kun finde dem, man er forbundet med eller deler projekt med. En administrator ser brugerne. Mail afslører aldrig, hvem der har en konto."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811

U, P = "/api/contacts", "/api/shared-projects"


def names(r):
    return [x["email"] for x in r.json()["people"]]


def test_connect_by_mail_and_link(users):
    admin, a, b = users

    async def scenario():
        async with client() as c:
            assert (await c.get(U)).status_code == 401
            # Administratoren ser alle med det samme; en almindelig bruger ser ingen
            assert names(await c.get(U, headers=admin)) == ["a@jarvis.test", "b@jarvis.test"]
            assert names(await c.get(U, headers=a)) == []
            bid = next(x["user_id"] for x in (await c.get(U, headers=admin)).json()["people"] if x["email"].startswith("b@"))
            pid = (await c.post(P, json={"name": "Hus"}, headers=a)).json()["id"]
            assert (await c.post(f"{P}/{pid}/members", json={"user_id": bid}, headers=a)).status_code == 404       # et gættet bruger-id giver intet
            # Samme svar, uanset om mailen har en konto
            r1 = (await c.post(U, json={"email": "B@jarvis.test"}, headers=a)).json()
            r2 = (await c.post(U, json={"email": "findes-ikke@jarvis.test"}, headers=a)).json()
            assert [x["email"] for x in r2["sent"]] == ["findes-ikke@jarvis.test", "b@jarvis.test"] and r1["people"] == r2["people"] == []
            req = (await c.get(U, headers=b)).json()["requests"]
            assert len(req) == 1 and req[0]["email"] == "a@jarvis.test"
            # A kan ikke sige ja på B's vegne. Et nej ses ikke hos A
            assert (await c.post(f"{U}/{req[0]['id']}/accept", headers=a)).status_code == 404
            await c.post(f"{U}/{req[0]['id']}/decline", headers=b)
            assert (await c.get(U, headers=b)).json()["requests"] == []
            assert len((await c.get(U, headers=a)).json()["sent"]) == 2
            # B fortryder og spørger selv: så er de forbundet
            assert names(await c.post(U, json={"email": "a@jarvis.test"}, headers=b)) == ["a@jarvis.test"]
            assert names(await c.get(U, headers=a)) == ["b@jarvis.test"]
            r = await c.post(f"{P}/{pid}/members", json={"user_id": bid, "role": "viewer"}, headers=a)
            assert r.status_code == 200 and r.json()["members"][1]["email"] == "b@jarvis.test"
            # Ikke forbundet længere, men fælles projekt: kan stadig vælges
            await c.delete(f"{U}/people/{bid}", headers=a)
            assert names(await c.get(U, headers=a)) == []
            await c.post(f"{P}/{pid}/accept", headers=b)
            assert (await c.get(U, headers=a)).json()["people"][0]["via"] == "projekt" and names(await c.get(U, headers=b)) == ["a@jarvis.test"]
            await c.delete(f"{P}/{pid}", headers=a)
            assert names(await c.get(U, headers=a)) == []
            # Linket
            code = (await c.post(f"{U}/link", headers=a)).json()["code"]
            assert (await c.get(f"{U}/link/{code}", headers=b)).json()["name"]
            assert names(await c.get(U, headers=b)) == [], "at se linket forbinder ikke"
            assert (await c.post(f"{U}/link/{code}", headers=a)).status_code == 400
            assert (await c.post(f"{U}/link/forkert", headers=b)).status_code == 404
            for _ in range(2):
                assert (await c.post(f"{U}/link/{code}", headers=b)).status_code == 200
            assert names(await c.get(U, headers=a)) == ["b@jarvis.test"] and len((await c.get(U, headers=b)).json()["people"]) == 1
            # Linket kan ikke bruges som login eller invitation
            assert (await c.post("/api/auth/invite/check", json={"token": code})).status_code >= 400
    run(scenario())
