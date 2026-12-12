"""HTTP-test af Forbindelser mod Postgres (kører i CI): tokens er private pr. bruger, skrive-værktøjer kræver ja, login-tur med state."""
from app.services import connect as C
from test_tenant_api import client, run, users  # noqa: F401


def test_connect_token_flow_private_and_confirm(users, monkeypatch):  # noqa: F811
    _, a, b = users
    calls = []

    async def fake_mcp(url, token, method, params=None):
        calls.append((url, token, method, (params or {}).get("name")))
        if token != "HEMMELIG-NØGLE":
            raise C.AuthNeeded("")
        if method == "tools/list":
            return {"tools": [{"name": "search_pages", "description": "Søg", "inputSchema": {"properties": {"q": {"type": "string"}}, "required": ["q"]}},
                              {"name": "create_page", "annotations": {"readOnlyHint": False}}]}
        return {"content": [{"type": "text", "text": f"resultat af {params['name']}"}]}
    monkeypatch.setattr(C, "mcp", fake_mcp)
    monkeypatch.setattr(C, "safe_url", lambda u, resolve=True: u)

    async def scenario():
        async with client() as c:
            cat = (await c.get("/api/connect/catalog", headers=a)).json()
            assert {i["kind"] for i in cat["items"]} >= {"gmail", "gcal", "bank", "custom"}
            assert cat["redirect_uri"].endswith("/api/connect/callback")
            r = await c.post("/api/connect/start", json={"kind": "custom", "url": "https://mcp.notion.com/mcp", "name": "Notion", "token": "HEMMELIG-NØGLE"}, headers=a)
            assert r.status_code == 200 and r.json()["done"], r.text
            assert "HEMMELIG" not in r.text
            mine = (await c.get("/api/connect", headers=a)).json()
            assert [m["name"] for m in mine] == ["Notion"] and mine[0]["tools"] == 2 and "HEMMELIG" not in str(mine)
            assert (await c.get("/api/connect", headers=b)).json() == [], "andre brugere ser intet"
            tools = (await c.get("/api/connect/tools", headers=a)).json()
            assert tools[0]["tools"][0] == {"name": "search_pages", "about": "Søg", "args": {"q": "*string"}, "read": True}
            r = await c.post("/api/connect/call", json={"conn": "notion", "tool": "search_pages", "args": {"q": "tilbud"}}, headers=a)
            assert r.json() == {"conn": "Notion", "ok": True, "text": "resultat af search_pages"}
            r = await c.post("/api/connect/call", json={"conn": "Notion", "tool": "create_page", "args": {}}, headers=a)
            assert r.json()["needs_confirm"] is True
            assert not any(x[3] == "create_page" for x in calls), "skrive-værktøj kørt uden ja"
            r = await c.post("/api/connect/call", json={"conn": "Notion", "tool": "create_page", "args": {}, "confirm": True}, headers=a)
            assert r.json()["ok"] is True
            assert (await c.post("/api/connect/call", json={"conn": "Notion", "tool": "search_pages"}, headers=b)).status_code == 404
            assert (await c.post("/api/connect/start", json={"kind": "custom", "url": "https://x.dk/mcp", "token": "forkert"}, headers=a)).status_code == 401
            # Google uden nøgler: klar besked med redirect-adressen
            r = await c.post("/api/connect/start", json={"kind": "gmail"}, headers=a)
            assert r.status_code == 409 and "google_oauth_client_id" in r.text and "/api/connect/callback" in r.text
            # Tilbagekald uden gyldig state → tilbage til appen med fejl, ingen forbindelse
            r = await c.get("/api/connect/callback?state=findesikke12345678901234&code=x", follow_redirects=False)
            assert r.status_code == 302 and "forbind_fejl=" in r.headers["location"] and r.headers["location"].endswith("#forbindelser")
            cid = mine[0]["id"]
            assert (await c.delete(f"/api/connect/{cid}", headers=b)).status_code == 404
            assert (await c.delete(f"/api/connect/{cid}", headers=a)).status_code == 200
            assert (await c.get("/api/connect", headers=a)).json() == []
    run(scenario())


