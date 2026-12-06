"""Nøgler via appen: kun ejeren, krypteret, aldrig returneret i klartekst, og modeller slås til/fra med nøglen."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.llm.base import ChatResult  # noqa: E402
from app.llm.registry import registry  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811

KEY = "gsk_test_" + "x" * 30


def test_secret_lifecycle_enables_models_and_never_leaks(users, monkeypatch):
    admin, a, _ = users

    async def fake_chat(db, spec, messages, agent="", **kw):
        assert spec.api_key == KEY                       # nøglen dekrypteres korrekt til kaldet
        return ChatResult(text="OK", tokens_in=5, tokens_out=1, model=spec.model, provider=spec.provider)
    monkeypatch.setattr(registry, "chat", fake_chat)

    async def scenario():
        async with client() as c:
            body = {"name": "groq_api_key", "value": KEY}
            assert (await c.put("/api/secrets", json=body, headers=a)).status_code == 403
            assert (await c.put("/api/secrets", json={"name": "X; drop", "value": KEY}, headers=admin)).status_code == 422
            r = (await c.put("/api/secrets", json=body, headers=admin)).json()
            assert r["models_enabled"] == 3 and KEY not in r["masked"]          # GPT-OSS 120B, 20B og Qwen
            listed = (await c.get("/api/secrets", headers=admin)).text
            assert KEY not in listed and "groq_api_key" in listed
            models = (await c.get("/api/models", headers=admin)).json()["models"]
            groq = [m for m in models if m["secret_name"] == "groq_api_key"]
            assert groq and all(m["enabled"] and m["available"] for m in groq)
            t = (await c.post(f"/api/models/{groq[0]['id']}/test", headers=admin)).json()
            assert t["ok"] is True and t["reply"] == "OK"
            assert (await c.post(f"/api/models/{groq[0]['id']}/test", headers=a)).status_code == 403
            assert (await c.delete("/api/secrets/groq_api_key", headers=admin)).json() == {"ok": True}
            models = (await c.get("/api/models", headers=admin)).json()["models"]
            assert not any(m["enabled"] for m in models if m["secret_name"] == "groq_api_key")
    run(scenario())
