"""HTTP-test af den personlige hub mod Postgres (CI): samlet indbakke og kalender fra flere konti, en konto der fejler, ekstra IMAP-konto."""
import base64

from app.services import connect as C
from test_tenant_api import client, run, users  # noqa: F401


def test_hub_inbox_agenda_and_extra_imap(users, monkeypatch):  # noqa: F811
    _, a, b = users
    from app.services import mail as M

    async def fake_login(cfg):
        if cfg["password"] != "rigtig":
            raise M.MailError("Forkert adgangskode")

    async def fake_inbox(cfg, limit=20, unread=False, q=""):
        return [{"uid": "5", "from": "ven@icloud.com", "from_name": "Ven", "subject": f"Hej fra {cfg['email']}", "date": "2026-12-07T09:00:00+00:00", "unread": True}]

    async def fake_read(cfg, uid):
        return {"uid": uid, "subject": "Hej", "message": "Tekst", "from": "ven@icloud.com"}
    monkeypatch.setattr(M, "test_login", fake_login)
    monkeypatch.setattr(M, "inbox", fake_inbox)
    monkeypatch.setattr(M, "read", fake_read)
    monkeypatch.setattr(M, "check_host", lambda h: h)

    async def fake_mcp(url, token, method, params=None):
        name = (params or {}).get("name")
        if "gmailmcp" in url and name == "search_threads":
            assert params["arguments"]["query"].startswith("in:inbox")
            return {"structuredContent": {"threads": [{"id": "t1", "subject": "Tilbud", "messages": [{"sender": "Kunde <k@x.dk>", "date": "2026-12-07T11:00:00Z", "labelIds": ["UNREAD"]}]}]}}
        if "calendarmcp" in url and name == "list_events":
            assert "T" in params["arguments"]["startTime"] and "+" not in params["arguments"]["startTime"]
            return {"content": [{"type": "text", "text": '{"events": [{"id": "e1", "summary": "Tandlæge", "start": {"dateTime": "2026-12-08T09:00:00+01:00"}}]}'}]}
        raise ValueError("ukendt")
    monkeypatch.setattr(C, "mcp", fake_mcp)

    async def scenario():
        async with client() as c:
            # ingen konti: tom, men ingen fejl
            r = (await c.get("/api/hub/inbox", headers=a)).json()
            assert r == {"accounts": [], "messages": []}
            # ekstra IMAP-konto: forkert kode gemmes ikke, rigtig gemmes
            bad = await c.post("/api/connect/imap", json={"email": "Rene@icloud.com", "password": "forkert", "provider": "icloud"}, headers=a)
            assert bad.status_code == 400 and "Forkert" in bad.json()["detail"]
            ok = await c.post("/api/connect/imap", json={"email": "Rene@icloud.com", "password": "rigtig", "provider": "icloud"}, headers=a)
            assert ok.status_code == 200 and ok.json()["account"] == "rene@icloud.com" and "rigtig" not in ok.text, ok.text
            mine = (await c.get("/api/connect", headers=a)).json()
            assert mine[0]["kind"] == "imap" and mine[0]["host"] == "imap.mail.me.com" and "rigtig" not in str(mine)
            # Google-konto (gmail + gcal) lægges direkte i lageret
            from app.db.session import SessionLocal
            from app.db.tenant import system_session
            async with system_session(SessionLocal) as db:
                uid = (await c.get("/api/auth/me", headers=a)).json()["id"]
                auth = {"type": "oauth", "access_token": "AT", "expires_at": 9e12}
                for k in ("gmail", "gcal"):
                    await C.upsert(db, uid, {"id": f"{k}-1", "kind": k, "name": f"{k} – rene@gmail.com", "account": "rene@gmail.com",
                                             "url": C.CATALOG[k]["url"], "auth": auth, "tools": [], "status": "ok"})
            r = (await c.get("/api/hub/inbox", headers=a)).json()
            assert [m["subject"] for m in r["messages"]] == ["Tilbud", "Hej fra rene@icloud.com"], r
            assert {x["account"] for x in r["accounts"]} == {"rene@icloud.com", "rene@gmail.com"} and all(not x["error"] for x in r["accounts"])
            src = r["messages"][1]["source"]
            m = (await c.get(f"/api/hub/message?source={src}&uid=5", headers=a)).json()
            assert m["message"] == "Tekst" and m["account"] == "rene@icloud.com"
            ag = (await c.get("/api/hub/agenda?days=2", headers=a)).json()
            assert [e["title"] for e in ag["events"]] == ["Tandlæge"] and ag["calendars"][0]["account"] == "rene@gmail.com"
            # anden bruger ser intet
            assert (await c.get("/api/hub/inbox", headers=b)).json()["messages"] == []
            # en konto der fejler vælter ikke resten
            monkeypatch.setattr(M, "inbox", lambda *a_, **k: (_ for _ in ()).throw(M.MailError("IMAP nede")))
            r = (await c.get("/api/hub/inbox", headers=a)).json()
            assert [m["subject"] for m in r["messages"]] == ["Tilbud"]
            assert next(x for x in r["accounts"] if x["kind"] == "imap")["error"]
    run(scenario())


