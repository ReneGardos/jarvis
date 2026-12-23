"""Sikkerhedskopi ved store sletninger i synkroniseringen."""
import os

import pytest

pytest.importorskip("fastapi")


def test_hvornaar_er_tabet_stort():
    from app.api.routes.sync import big_loss
    ti = [{"id": i} for i in range(10)]
    assert big_loss(ti, []) and big_loss(ti, ti[:5]) and not big_loss(ti, ti[:6]) and not big_loss(ti, ti + [{"id": 99}])
    assert big_loss(ti, [{"id": f"ny{i}"} for i in range(10)])                       # samme antal, men alt er skiftet ud
    assert not big_loss(ti[:2], []) and not big_loss([], ti)                           # to små opgaver slettet med vilje
    fuld = [{"id": "profile", "om": "x" * 300}]
    assert big_loss(fuld, [{"id": "profile", "om": ""}]) and not big_loss(fuld, [{"id": "profile", "om": "x" * 250}])


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="Kræver TEST_DATABASE_URL (Postgres)")
def test_kopi_gemmes_beholder_den_fyldigste_og_er_kun_ens_egen(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            ti = [{"id": f"m{i}"} for i in range(10)]
            await c.put("/api/sync/memories", json={"base_rev": 0, "data": ti}, headers=a)
            await c.put("/api/sync/memories", json={"base_rev": 1, "data": ti[:4]}, headers=a)
            await c.put("/api/sync/memories", json={"base_rev": 2, "data": []}, headers=a)
            assert len((await c.get("/api/sync/bak.memories", headers=a)).json()["data"]) == 10
            assert (await c.get("/api/sync/bak.memories", headers=b)).json()["data"] == []
            assert (await c.put("/api/sync/bak.memories", json={"base_rev": 1, "data": []}, headers=a)).status_code == 400
            assert (await c.delete("/api/sync/backups", headers=b)).json() == {"slettet": 0}
            assert (await c.delete("/api/sync/backups", headers=a)).json() == {"slettet": 1}
            assert (await c.get("/api/sync/bak.memories", headers=a)).json()["data"] == []
    run(scenario())


if os.environ.get("TEST_DATABASE_URL"):
    from test_tenant_api import client, run, users  # noqa: E402,F401
