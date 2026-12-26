"""Fælles projekter: kun deltagere, der har sagt ja, ser noget; læsere kan ikke rette; ændringer og filer når frem til alle."""
import base64
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811

P = "/api/shared-projects"
DRAW = {"kind": "tegning", "id": "p1", "title": "Plan", "data": {"name": "Plan", "model": {"walls": []}}}


def test_sharing_from_invitation_to_removal(users):
    admin, a, b = users

    async def scenario():
        async with client() as c:
            pid = (await c.post(P, json={"name": "Tilbygning"}, headers=a)).json()["id"]
            r = await c.put(f"{P}/{pid}/items", json={"items": [DRAW]}, headers=a)
            assert r.json()["results"] == [{"kind": "tegning", "id": "p1", "rev": 1}]
            # Et gættet eller lækket id giver intet
            for m, u, kw in [("get", "/items", {}), ("put", "/items", {"json": {"items": [DRAW]}}), ("get", "/members", {}), ("delete", "", {}),
                             ("post", "/accept", {}), ("post", "/leave", {}), ("post", "/members", {"json": {"email": "b@jarvis.test"}})]:
                assert (await getattr(c, m)(f"{P}/{pid}{u}", headers=b, **kw)).status_code == 404, (m, u)
            assert (await c.get(f"{P}/{pid}/items")).status_code == 401
            # Inviteret er ikke det samme som med: B ser navnet, men ikke indholdet, før B siger ja
            r = await c.post(f"{P}/{pid}/members", json={"email": "B@jarvis.test", "role": "viewer"}, headers=a)
            assert r.status_code == 200 and "account" not in r.json(), r.text
            mid = r.json()["members"][1]["id"]
            lst = (await c.get(P, headers=b)).json()
            assert lst["projects"] == [] and lst["invites"][0]["id"] == pid
            assert (await c.get(f"{P}/{pid}/items", headers=b)).status_code == 404
            assert (await c.post(f"{P}/{pid}/accept", headers=b)).json()["role"] == "viewer"
            got = (await c.get(f"{P}/{pid}/items", headers=b)).json()
            assert got["items"][0]["data"]["name"] == "Plan" and got["seq"] == 1 and len(got["members"]) == 2
            # Læseren kan ikke rette, invitere eller give sig selv flere rettigheder
            assert (await c.put(f"{P}/{pid}/items", json={"items": [{**DRAW, "base": 1}]}, headers=b)).status_code == 403
            assert (await c.patch(f"{P}/{pid}/members/{mid}", json={"role": "editor"}, headers=b)).status_code == 403
            assert (await c.post(f"{P}/{pid}/members", json={"email": "x@jarvis.test"}, headers=b)).status_code == 403
            assert (await c.delete(f"{P}/{pid}", headers=b)).status_code == 403
            # Med ret til at rette: konflikt opdages, og sletning når frem
            await c.patch(f"{P}/{pid}/members/{mid}", json={"role": "editor"}, headers=a)
            r = await c.put(f"{P}/{pid}/items", json={"items": [{**DRAW, "base": 0}, {"kind": "opgave", "id": "t1", "title": "Mål op", "data": {"title": "Mål op"}}]}, headers=b)
            assert r.json()["results"][0]["conflict"] and r.json()["results"][1]["rev"] == 2
            await c.put(f"{P}/{pid}/items", json={"items": [{"kind": "tegning", "id": "p1", "base": 1, "deleted": True}]}, headers=b)
            got = (await c.get(f"{P}/{pid}/items?since=2", headers=a)).json()["items"]
            assert len(got) == 1 and got[0]["deleted"] and got[0]["data"] is None
            # Kun kendte slags og ufarlige id'er
            for bad in ({"kind": "Ikke en slags!", "id": "x"}, {"kind": "fil", "id": '"><img src=x>'}, {"kind": "info", "id": "info", "deleted": True}):
                assert (await c.put(f"{P}/{pid}/items", json={"items": [bad]}, headers=a)).status_code == 400
            # Fjernet: adgangen er væk med det samme
            await c.delete(f"{P}/{pid}/members/{mid}", headers=a)
            assert (await c.get(f"{P}/{pid}/items", headers=b)).status_code == 404
            assert (await c.get(P, headers=b)).json() == {"projects": [], "invites": []}
            # En administrator får at vide, om mailen har en konto
            ap = (await c.post(P, json={"name": "Ejerens"}, headers=admin)).json()["id"]
            assert (await c.post(f"{P}/{ap}/members", json={"email": "ny@jarvis.test"}, headers=admin)).json()["account"] is False
            assert (await c.post(f"{P}/{ap}/members", json={"email": "a@jarvis.test"}, headers=admin)).json()["account"] is True
            # Personen får konto bagefter: invitationen venter på mailen
            pw = "Ny-adgangskode-123"
            await c.post("/api/admin/users", json={"email": "ny@jarvis.test", "password": pw}, headers=admin)
            tok = (await c.post("/api/auth/login", json={"email": "ny@jarvis.test", "password": pw})).json()["access_token"]
            n = {"Authorization": f"Bearer {tok}"}
            assert (await c.get(P, headers=n)).json()["invites"][0]["id"] == ap
            assert (await c.post(f"{P}/{ap}/accept", headers=n)).status_code == 200
            assert (await c.get(P, headers=n)).json()["projects"][0]["role"] == "editor"
    run(scenario())