def test_connect_google_oauth_roundtrip(users, monkeypatch):  # noqa: F811
    """Start → Google-adresse med PKCE og state → tilbagekald → token byttes → værktøjer hentes → forbundet."""
    owner, a, _ = users

    async def fake_secret(db, name):
        return {"google_oauth_client_id": "cid.apps.googleusercontent.com", "google_oauth_client_secret": "csec"}.get(name, "")
    import app.services.appbuilder as AB
    monkeypatch.setattr(AB, "secret", fake_secret)
    seen = {}

    async def fake_exchange(endpoint, data):
        seen.update(data, endpoint=endpoint)
        return {"access_token": "AT", "refresh_token": "RT", "expires_at": 9e12}

    async def fake_mcp(url, token, method, params=None):
        assert token == "AT"
        return {"tools": [{"name": "list_events"}]}
    monkeypatch.setattr(C, "exchange", fake_exchange)
    monkeypatch.setattr(C, "mcp", fake_mcp)

    async def scenario():
        from urllib.parse import parse_qs, urlparse
        async with client() as c:
            r = await c.post("/api/connect/start", json={"kind": "gcal"}, headers=a)
            assert r.status_code == 200, r.text
            q = parse_qs(urlparse(r.json()["auth_url"]).query)
            assert q["client_id"] == ["cid.apps.googleusercontent.com"] and q["access_type"] == ["offline"] and "calendar.events" in q["scope"][0]
            r = await c.get(f"/api/connect/callback?state={q['state'][0]}&code=KODE", follow_redirects=False)
            assert r.status_code == 302 and "forbundet=gcal" in r.headers["location"], r.headers["location"]
            assert seen["code"] == "KODE" and seen["code_verifier"] and seen["client_secret"] == "csec" and seen["endpoint"] == C.GOOGLE_TOKEN
            mine = (await c.get("/api/connect", headers=a)).json()
            assert mine[0]["kind"] == "gcal" and mine[0]["tools"] == 1
            # samme state kan ikke bruges igen
            r = await c.get(f"/api/connect/callback?state={q['state'][0]}&code=KODE", follow_redirects=False)
            assert "forbind_fejl=" in r.headers["location"]
    run(scenario())


def _idtok(email):
    import base64, json
    b = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")  # noqa: E731
    return f"{b({'alg': 'none'})}.{b({'email': email})}.x"


def test_connect_google_account_one_login_many_services_and_accounts(users, monkeypatch):  # noqa: F811
    """Ét Google-login → Gmail, Kalender, Drive og Kontakter. To konti kan ligge side om side; nyt login på samme konto giver ingen dubletter."""
    _, a, b = users

    async def fake_secret(db, name):
        return {"google_oauth_client_id": "cid", "google_oauth_client_secret": "csec"}.get(name, "")
    import app.services.appbuilder as AB
    monkeypatch.setattr(AB, "secret", fake_secret)
    who = {"email": "rene@gmail.com"}

    async def fake_exchange(endpoint, data):
        return {"access_token": "AT-" + who["email"], "refresh_token": "RT", "expires_at": 9e12, "id_token": _idtok(who["email"])}

    async def fake_mcp(url, token, method, params=None):
        if "drivemcp" in url and who["email"].startswith("firma"):
            raise ValueError("Drive MCP API er ikke slået til")
        return {"tools": [{"name": "list_x"}]}
    monkeypatch.setattr(C, "exchange", fake_exchange)
    monkeypatch.setattr(C, "mcp", fake_mcp)

    async def login(c):
        from urllib.parse import parse_qs, urlparse
        r = await c.post("/api/connect/start", json={"kind": "google"}, headers=a)
        assert r.status_code == 200, r.text
        q = parse_qs(urlparse(r.json()["auth_url"]).query)
        sc = q["scope"][0].split()
        assert "openid" in sc and "email" in sc and any("gmail.readonly" in x for x in sc) and any("calendar.events" in x for x in sc) and any("drive.readonly" in x for x in sc)
        assert "select_account" in q["prompt"][0]
        return await c.get(f"/api/connect/callback?state={q['state'][0]}&code=K", follow_redirects=False)

    async def scenario():
        async with client() as c:
            cat = (await c.get("/api/connect/catalog", headers=a)).json()
            g = next(i for i in cat["items"] if i["kind"] == "google")
            assert g["ready"] is True and g["bundle"] == ["gmail", "gcal", "gdrive", "gpeople"]
            r = await login(c)
            loc = r.headers["location"]
            assert "forbundet=google" in loc and "konto=rene%40gmail.com" in loc and "mangler" not in loc and loc.endswith("#forbindelser"), loc
            mine = (await c.get("/api/connect", headers=a)).json()
            assert sorted(m["kind"] for m in mine) == ["gcal", "gdrive", "gmail", "gpeople"]
            assert all(m["account"] == "rene@gmail.com" and m["name"].endswith("– rene@gmail.com") for m in mine) and "AT-" not in str(mine)
            await login(c)                                   # samme konto igen → stadig 4
            assert len((await c.get("/api/connect", headers=a)).json()) == 4
            who["email"] = "firma@success.dk"                # konto nr. 2 – Drive svarer ikke
            r = await login(c)
            assert "mangler=Google%20Drive" in r.headers["location"], r.headers["location"]
            mine = (await c.get("/api/connect", headers=a)).json()
            assert len(mine) == 7 and sum(m["account"] == "firma@success.dk" for m in mine) == 3
            assert (await c.get("/api/connect", headers=b)).json() == []
    run(scenario())


