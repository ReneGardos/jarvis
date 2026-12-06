"""HTTP-test mod Postgres (kører i CI)."""
from test_tenant_api import client, run, users  # noqa: F401


def test_voice_diag_is_stored_small_and_requires_login(users):  # noqa: F811
    _, a, _b = users

    async def scenario():
        async with client() as c:
            assert (await c.post("/api/diag/voice", json={"version": "x"})).status_code in (401, 403)
            body = {"version": "4.11", "env": {"ua": "iPhone" * 200, "standalone": True},
                    "events": [{"t": 1, "e": "tts", "ok": False, "note": "n" * 900, "nested": {"a": 1}}] * 5}
            r = await c.post("/api/diag/voice", json=body, headers=a)
            assert r.status_code == 200 and r.json() == {"ok": True}
            assert (await c.post("/api/diag/voice", json={"events": [{}] * 81}, headers=a)).status_code == 422
    run(scenario())
