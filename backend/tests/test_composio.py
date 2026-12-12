"""Composio: ét tryk → log ind hos Google/Microsoft/GitHub → forbundet. Rene funktioner + hele forløbet mod en efterlignet Composio."""
import base64
from urllib.parse import parse_qs, urlparse

from app.services import composio as CP
from app.services import connect as C  # noqa: F401
from test_tenant_api import client, run, users  # noqa: F401


def test_parsing_and_read_rules():
    m = {"id": "m1", "threadId": "t1", "snippet": "Hej &amp; tak", "labelIds": ["UNREAD"], "internalDate": "1765180800000",
         "payload": {"headers": [{"name": "From", "value": "Kunde A/S <k@x.dk>"}, {"name": "Subject", "value": "Tilbud"}],
                     "parts": [{"mimeType": "text/plain", "body": {"data": base64.urlsafe_b64encode("Hej René".encode()).decode().rstrip("=")}}]}}
    g = CP.gmail_message(m, "rene@gmail.com", "src")
    assert g["from"] == "k@x.dk" and g["from_name"] == "Kunde A/S" and g["unread"] and g["snippet"] == "Hej & tak" and g["subject"] == "Tilbud"
    assert CP.gmail_text(m) == "Hej René"
    assert CP.strip_html("<style>x</style><p>Hej<br>René</p>") == "Hej\nRené"
    e = CP.graph_event({"id": "e", "subject": "Tandlæge", "start": {"dateTime": "2026-12-08T08:30:00.0000000", "timeZone": "UTC"},
                        "end": {"dateTime": "2026-12-08T09:30:00.0000000", "timeZone": "UTC"}, "location": {"displayName": "Vejle"}}, "a", "s")
    assert e["start"] == "2026-12-08T08:30:00+00:00" and e["location"] == "Vejle"
    assert CP.graph_event({"isCancelled": True, "start": {"dateTime": "2026-12-08T08:30:00"}}, "a", "s") is None
    assert CP.is_read_slug("GITHUB_LIST_ISSUES") and not CP.is_read_slug("GITHUB_CREATE_ISSUE") and not CP.is_read_slug("SLACK_SEND_MESSAGE")
    c = CP.conn_from("gmail", "ca_1", "rene@gmail.com", 1)
    assert c["via"] == "composio" and c["name"] == "Gmail – rene@gmail.com" and "token" not in str(c["auth"])


class FakeComposio:
    """Efterligner Composios API: auth-configs, login-links, konti, proxy (Gmail/Calendar/Graph) og sletning."""
    def __init__(self):
        self.accounts, self.deleted, self.calls = {}, [], []

    async def api(self, key, method, path, *, json=None, params=None):
        assert key == "ck_test"
        self.calls.append((method, path))
        if path == "/auth_configs" and method == "GET":
            return {"items": [{"id": "ac_gmail", "toolkit": {"slug": "gmail"}}] if params["toolkit_slug"] == "gmail" else []}
        if path == "/auth_configs" and method == "POST":
            return {"auth_config": {"id": "ac_" + json["toolkit"]["slug"]}}
        if path == "/connected_accounts/link":
            cid = f"ca_{len(self.accounts) + 1}"
            self.accounts[cid] = {"id": cid, "user_id": json["user_id"], "status": "ACTIVE", "toolkit": {"slug": json["auth_config_id"][3:]}, "cb": json["callback_url"]}
            return {"redirect_url": f"https://connect.composio.dev/link/{cid}", "connected_account_id": cid}
        if path.startswith("/connected_accounts/") and method == "GET":
            return self.accounts[path.rsplit("/", 1)[1]]
        if path.startswith("/connected_accounts/") and method == "DELETE":
            self.deleted.append(path.rsplit("/", 1)[1]); return {}
        if path == "/tools/execute/proxy":
            u = json["endpoint"]
            if u.endswith("/users/me/profile"):
                return {"status": 200, "data": {"emailAddress": "Rene@Gmail.com"}}
            if "/calendars/primary/events" in u:
                q = parse_qs(urlparse(u).query)
                assert q["singleEvents"] == ["true"] and "+01:00" in q["timeMin"][0]
                return {"status": 200, "data": {"items": [{"id": "e1", "summary": "Tandlæge", "start": {"dateTime": "2026-12-08T09:00:00+01:00"}}]}}
            if u.endswith("/calendars/primary"):
                return {"status": 200, "data": {"id": "rene@gmail.com"}}
            if "/users/me/messages?" in u:
                assert "in%3Ainbox" in u
                return {"status": 200, "data": {"messages": [{"id": "m1"}, {"id": "m2"}]}}
            if "/users/me/messages/" in u:
                mid = u.split("/messages/")[1].split("?")[0]
                return {"status": 200, "data": {"id": mid, "threadId": mid, "labelIds": ["UNREAD"] if mid == "m1" else [], "internalDate": "1765180800000" if mid == "m1" else "1765094400000",
                                                "payload": {"headers": [{"name": "From", "value": "Kunde <k@x.dk>"}, {"name": "Subject", "value": f"Mail {mid}"}]}}}
            return {"status": 404, "data": {"error": {"message": "ukendt"}}}
        raise AssertionError(f"uventet kald {method} {path}")


