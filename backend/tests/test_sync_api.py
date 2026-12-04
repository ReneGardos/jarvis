"""Synkronisering: optimistisk låsning, isolation mellem brugere, størrelsesgrænse og validering."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_revisions_conflicts_and_isolation(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/sync/tasks", headers=a)).json() == {"rev": 0, "data": []}
            r = await c.put("/api/sync/tasks", json={"base_rev": 0, "data": [{"id": "t1", "title": "Ring"}]}, headers=a)
            assert r.json() == {"rev": 1}
            # En anden enhed skriver med forældet rev → 409 med den aktuelle version
            r = await c.put("/api/sync/tasks", json={"base_rev": 0, "data": [{"id": "t2"}]}, headers=a)
            assert r.status_code == 409 and r.json()["rev"] == 1 and r.json()["data"][0]["id"] == "t1"
            assert (await c.put("/api/sync/tasks", json={"base_rev": 1, "data": [{"id": "t1"}, {"id": "t2"}]},
                                headers=a)).json() == {"rev": 2}
            m = (await c.get("/api/sync", headers=a)).json()["collections"]
            assert m["tasks"]["rev"] == 2
            # B ser intet af A's og har sin egen rev-tæller
            assert (await c.get("/api/sync/tasks", headers=b)).json() == {"rev": 0, "data": []}
            assert (await c.get("/api/sync", headers=b)).json() == {"collections": {}}
            assert (await c.put("/api/sync/tasks", json={"base_rev": 0, "data": []}, headers=b)).json() == {"rev": 1}
            assert len((await c.get("/api/sync/tasks", headers=a)).json()["data"]) == 2
            # Validering
            assert (await c.get("/api/sync/..%2Fusers", headers=a)).status_code in (400, 404)
            assert (await c.put("/api/sync/Ugyldig-navn", json={"base_rev": 0, "data": []}, headers=a)).status_code == 400
            big = [{"id": str(i), "t": "x" * 1000} for i in range(4000)]
            assert (await c.put("/api/sync/conversations", json={"base_rev": 0, "data": big}, headers=a)).status_code == 413
            assert (await c.get("/api/sync/tasks")).status_code == 401
    run(scenario())