def test_mail_api_uses_gmail_connection_when_no_main_account(users, monkeypatch):  # noqa: F811
    """Kun Google forbundet (ingen hovedkonto): /api/mail/inbox, /message, /send og /draft virker gennem den fælles mailtjeneste."""
    _, a, b = users
    calls = []

    async def fake_mcp(url, token, method, params=None):
        name, args = (params or {}).get("name"), (params or {}).get("arguments") or {}
        calls.append((name, args))
        if name == "search_threads":
            # Googles rigtige form: emne og uddrag ligger på beskederne, ikke på tråden
            return {"structuredContent": {"threads": [{"id": "t9", "messages": [
                {"id": "m9", "subject": "Faktura 12", "snippet": "Betal senest", "sender": "Ørsted <x@orsted.dk>", "date": "2026-12-12T08:00:00Z", "labelIds": ["UNREAD"]}]}]}}
        if name == "get_thread":
            assert args == {"threadId": "t9", "messageFormat": "PLAIN_TEXT"}, args                 # Google kender ikke "id"
            return {"structuredContent": {"id": "t9", "messages": [{"id": "m9", "subject": "Faktura 12", "sender": "Ørsted <x@orsted.dk>", "plaintextBody": "Betal 499 kr."}]}}
        if name == "create_draft":
            return {"structuredContent": {"id": "d1", "viewUrl": "https://mail.google.com/mail/#drafts/d1"}}
        raise ValueError("ukendt")
    monkeypatch.setattr(C, "mcp", fake_mcp)
    from app.services import email_service as E
    posts, deny = [], {"on": False}

    async def fake_post(url, token, body):
        assert token == "AT"
        posts.append((url, body))
        return (403, {}) if deny["on"] else (200, {"id": "s1", "message": {"id": "s1"}})
    monkeypatch.setattr(E, "http_post", fake_post)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/mail/inbox", headers=a)).status_code == 404            # intet forbundet endnu
            from app.db.session import SessionLocal
            from app.db.tenant import system_session
            uid = (await c.get("/api/auth/me", headers=a)).json()["id"]
            async with system_session(SessionLocal) as db:
                await C.upsert(db, uid, {"id": "gmail-1", "kind": "gmail", "name": "Gmail – rene@gmail.com", "account": "rene@gmail.com",
                                         "url": C.CATALOG["gmail"]["url"], "auth": {"type": "oauth", "access_token": "AT", "expires_at": 9e12},
                                         "tools": [], "status": "ok"})
            lst = (await c.get("/api/mail/inbox?limit=10", headers=a)).json()
            assert lst[0]["uid"] == "gmail-1|t9" and lst[0]["subject"] == "Faktura 12" and lst[0]["snippet"] == "Betal senest" and lst[0]["unread"] and lst[0]["from"] == "x@orsted.dk"
            m = (await c.get("/api/mail/message/gmail-1|t9", headers=a)).json()
            assert m["text"] == "Betal 499 kr." and m["uid"] == "gmail-1|t9" and m["to"] == [] and m["attachments"] == []
            # afsendelse går gennem den fælles mailtjeneste: Gmails eget API med brugerens login, i samme tråd
            r = await c.post("/api/mail/send", json={"to": ["x@orsted.dk"], "cc": ["bogholder@firma.dk"], "text": "Tak, betalt.",
                                                     "reply_to_uid": "gmail-1|t9", "confirm": True}, headers=a)
            assert r.status_code == 200 and r.json()["status"] == "sent" and r.json()["draft"] is False and r.json()["provider"] == "gmail", r.text
            url, body = posts[-1]
            assert url.endswith("/messages/send") and body["threadId"] == "t9"
            raw = base64.urlsafe_b64decode(body["raw"] + "==").decode()
            assert "To: x@orsted.dk" in raw and "Cc: bogholder@firma.dk" in raw and "Subject: Sv: Faktura 12" in raw
            # kladde: Gmails kladder
            r = await c.post("/api/mail/draft", json={"to": ["x@orsted.dk"], "text": "Udkast"}, headers=a)
            assert r.status_code == 200 and r.json()["status"] == "draft" and posts[-1][0].endswith("/drafts"), r.text
            # ældre Google-login uden ret til at sende → ærlig kladde via Googles Gmail-forbindelse
            deny["on"] = True
            r = await c.post("/api/mail/send", json={"to": ["x@orsted.dk"], "text": "Tak, betalt.", "reply_to_uid": "gmail-1|t9", "confirm": True}, headers=a)
            assert r.status_code == 200 and r.json()["draft"] is True and r.json()["url"].endswith("/d1") and "kladde" in r.json()["note"], r.text
            d = next(args for n, args in calls if n == "create_draft")
            assert d["replyToMessageId"] == "m9" and d["subject"] == "Sv: Faktura 12" and d["to"] == ["x@orsted.dk"]
            # uden bekræftelse sendes intet
            assert (await c.post("/api/mail/send", json={"to": ["x@orsted.dk"], "text": "x"}, headers=a)).status_code == 400
            accts = (await c.get("/api/mail/accounts", headers=a)).json()
            assert accts == [{"id": "gmail-1", "address": "rene@gmail.com", "kind": "gmail", "label": "rene@gmail.com (Gmail)",
                              "can_send": True, "can_draft": True, "default": True}], accts
            # anden bruger ser ikke Renés Gmail
            assert (await c.get("/api/mail/inbox", headers=b)).status_code in (403, 404)
    run(scenario())