def test_files_follow_the_project(users):
    _, a, b = users
    F = "/api/project-files"

    async def scenario():
        async with client() as c:
            raw = b"%PDF-1.7 tegning"
            f = (await c.post(F, json={"name": "plan.pdf", "size": len(raw)}, headers=a)).json()
            assert f["parts"] == 1
            assert (await c.get(f"{F}/{f['id']}", headers=a)).status_code == 404          # ikke færdig endnu
            assert (await c.put(f"{F}/{f['id']}/parts/0", json={"data": base64.b64encode(raw + b"x").decode()}, headers=a)).status_code == 400
            body = {"data": base64.b64encode(raw).decode()}
            assert (await c.put(f"{F}/{f['id']}/parts/0", json=body, headers=b)).status_code == 404
            assert (await c.put(f"{F}/{f['id']}/parts/0", json=body, headers=a)).status_code == 200
            for u in ("", "/parts/0"):
                assert (await c.get(f"{F}/{f['id']}{u}", headers=b)).status_code == 404
            pid = (await c.post(P, json={"name": "Med fil"}, headers=a)).json()["id"]
            await c.post(f"{P}/{pid}/members", json={"email": "b@jarvis.test"}, headers=a)
            assert (await c.post(f"{F}/{f['id']}/share", json={"project_id": pid}, headers=b)).status_code == 404
            assert (await c.post(f"{F}/{f['id']}/share", json={"project_id": pid}, headers=a)).status_code == 200
            assert (await c.get(f"{F}/{f['id']}/parts/0", headers=b)).status_code == 404      # har ikke sagt ja
            await c.post(f"{P}/{pid}/accept", headers=b)
            assert base64.b64decode((await c.get(f"{F}/{f['id']}/parts/0", headers=b)).json()["data"]) == raw
            assert (await c.delete(f"{F}/{f['id']}", headers=b)).status_code == 404
            # Stopper delingen, beholder kun den, der lagde filen op, adgangen
            await c.delete(f"{P}/{pid}", headers=a)
            assert (await c.get(f"{F}/{f['id']}/parts/0", headers=b)).status_code == 404
            assert (await c.get(f"{F}/{f['id']}", headers=a)).status_code == 200
            assert (await c.post(F, json={"name": "stor.zip", "size": 99_000_000}, headers=a)).status_code == 413


def test_many_members_and_large_content(users):
    """Flere end to i samme projekt, og indhold, der er for stort til ét kald, går som en fil, der ryddes op igen."""
    admin, a, b = users
    F = "/api/project-files"

    async def scenario():
        async with client() as c:
            pid = (await c.post(P, json={"name": "Stort hold"}, headers=a)).json()["id"]
            folk = [b]
            for i in range(3):
                await c.post("/api/admin/users", json={"email": f"m{i}@jarvis.test", "password": "Hold-adgangskode-123"}, headers=admin)
                tok = (await c.post("/api/auth/login", json={"email": f"m{i}@jarvis.test", "password": "Hold-adgangskode-123"})).json()["access_token"]
                folk.append({"Authorization": f"Bearer {tok}"})
            for mail in ("b@jarvis.test", "m0@jarvis.test", "m1@jarvis.test", "m2@jarvis.test"):
                assert (await c.post(f"{P}/{pid}/members", json={"email": mail}, headers=a)).status_code == 200
            for h in folk:
                assert (await c.post(f"{P}/{pid}/accept", headers=h)).json()["role"] == "editor"
            # Alle fem skriver efter tur, og alle ser det samme til sidst
            rev = 0
            for n, h in enumerate([a, *folk]):
                r = await c.put(f"{P}/{pid}/items", json={"items": [{**DRAW, "base": rev, "data": {"name": f"Plan {n}"}}]}, headers=h)
                rev = r.json()["results"][0]["rev"]
            for h in [a, *folk]:
                got = (await c.get(f"{P}/{pid}/items", headers=h)).json()
                assert got["items"][0]["data"]["name"] == "Plan 4" and len(got["members"]) == 5
            # Stort indhold: ligger som fil, kan hentes af alle, og den gamle fil slettes, når indholdet skiftes ud
            ids = []
            for raw in (b"gammel", b"ny"):
                f = (await c.post(F, json={"name": "indhold.json", "size": len(raw), "project_id": pid}, headers=folk[1])).json()
                await c.put(f"{F}/{f['id']}/parts/0", json={"data": base64.b64encode(raw).decode()}, headers=folk[1])
                x = (await c.get(f"{P}/{pid}/items", headers=a)).json()["items"]
                base = next((i["rev"] for i in x if i["kind"] == "model3d"), 0)
                await c.put(f"{P}/{pid}/items", json={"items": [{"kind": "model3d", "id": "m1", "title": "Stor", "base": base, "data": {"$stor": f["id"]}}]}, headers=folk[1])
                ids.append(f["id"])
            assert (await c.get(f"{F}/{ids[0]}", headers=folk[1])).status_code == 404
            assert base64.b64decode((await c.get(f"{F}/{ids[1]}/parts/0", headers=folk[2])).json()["data"]) == b"ny"
    run(scenario())
    run(scenario())
