"""Forbind GitHub med ét tryk: manifest, JWT, hele flowet (oprettet → installeret → nøgle) og afvisninger."""
import json
import time

import pytest

from app.services import github_app as gha
from app.services.appbuilder import AppError


def _pem():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption()).decode()
    pub = k.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    return pem, pub


def test_manifest_and_https_base():
    m = gha.manifest("https://srv.example/", "https://rene.github.io/jarvis/", "ab12")
    assert m["redirect_url"] == "https://srv.example/api/github/created"
    assert m["callback_urls"] == ["https://srv.example/api/connect/callback"]
    assert m["setup_url"] == "https://srv.example/api/github/installed" and m["public"] is False
    assert m["default_permissions"]["contents"] == "write" and "workflows" not in m["default_permissions"]
    assert "administration" not in m["default_permissions"]
    assert gha.https_base("http://jarvis-backend.vercel.app/") == "https://jarvis-backend.vercel.app"
    assert gha.https_base("http://localhost:8000/") == "http://localhost:8000"


def test_app_jwt_is_signed_with_the_app_key():
    import jwt
    pem, pub = _pem()
    tok = gha.app_jwt(123, pem, now=1_000_000)
    d = jwt.decode(tok, pub, algorithms=["RS256"], options={"verify_exp": False, "verify_iat": False})
    assert d == {"iat": 999_940, "exp": 1_000_540, "iss": "123"}


def test_page_escapes():
    html = gha.page("<b>", "x<script>", "https://a/", ok=False)
    assert "<script>" not in html and "&lt;b&gt;" in html and "https://a/#dev" in html


@pytest.fixture
def store(monkeypatch):
    db = {}

    async def get(_db, name):
        return json.loads(json.dumps(db[name])) if name in db else None

    async def put(_db, name, value):
        if value is None:
            db.pop(name, None)
        else:
            db[name] = value
    monkeypatch.setattr(gha, "_get", get)
    monkeypatch.setattr(gha, "_put", put)
    gha._token_cache.clear()
    return db


@pytest.mark.asyncio
async def test_full_connect_flow(store, monkeypatch):
    pem, _ = _pem()
    calls = []

    async def http(method, url, headers=None, json_body=None):
        calls.append((method, url, (headers or {}).get("Authorization", "")[:7]))
        if url.endswith("/app-manifests/kode-1/conversions"):
            return 201, {"id": 42, "slug": "jarvis-ab12", "pem": pem, "html_url": "https://github.com/apps/jarvis-ab12", "owner": {"login": "ReneGardos"}}
        if url.endswith("/app/installations/777"):
            return 200, {"app_id": 42, "account": {"login": "ReneGardos"}}
        if url.endswith("/app/installations/999"):
            return 200, {"app_id": 1, "account": {"login": "andre"}}
        if url.endswith("/app/installations/777/access_tokens"):
            return 201, {"token": "ghs_kort"}
        if "/installation/repositories" in url:
            return 200, {"repositories": [{"full_name": "ReneGardos/jarvis"}]}
        return 404, {}
    monkeypatch.setattr(gha, "_http", http)

    s = await gha.start(None, "http://srv.example/", "https://app/")
    state = s["action"].split("state=")[1]
    assert json.loads(s["manifest"])["redirect_url"] == "https://srv.example/api/github/created"
    with pytest.raises(AppError, match="udløbet eller ugyldig"):
        await gha.created(None, "kode-1", "forkert")
    url = await gha.created(None, "kode-1", state)
    assert url == "https://github.com/apps/jarvis-ab12/installations/new"
    assert "github_app_state" not in store and store["github_app"]["id"] == 42
    with pytest.raises(AppError, match="udløbet"):
        await gha.created(None, "kode-1", state)                     # engangskode kan ikke genbruges
    assert (await gha.status(None))["installed"] is False and await gha.installation_token(None) == ""

    with pytest.raises(AppError, match="hører ikke til"):
        await gha.installed(None, "999")
    with pytest.raises(AppError, match="Ugyldig"):
        await gha.installed(None, "77; drop")
    await gha.installed(None, "777")
    assert await gha.installation_token(None) == "ghs_kort"
    assert await gha.installation_token(None) == "ghs_kort"            # genbruges fra cachen
    assert sum(1 for c in calls if c[1].endswith("access_tokens")) == 1
    assert all(c[2] == "Bearer " for c in calls if "/app/" in c[1])    # JWT som app
    st = await gha.status(None)
    assert st["connected"] and st["repos"] == ["ReneGardos/jarvis"] and st["account"] == "ReneGardos"
    await gha.disconnect(None)
    assert "github_app" not in store and (await gha.status(None))["connected"] is False


@pytest.mark.asyncio
async def test_expired_state(store):
    store["github_app_state"] = {"state": "s", "ts": time.time() - 4000}
    with pytest.raises(AppError, match="udløbet"):
        await gha.created(None, "kode", "s")