def test_agenternes_kalender_bruger_brugerens_google_kalender(users, monkeypatch):  # noqa: F811
    """calendar_list / calendar_free_slots læser Google-kalenderen via forbindelsen; calendar_create opretter i den."""
    from sqlalchemy import select
    from app.db.models import User
    from app.db.session import SessionLocal
    from app.db.tenant import system_session, user_session
    import app.tools.builtin  # noqa: F401 – registrerer værktøjerne
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from app.core.config import get_settings
    from app.tools.framework import ToolContext, registry
    _, a, _b = users
    calls = []

    async def fake_mcp(url, token, method, params=None):
        name, args = (params or {}).get("name"), (params or {}).get("arguments") or {}
        calls.append((name, args))
        if name == "list_events":
            return {"structuredContent": {"events": [{"id": "e1", "summary": "Tandlæge", "start": {"dateTime": "2026-12-14T10:00:00+01:00"},
                                                      "end": {"dateTime": "2026-12-14T11:00:00+01:00"}}]}}
        if name == "create_event":
            return {"structuredContent": {"id": "nyt-1", "htmlLink": "https://calendar.google.com/event?eid=nyt-1"}}
        raise ValueError("ukendt")
    monkeypatch.setattr(C, "mcp", fake_mcp)

    async def scenario():
        async with system_session(SessionLocal) as db:
            uid = await db.scalar(select(User.id).where(User.email == "a@jarvis.test"))
            await C.upsert(db, uid, {"id": "gcal-1", "kind": "gcal", "name": "Kalender – rene@gmail.com", "account": "rene@gmail.com",
                                     "url": C.CATALOG["gcal"]["url"], "auth": {"type": "oauth", "access_token": "AT", "expires_at": 9e12},
                                     "tools": [], "status": "ok"})
        async with user_session(SessionLocal, uid) as db:
            ctx = ToolContext(agent="personal", db=db)
            lst = await registry.tools["calendar_list"].handler(ctx, {"start": "2026-12-14T00:00:00+01:00", "days": 1})
            assert [e["title"] for e in lst] == ["Tandlæge"] and lst[0]["calendar"] == "rene@gmail.com"
            free = await registry.tools["calendar_free_slots"].handler(ctx, {"date": "2026-12-14", "min_minutes": 60, "from_hour": 0, "to_hour": 23})
            busy0, busy1 = datetime.fromisoformat("2026-12-14T10:00:00+01:00"), datetime.fromisoformat("2026-12-14T11:00:00+01:00")
            spans = [(datetime.fromisoformat(x["start"]), datetime.fromisoformat(x["end"])) for x in free]
            assert spans and not any(s0 < busy1 and e0 > busy0 for s0, e0 in spans), free                   # tandlægen er optaget
            made = await registry.tools["calendar_create"].handler(ctx, {"title": "Møde med Hansen", "start": "2026-12-15T09:00:00+01:00"})
            assert made["id"] == "nyt-1" and made["calendar"] == "rene@gmail.com" and made["url"].endswith("nyt-1")
            args = next(a_ for n, a_ in calls if n == "create_event")
            tz = get_settings().timezone
            local = datetime.fromisoformat("2026-12-15T09:00:00+01:00").astimezone(ZoneInfo(tz)).replace(tzinfo=None)
            assert args["summary"] == "Møde med Hansen" and args["timeZone"] == tz and args["startTime"] == local.isoformat(), args
            assert datetime.fromisoformat(args["endTime"]) - datetime.fromisoformat(args["startTime"]) == (busy1 - busy0)   # 1 time
    run(scenario())
