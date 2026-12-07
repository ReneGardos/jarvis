"""Forbind GitHub med ét tryk fra appen: Jarvis opretter sin egen GitHub-app (manifest-flowet).

1. Appen beder om /api/github/start → et manifest + en engangskode (state).
2. Browseren sender manifestet til github.com/settings/apps/new → René trykker "Create GitHub App".
3. GitHub sender tilbage til /api/github/created?code=… → serveren henter appens nøgle (PEM) og gemmer den krypteret.
4. René vælger repoet og trykker "Install" → /api/github/installed?installation_id=… → gemmes.
5. Serveren laver selv korte adgangsnøgler (1 time) til selvudvikling. Appen får IKKE adgang til workflows.

Ingen personlige tokens, der skal kopieres. Rene funktioner (manifest, jwt) testes uden netværk.
"""
from __future__ import annotations

import json
import secrets as pysecrets
import time
from typing import Any

from app.services.appbuilder import AppError

API = "https://api.github.com"
SECRET_APP = "github_app"
SECRET_STATE = "github_app_state"
STATE_TTL = 3600
PERMISSIONS = {"contents": "write", "pull_requests": "write", "issues": "write", "actions": "read", "checks": "read",
               "metadata": "read"}

_token_cache: dict[str, Any] = {}


# ------------------------------------------------------------------ rene funktioner
def manifest(api_base: str, app_url: str, suffix: str) -> dict:
    """GitHub-app-manifestet. api_base = serverens adresse (https://…), app_url = appens adresse."""
    api_base = api_base.rstrip("/")
    return {
        "name": f"Jarvis {suffix}"[:34],
        "url": app_url,
        "description": "Jarvis' egen adgang til sin kode: grene, pull requests og testresultater (selvudvikling).",
        "hook_attributes": {"url": f"{api_base}/api/github/hook", "active": False},
        "redirect_url": f"{api_base}/api/github/created",
        "setup_url": f"{api_base}/api/github/installed",
        "setup_on_update": True,
        "callback_urls": [f"{api_base}/api/connect/callback"],      # "Log ind med GitHub" under Forbindelser
        "public": False,
        "default_permissions": dict(PERMISSIONS),
        "default_events": [],
    }


def app_jwt(app_id: int | str, pem: str, now: float | None = None) -> str:
    """Kort JWT (RS256) som GitHub-appen selv – bruges kun til at hente installationsnøgler."""
    import jwt
    t = int(now if now is not None else time.time())
    return jwt.encode({"iat": t - 60, "exp": t + 540, "iss": str(app_id)}, pem, algorithm="RS256")


def https_base(url: str) -> str:
    """Serverens egen adresse. Bag Vercel ser FastAPI http – GitHub kræver https (undtagen localhost)."""
    u = url.rstrip("/")
    if u.startswith("http://") and not any(h in u for h in ("localhost", "127.0.0.1", "testserver")):
        u = "https://" + u[len("http://"):]
    return u


def page(title: str, text: str, app_url: str, ok: bool = True) -> str:
    """Lille side som vises i browseren efter GitHub (iPhone åbner GitHub i et browservindue)."""
    from html import escape
    color = "#4fd1a1" if ok else "#f06b7e"
    link = escape(app_url.rstrip("/") + "/#dev")
    return f"""<!doctype html><html lang="da"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(title)}</title><style>body{{font:16px/1.5 -apple-system,system-ui,sans-serif;background:#0b0d12;color:#e8ecf3;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box}}
main{{max-width:420px;text-align:center}}h1{{font-size:22px;color:{color}}}a{{display:inline-block;margin-top:16px;padding:12px 20px;border-radius:12px;background:#d4af37;color:#111;text-decoration:none;font-weight:600}}p{{color:#aab3c2}}</style></head>
<body><main><h1>{escape(title)}</h1><p>{escape(text)}</p><a href="{link}">Tilbage til Jarvis</a><p style="font-size:13px">Du kan også bare lukke dette vindue.</p></main></body></html>"""


# ------------------------------------------------------------------ netværk (udskiftes i tests)
async def _http(method: str, url: str, *, headers: dict | None = None, json_body: Any = None) -> tuple[int, Any]:
    import httpx
    h = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "Jarvis"}
    h.update(headers or {})
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.request(method, url, headers=h, json=json_body)
    try:
        data = r.json()
    except ValueError:
        data = r.text
    return r.status_code, data


# ------------------------------------------------------------------ lager
async def _get(db, name: str) -> dict | None:
    from sqlalchemy import select

    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    row = await db.scalar(select(Secret).where(Secret.name == name))
    if not row:
        return None
    try:
        return json.loads(SecretVault(get_settings().master_key).decrypt(row.ciphertext))
    except Exception:  # noqa: BLE001
        return None


async def _put(db, name: str, value: dict | None) -> None:
    from sqlalchemy import select

    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    row = await db.scalar(select(Secret).where(Secret.name == name))
    if value is None:
        if row:
            await db.delete(row)
    else:
        ct = SecretVault(get_settings().master_key).encrypt(json.dumps(value))
        if row:
            row.ciphertext = ct
        else:
            db.add(Secret(name=name, ciphertext=ct))
    await db.commit()


