"""Fælles testmiljø. Sættes før appen importeres, da indstillingerne caches ved første import."""
import os
import tempfile

_tmp = tempfile.mkdtemp()
if os.environ.get("TEST_DATABASE_URL"):
    os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"]
    os.environ.pop("DATABASE_URL_UNPOOLED", None)
    os.environ.pop("MIGRATION_DATABASE_URL", None)
os.environ.setdefault("JARVIS_MASTER_KEY", "x4yTjJ0e4b3v2Q6c8u9kYqk1tR0pH6m3w8aZbN5sFgE=")  # gyldig Fernet-nøgle, kun til test
os.environ.setdefault("JWT_SECRET", "test-jwt-secret-som-er-lang-nok-til-hs256")
os.environ.setdefault("ADMIN_EMAIL", "ejer@jarvis.test")
os.environ.setdefault("ADMIN_PASSWORD", "Ejer-adgangskode-123")
os.environ.setdefault("JARVIS_SERVERLESS", "1")   # NullPool: ingen forbindelser deles mellem event loops
os.environ.setdefault("JARVIS_SCHEDULER", "0")
os.environ.setdefault("REGISTRATION_MODE", "approval")
os.environ.setdefault("UPLOAD_DIR", _tmp)
os.environ.setdefault("BACKUP_DIR", _tmp)
os.environ.setdefault("QDRANT_URL", "http://127.0.0.1:9")
os.environ.setdefault("OLLAMA_URL", "http://127.0.0.1:9")


import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _composio_key_ok(monkeypatch):
    """Tests kalder aldrig Composio for at tjekke nøglen. En nøgle, der starter med "bad", regnes for afvist.
    Den rigtige funktion ligger i CP._real_key_ok til test af selve tjekket."""
    try:
        from app.services import composio as CP
    except Exception:
        yield
        return
    if not hasattr(CP, "_real_key_ok"):
        CP._real_key_ok = CP.key_ok

    async def fake(key):
        return bool(key) and not str(key).startswith("bad")
    monkeypatch.setattr(CP, "key_ok", fake)
    yield
