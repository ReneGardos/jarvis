"""Fuld dataeksport: kun egne data, ingen hemmeligheder."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_export_contains_only_own_data_and_no_secrets(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            await c.post("/api/memory", json={"content": "A's hemmelige leverandør er Byg ApS", "kind": "fact"}, headers=a)
            await c.put("/api/sync/tasks", json={"base_rev": 0, "data": [{"id": "t1", "title": "A's opgave"}]}, headers=a)
            ea = await c.get("/api/auth/export", headers=a)
            assert ea.status_code == 200
            ja = ea.json()
            assert ja["format"] == "jarvis-export" and ja["account"]["email"] == "a@jarvis.test"
            assert any("Byg ApS" in m["content"] for m in ja["data"]["memories"])
            assert ja["data"]["sync_docs"][0]["data"][0]["title"] == "A's opgave"
            text = ea.text.lower()
            for bad in ("password_hash", "$argon2", "$2b$", "ciphertext", "token_hash"):
                assert bad not in text, bad
            jb = (await c.get("/api/auth/export", headers=b)).json()
            assert "Byg ApS" not in str(jb) and "A's opgave" not in str(jb)
            assert (await c.get("/api/auth/export")).status_code == 401
    run(scenario())
