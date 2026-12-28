"""Health & Performance mod rigtig Postgres: kryptering i databasen, isolation mellem brugere, målinger udefra og fuld sletning."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import select  # noqa: E402

from app.db.models import SyncDoc  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_krypteret_modtaget_og_slettet(users):
    _, a, b = users
    data = [{"id": "k:2026-12-01", "slags": "krop", "dato": "2026-12-01", "vaegt": 65.4}]

    async def scenario():
        async with client() as c:
            assert (await c.put("/api/sync/health", json={"base_rev": 0, "data": data}, headers=a)).json() == {"rev": 1}
            async with system_session(SessionLocal) as s:
                raw = (await s.scalar(select(SyncDoc).where(SyncDoc.collection == "health"))).data
            assert "65.4" not in str(raw) and raw[0]["id"] == "_forseglet"
            assert (await c.get("/api/sync/health", headers=a)).json() == {"rev": 1, "data": data}
            r = await c.put("/api/sync/health", json={"base_rev": 0, "data": []}, headers=a)
            assert r.status_code == 409 and r.json()["data"] == data
            assert (await c.get("/api/sync/health", headers=b)).json() == {"rev": 0, "data": []}
            # Målinger udefra: kun med den rigtige adresse, og kun ind hos ejeren af den
            sti = (await c.post("/api/sundhed/noegle", headers=a)).json()["sti"]
            assert (await c.post(sti[:-2] + "xx", json={"vaegt": 70})).status_code == 404
            assert (await c.post(sti, json={"vaegt": "66,1", "skridt": 8000})).json()["gemt"] == ["skridt", "vaegt"]
            d = (await c.get("/api/sync/health", headers=a)).json()
            assert d["rev"] == 2 and any(x.get("vaegt") == 66.1 for x in d["data"])
            st = (await c.get("/api/sundhed/status", headers=a)).json()
            assert st["modtager"] is True and "noegle" not in st
            # Egen eksport er læsbar
            eks = (await c.get("/api/auth/export", headers=a)).json()["data"]["sync_docs"]
            assert any(x["collection"] == "health" and "66.1" in str(x["data"]) for x in eks)
            # Indstillinger og ukendte emner
            r = (await c.put("/api/sundhed/status", json={"overvaag": True, "emner": ["protein", "findesikke"]}, headers=a)).json()
            assert r["overvaag"] and r["emner"] == ["protein"]
            # Slet alt: også adressen dør
            await c.delete("/api/sundhed/data", headers=a)
            assert (await c.get("/api/sync/health", headers=a)).json() == {"rev": 3, "data": []}
            assert (await c.post(sti, json={"vaegt": 70})).status_code == 404
            assert (await c.get("/api/sundhed/status")).status_code == 401
    run(scenario())