def test_google_one_click_via_composio_then_inbox_and_agenda(users, monkeypatch):  # noqa: F811
    _, a, b = users
    fake = FakeComposio()
    monkeypatch.setattr(CP, "api", fake.api)
    CP._auth_cache.clear()

    async def fake_secret(db, name):
        return {"composio_api_key": "ck_test"}.get(name, "")
    import app.services.appbuilder as AB
    monkeypatch.setattr(AB, "secret", fake_secret)

    async def scenario():
        async with client() as c:
            cat = (await c.get("/api/connect/catalog", headers=a)).json()
            assert cat["composio"] is True
            kinds = {i["kind"]: i for i in cat["items"]}
            assert kinds["google"]["ready"] and kinds["google"]["via"] == "composio" and kinds["microsoft"]["ready"] and kinds["github"]["ready"]
            # 1) Tryk "Tilføj Google-konto" → Composio-link (ingen Google Cloud-opsætning)
            r = await c.post("/api/connect/start", json={"kind": "google"}, headers=a)
            assert r.status_code == 200 and r.json()["auth_url"].startswith("https://connect.composio.dev/link/"), r.text
            cid1 = r.json()["auth_url"].rsplit("/", 1)[1]
            cb = fake.accounts[cid1]["cb"]
            assert "/api/connect/composio/callback?st=" in cb and fake.accounts[cid1]["user_id"].startswith("jarvis-")
            # 2) Tilbage fra Google (Gmail) → videre til Kalender-login
            r = await c.get(urlparse(cb).path + "?" + urlparse(cb).query + f"&status=success&connected_account_id={cid1}", follow_redirects=False)
            assert r.status_code == 302 and r.headers["location"].startswith("https://connect.composio.dev/link/"), r.headers["location"]
            cid2 = r.headers["location"].rsplit("/", 1)[1]
            cb2 = fake.accounts[cid2]["cb"]
            r = await c.get(urlparse(cb2).path + "?" + urlparse(cb2).query + f"&status=success&connected_account_id={cid2}", follow_redirects=False)
            loc = r.headers["location"]
            assert "forbundet=google" in loc and "konto=rene%40gmail.com" in loc and loc.endswith("#forbindelser"), loc
            mine = (await c.get("/api/connect", headers=a)).json()
            assert sorted(m["kind"] for m in mine) == ["gcal", "gmail"] and all(m["account"] == "rene@gmail.com" and m["via"] == "composio" for m in mine)
            assert "ca_" not in str([m.get("auth") for m in mine])
            # 3) Samme link kan ikke bruges igen
            r = await c.get(urlparse(cb2).path + "?" + urlparse(cb2).query + f"&status=success&connected_account_id={cid2}", follow_redirects=False)
            assert "forbind_fejl" in r.headers["location"]
            # 4) Indbakke og kalender gennem Composio
            inbox = (await c.get("/api/hub/inbox", headers=a)).json()
            assert [m["subject"] for m in inbox["messages"]] == ["Mail m1", "Mail m2"] and inbox["messages"][0]["unread"] and inbox["messages"][0]["account"] == "rene@gmail.com"
            ag = (await c.get("/api/hub/agenda?days=2", headers=a)).json()
            assert [e["title"] for e in ag["events"]] == ["Tandlæge"]
            assert (await c.get("/api/hub/inbox", headers=b)).json()["messages"] == []
            # 5) En andens Composio-konto kan ikke bindes til mig
            r = await c.post("/api/connect/start", json={"kind": "microsoft"}, headers=a)
            cid3 = r.json()["auth_url"].rsplit("/", 1)[1]
            fake.accounts[cid3]["user_id"] = "jarvis-9999"
            cb3 = fake.accounts[cid3]["cb"]
            r = await c.get(urlparse(cb3).path + "?" + urlparse(cb3).query + f"&status=success&connected_account_id={cid3}", follow_redirects=False)
            assert "forbind_fejl" in r.headers["location"] and len((await c.get("/api/connect", headers=a)).json()) == 2
            # 6) Fjern → også slettet hos Composio
            gm = next(m for m in mine if m["kind"] == "gmail")
            assert (await c.delete(f"/api/connect/{gm['id']}", headers=a)).status_code == 200
            assert cid1 in fake.deleted
    run(scenario())


def test_afvist_noegle_huskes_og_netvaerksfejl_skjuler_ikke(monkeypatch):
    """Composio afviser nøglen (401) → key_ok er falsk og huskes; kan Composio ikke nås → nøglen regnes for god."""
    import asyncio
    calls = []

    async def rejected(key, method, path, *, json=None, params=None):
        calls.append(path)
        raise CP.ComposioError("Composio afviste nøglen – tjek composio_api_key")

    async def offline(key, method, path, *, json=None, params=None):
        raise OSError("netværk nede")
    CP._key_cache.clear()
    monkeypatch.setattr(CP, "api", rejected)
    assert asyncio.run(CP._real_key_ok("ck_doed")) is False
    assert asyncio.run(CP._real_key_ok("ck_doed")) is False and len(calls) == 1          # husket – ingen nyt kald
    monkeypatch.setattr(CP, "api", offline)
    assert asyncio.run(CP._real_key_ok("ck_anden")) is True
    assert asyncio.run(CP._real_key_ok("")) is False