# ------------------------------------------------------------------ flowet
async def start(db, api_base: str, app_url: str) -> dict:
    """Manifest + engangskode. Appen sender manifestet til GitHub i en formular."""
    state = pysecrets.token_urlsafe(24)
    await _put(db, SECRET_STATE, {"state": state, "ts": time.time()})
    m = manifest(https_base(api_base), app_url, pysecrets.token_hex(2))
    return {"action": f"https://github.com/settings/apps/new?state={state}", "manifest": json.dumps(m)}


async def created(db, code: str, state: str) -> str:
    """GitHub har oprettet appen → hent nøglen og gem den. Returnerer adressen hvor appen installeres."""
    st = await _get(db, SECRET_STATE)
    if not st or not state or not pysecrets.compare_digest(str(st.get("state")), state) or time.time() - st.get("ts", 0) > STATE_TTL:
        raise AppError("Forbindelsen er udløbet eller ugyldig. Tryk 'Forbind GitHub' i Jarvis igen.")
    if not code or not code.replace("-", "").replace("_", "").isalnum():
        raise AppError("GitHub sendte ingen gyldig kode")
    status, d = await _http("POST", f"{API}/app-manifests/{code}/conversions")
    if status >= 300 or not isinstance(d, dict) or not d.get("pem"):
        raise AppError(f"GitHub kunne ikke oprette appen ({status})")
    await _put(db, SECRET_APP, {"id": d["id"], "slug": d.get("slug"), "pem": d["pem"], "html_url": d.get("html_url"), "client_id": d.get("client_id", ""), "client_secret": d.get("client_secret", ""),
                                "owner": (d.get("owner") or {}).get("login"), "installation_id": None})
    await _put(db, SECRET_STATE, None)
    return f"{d.get('html_url') or 'https://github.com/apps/' + str(d.get('slug'))}/installations/new"


async def installed(db, installation_id: str) -> dict:
    """René har installeret appen. Tjek at installationen tilhører vores app, og gem den."""
    app = await _get(db, SECRET_APP)
    if not app:
        raise AppError("Jarvis' GitHub-app findes ikke endnu. Tryk 'Forbind GitHub' i Jarvis.")
    if not str(installation_id).isdigit():
        raise AppError("Ugyldig installation")
    status, d = await _http("GET", f"{API}/app/installations/{installation_id}",
                            headers={"Authorization": f"Bearer {app_jwt(app['id'], app['pem'])}"})
    if status != 200 or not isinstance(d, dict) or str(d.get("app_id")) != str(app["id"]):
        raise AppError("Installationen hører ikke til Jarvis' GitHub-app")
    app["installation_id"] = int(installation_id)
    app["account"] = (d.get("account") or {}).get("login")
    await _put(db, SECRET_APP, app)
    _token_cache.clear()
    return app


async def installation_token(db) -> str:
    """Kort adgangsnøgle (1 time) til repoerne appen er installeret på. Tom streng hvis ikke forbundet."""
    app = await _get(db, SECRET_APP)
    if not app or not app.get("installation_id"):
        return ""
    key = f"{app['id']}:{app['installation_id']}"
    hit = _token_cache.get(key)
    if hit and hit["exp"] - time.time() > 300:
        return hit["token"]
    status, d = await _http("POST", f"{API}/app/installations/{app['installation_id']}/access_tokens",
                            headers={"Authorization": f"Bearer {app_jwt(app['id'], app['pem'])}"})
    if status == 404:
        raise AppError("Jarvis' GitHub-app er afinstalleret. Tryk 'Forbind GitHub' igen.")
    if status >= 300 or not isinstance(d, dict) or not d.get("token"):
        raise AppError(f"GitHub gav ingen adgangsnøgle ({status})")
    _token_cache[key] = {"token": d["token"], "exp": time.time() + 3300}
    return d["token"]


async def status(db) -> dict:
    app = await _get(db, SECRET_APP)
    out = {"connected": False, "app": None, "installed": False, "account": None, "repos": [], "manage_url": None}
    if not app:
        return out
    out.update(app=app.get("slug"), installed=bool(app.get("installation_id")), account=app.get("account"),
               manage_url=f"https://github.com/settings/installations/{app['installation_id']}" if app.get("installation_id")
               else f"{app.get('html_url')}/installations/new")
    if not app.get("installation_id"):
        return out
    try:
        tok = await installation_token(db)
        st, d = await _http("GET", f"{API}/installation/repositories?per_page=100", headers={"Authorization": f"Bearer {tok}"})
        if st == 200 and isinstance(d, dict):
            out["repos"] = [r["full_name"] for r in d.get("repositories", [])]
            out["connected"] = True
    except AppError as e:
        out["error"] = str(e)
    return out


async def disconnect(db) -> None:
    await _put(db, SECRET_APP, None)
    await _put(db, SECRET_STATE, None)
    _token_cache.clear()


async def oauth_client(db) -> tuple[str, str]:
    """Jarvis-appens OAuth-klient til "Log ind med GitHub" ("" hvis appen ikke er oprettet endnu)."""
    app = await _get(db, SECRET_APP) or {}
    return app.get("client_id") or "", app.get("client_secret") or ""