def test_connect_github_login_needs_app_then_one_click(users, monkeypatch):  # noqa: F811
    _, a, _ = users
    from app.services import github_app
    client_ = {"v": ("", "")}

    async def fake_oauth_client(db):
        return client_["v"]
    monkeypatch.setattr(github_app, "oauth_client", fake_oauth_client)
    seen = {}

    async def fake_exchange(endpoint, data):
        seen.update(data, endpoint=endpoint)
        return {"access_token": "ghu_x", "refresh_token": "ghr_x", "expires_at": 9e12}

    async def fake_mcp(url, token, method, params=None):
        assert token == "ghu_x" and "githubcopilot" in url
        return {"tools": [{"name": "list_issues"}]}

    async def fake_login(token):
        return "ReneGardos"
    import app.api.routes.connect as R
    monkeypatch.setattr(C, "exchange", fake_exchange)
    monkeypatch.setattr(C, "mcp", fake_mcp)
    monkeypatch.setattr(R, "_github_login", fake_login)

    async def scenario():
        from urllib.parse import parse_qs, urlparse
        async with client() as c:
            r = await c.post("/api/connect/start", json={"kind": "github"}, headers=a)
            assert r.status_code == 409 and "Forbind GitHub" in r.json()["detail"]
            client_["v"] = ("Iv1.abc", "hemmelig")
            r = await c.post("/api/connect/start", json={"kind": "github"}, headers=a)
            u = urlparse(r.json()["auth_url"]); q = parse_qs(u.query)
            assert u.netloc == "github.com" and u.path == "/login/oauth/authorize" and q["client_id"] == ["Iv1.abc"]
            r = await c.get(f"/api/connect/callback?state={q['state'][0]}&code=K", follow_redirects=False)
            assert "forbundet=github" in r.headers["location"], r.headers["location"]
            assert seen["endpoint"] == C.GITHUB_TOKEN and seen["client_secret"] == "hemmelig"
            mine = (await c.get("/api/connect", headers=a)).json()
            assert mine[0]["name"] == "GitHub – ReneGardos" and mine[0]["account"] == "ReneGardos" and "ghu_" not in str(mine)
    run(scenario())


