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
            assert r.status_code == 302 and "forbind_fejl=" in r.headers["location"] and r.headers["location"].endswith("#forbind")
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