def test_microsoft_direct_login_and_own_app_beats_composio(users, monkeypatch):  # noqa: F811
    """Outlook uden mellemmand: login hos Microsoft → mail og kalender direkte fra Microsoft Graph. Egen app vælges før Composio."""
    _, a, _ = users
    secrets = {"composio_api_key": "ck"}

    async def fake_secret(db, name):
        return secrets.get(name, "")
    import app.services.appbuilder as AB
    monkeypatch.setattr(AB, "secret", fake_secret)

    async def fake_exchange(endpoint, data):
        assert endpoint == C.MS_TOKEN and data["client_secret"] == "ms-hemmelig"
        return {"access_token": "EwB", "refresh_token": "M.R", "expires_at": 9e12, "id_token": _idtok_claims({"preferred_username": "Rene@Outlook.dk"})}
    monkeypatch.setattr(C, "exchange", fake_exchange)

    class Resp:
        def __init__(self, data, status=200):
            self.status_code, self._d = status, data

        def json(self):
            return self._d

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None):
            assert headers["Authorization"] == "Bearer EwB"
            if "/mailFolders/inbox/messages" in url:
                return Resp({"value": [{"id": "m1", "subject": "Faktura", "from": {"emailAddress": {"name": "Ørsted", "address": "x@orsted.dk"}},
                                        "receivedDateTime": "2026-12-07T09:00:00Z", "isRead": False, "bodyPreview": "Betal"}]})
            if "/calendarView" in url:
                return Resp({"value": [{"id": "e1", "subject": "Møde", "start": {"dateTime": "2026-12-08T08:00:00.0000000", "timeZone": "UTC"},
                                        "end": {"dateTime": "2026-12-08T09:00:00.0000000", "timeZone": "UTC"}}]})
            return Resp({}, 404)

    async def fake_http():
        return FakeClient()
    monkeypatch.setattr(C, "_http", fake_http)

    async def scenario():
        from urllib.parse import parse_qs, urlparse
        async with client() as c:
            # uden egen Microsoft-app og med Composio-nøgle → Composio ville blive brugt; uden nogen af delene → 409
            secrets.pop("composio_api_key")
            r = await c.post("/api/connect/start", json={"kind": "microsoft"}, headers=a)
            assert r.status_code == 409 and "Microsoft" in r.json()["detail"]
            secrets.update({"microsoft_oauth_client_id": "ms-id", "microsoft_oauth_client_secret": "ms-hemmelig", "composio_api_key": "ck"})
            cat = (await c.get("/api/connect/catalog", headers=a)).json()
            assert cat["composio_bad"] is False
            ms = next(i for i in cat["items"] if i["kind"] == "microsoft")
            assert ms["ready"] and ms["via"] == "" and cat["own"]["microsoft"] is True          # egen app vinder
            secrets["composio_api_key"] = "bad-afvist"                                         # Composio afviser nøglen (401)
            cat2 = (await c.get("/api/connect/catalog", headers=a)).json()
            assert cat2["composio"] is False and cat2["composio_bad"] is True
            assert next(i for i in cat2["items"] if i["kind"] == "microsoft")["ready"]             # egen app virker stadig
            assert not any(i["ready"] for i in cat2["items"] if i["kind"] in ("notion", "slack", "dropbox"))
            secrets["composio_api_key"] = "ck"
            r = await c.post("/api/connect/start", json={"kind": "microsoft"}, headers=a)
            u = urlparse(r.json()["auth_url"]); q = parse_qs(u.query)
            assert u.netloc == "login.microsoftonline.com" and "Mail.Read" in q["scope"][0] and "offline_access" in q["scope"][0] and q["prompt"] == ["select_account"]
            r = await c.get(f"/api/connect/callback?state={q['state'][0]}&code=K", follow_redirects=False)
            assert "forbundet=microsoft" in r.headers["location"] and "konto=rene%40outlook.dk" in r.headers["location"], r.headers["location"]
            mine = (await c.get("/api/connect", headers=a)).json()
            assert mine[0]["kind"] == "outlook" and mine[0]["account"] == "rene@outlook.dk" and mine[0]["via"] == "" and "EwB" not in str(mine)
            inbox = (await c.get("/api/hub/inbox", headers=a)).json()
            assert [m["subject"] for m in inbox["messages"]] == ["Faktura"] and inbox["messages"][0]["unread"] and inbox["messages"][0]["from_name"] == "Ørsted"
            ag = (await c.get("/api/hub/agenda?days=2", headers=a)).json()
            assert [e["title"] for e in ag["events"]] == ["Møde"]
    run(scenario())


def _idtok_claims(claims):
    import base64, json
    b = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")  # noqa: E731
    return f"{b({'alg': 'none'})}.{b(claims)}.x"
