"""Personlig hub: én indbakke og én kalender på tværs af alle brugerens konti.

Kilder:
- Mail: hovedkontoen (IMAP, `mail_accounts`), ekstra IMAP-konti (forbindelser af typen "imap") og Google-konti
  (Gmail via Googles MCP-server, værktøjet `search_threads`).
- Kalender: CalDAV-kalenderen (`calendar_events`) og Google-kalendere (Googles MCP-server, `list_events`).

Hver kilde hentes for sig med en tidsgrænse; en kilde, der fejler, giver en fejllinje i stedet for at vælte resten.
Rene funktioner (normalisering, fletning) testes uden netværk.
"""
from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timedelta, timezone
from email.utils import parseaddr, parsedate_to_datetime
from zoneinfo import ZoneInfo

from app.core.config import get_settings
from app.services import connect as C

SOURCE_TIMEOUT = 25
MAX_ITEMS = 60


# ---------------------------------------------------------------- rene funktioner
def mcp_json(res: dict) -> dict:
    """MCP-værktøjssvar → dict (struktureret indhold foretrækkes, ellers JSON i første tekstdel)."""
    if isinstance(res.get("structuredContent"), dict):
        return res["structuredContent"]
    for c in res.get("content") or []:
        if c.get("type") == "text":
            try:
                j = json.loads(c.get("text") or "")
                if isinstance(j, dict):
                    return j
                if isinstance(j, list):
                    return {"items": j}
            except ValueError:
                continue
    return {}


def _first_list(d: dict, *keys: str) -> list:
    for k in keys:
        v = d.get(k)
        if isinstance(v, list):
            return v
    for v in d.values():
        if isinstance(v, list) and v and isinstance(v[0], dict):
            return v
    return []


def _iso(v) -> str | None:
    """Dato i mange former (ISO, RFC 2822, epoch ms/s) → ISO 8601 med tidszone, ellers None."""
    if v in (None, ""):
        return None
    try:
        if isinstance(v, (int, float)) or (isinstance(v, str) and v.isdigit()):
            n = float(v)
            return datetime.fromtimestamp(n / 1000 if n > 1e11 else n, tz=timezone.utc).isoformat()
        s = str(v)
        try:
            d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        except ValueError:
            d = parsedate_to_datetime(s)
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).isoformat()
    except Exception:  # noqa: BLE001
        return None


def gmail_threads(data: dict, account: str, source: str) -> list[dict]:
    """Gmail `search_threads` → samme form som IMAP-indbakken (+ konto og kilde)."""
    out = []
    for t in _first_list(data, "threads", "items"):
        if not isinstance(t, dict) or not t.get("id"):
            continue
        msgs = [m for m in t.get("messages") or [] if isinstance(m, dict)]
        last = msgs[-1] if msgs else {}
        sender = last.get("sender") or last.get("from") or t.get("sender") or ""
        if isinstance(sender, dict):
            name, addr = sender.get("displayName") or sender.get("name") or "", sender.get("email") or sender.get("emailAddress") or ""
        else:
            name, addr = parseaddr(str(sender))
        labels = set()
        for m in msgs:
            labels.update(m.get("labelIds") or [])
        labels.update(t.get("labelIds") or [])
        out.append({"uid": str(t["id"]), "source": source, "account": account, "kind": "gmail",
                    "from_name": name, "from": addr,
                    # Googles Thread har emne og uddrag på hver besked, ikke på tråden
                    "subject": str(t.get("subject") or next((m.get("subject") for m in msgs if m.get("subject")), "") or "(intet emne)")[:300],
                    "snippet": re.sub(r"\s+", " ", str(t.get("snippet") or last.get("snippet") or ""))[:240],
                    "date": _iso(last.get("date") or t.get("date") or last.get("internalDate")),
                    "unread": "UNREAD" in labels, "url": t.get("viewUrl") or last.get("viewUrl") or "",
                    "count": int(t.get("messageCount") or len(msgs) or 1)})
    return out


def gcal_events(data: dict, account: str, source: str) -> list[dict]:
    """Google Calendar `list_events` → samme form som CalDAV-aftalerne."""
    out = []
    for e in _first_list(data, "events", "items"):
        if not isinstance(e, dict) or e.get("status") == "cancelled":
            continue
        s, en = e.get("start") or {}, e.get("end") or {}
        all_day = bool(s.get("date")) and not s.get("dateTime")
        start = _iso(s.get("dateTime")) if not all_day else s.get("date")
        if not start:
            continue
        out.append({"id": str(e.get("id") or ""), "source": source, "account": account, "kind": "gcal",
                    "title": str(e.get("summary") or "(uden titel)")[:200], "start": start,
                    "end": (_iso(en.get("dateTime")) if not all_day else en.get("date")) or None, "all_day": all_day,
                    "location": str(e.get("location") or "")[:200], "url": e.get("htmlLink") or ""})
    return out


def _local_iso(v, tzname: str | None = None) -> str | None:
    """Microsoft Graph-tid ("2026-12-08T08:00:00.0000000" + timeZone "UTC") → ISO med tidszone."""
    if not v:
        return None
    s = re.sub(r"(\.\d{6})\d+", r"\1", str(v))
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    if not d.tzinfo:
        try:
            d = d.replace(tzinfo=ZoneInfo(tzname) if tzname and tzname not in ("UTC", "tzone://Microsoft/Utc") else timezone.utc)
        except Exception:  # noqa: BLE001 – Windows-zonenavne o.l.
            d = d.replace(tzinfo=timezone.utc)
    return d.isoformat()


def _sort_key(x: dict) -> str:
    return str(x.get("date") or x.get("start") or "")


def merge_mail(lists: list[list[dict]], limit: int = 30) -> list[dict]:
    """Flet indbakker: nyeste først, uden dubletter (samme Message-ID eller samme kilde+uid)."""
    seen, out = set(), []
    for item in sorted((m for lst in lists for m in lst), key=_sort_key, reverse=True):
        key = item.get("message_id") or f"{item.get('source')}:{item.get('uid')}"
        if key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out[:limit]


def merge_events(lists: list[list[dict]]) -> list[dict]:
    """Flet kalendere: tidligste først, uden dubletter (samme titel og starttid fra to kalendere vises én gang)."""
    seen, out = set(), []
    for e in sorted((e for lst in lists for e in lst), key=lambda e: str(e.get("start") or "")):
        key = (str(e.get("title", "")).strip().lower(), str(e.get("start", ""))[:16])
        if key in seen:
            continue
        seen.add(key)
        out.append(e)
    return out[:MAX_ITEMS]


def gmail_query(unread: bool, q: str) -> str:
    """Gmail-søgning til indbakken. Brugerens tekst renses for tegn, der kan ændre søgningen."""
    safe = re.sub(r"[\"(){}]", " ", q or "").strip()[:80]
    return " ".join(x for x in ["in:inbox", "is:unread" if unread else "", safe] if x)


def local_window(start: datetime, days: int) -> tuple[str, str, str]:
    """Start/slut uden tidszone (som Googles list_events vil have det) + tidszonens navn."""
    tzname = get_settings().timezone
    tz = ZoneInfo(tzname)
    s = start.astimezone(tz).replace(tzinfo=None, microsecond=0)
    return s.isoformat(), (s + timedelta(days=days)).isoformat(), tzname


# ---------------------------------------------------------------- kilder
async def _timed(name: str, coro):
    try:
        return name, await asyncio.wait_for(coro, SOURCE_TIMEOUT), ""
    except asyncio.TimeoutError:
        return name, [], "svarede ikke i tide"
    except Exception as e:  # noqa: BLE001
        return name, [], (str(getattr(e, "detail", "") or e) or type(e).__name__)[:160]


async def _composio_key() -> str:
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    from app.services import composio as CP
    from app.services.appbuilder import secret
    async with system_session(SessionLocal) as db:
        return await secret(db, CP.SECRET)


async def _graph_get(user_id: int, conn: dict):
    """GET mod Microsoft Graph med brugerens egen adgang (direkte – ingen mellemmand) eller via Composio."""
    if conn.get("via") == "composio":
        from app.services import composio as CP
        return CP.getter(await _composio_key(), conn["cid"])

    async def get(url: str) -> dict:
        from app.db.session import SessionLocal
        from app.db.tenant import system_session
        async with system_session(SessionLocal) as db:
            token = await C.fresh_token(db, user_id, conn)
        async with await C._http() as client:
            r = await client.get(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
        if r.status_code in (401, 403):
            raise ValueError("Microsoft afviste adgangen – log ind igen under Forbindelser")
        if r.status_code >= 400:
            raise ValueError(f"Microsoft svarede {r.status_code}")
        return r.json()
    return get


async def _conns(user_id: int) -> list[dict]:
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    async with system_session(SessionLocal) as db:
        return await C.load(db, user_id)


async def _mcp_call(user_id: int, conn: dict, tool: str, args: dict) -> dict:
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    async with system_session(SessionLocal) as db:
        token = await C.fresh_token(db, user_id, conn)
    res = await C.mcp(conn["url"], token, "tools/call", {"name": tool, "arguments": args})
    if res.get("isError"):
        raise ValueError(C.result_text(res)[:160] or "Fejl fra tjenesten")
    return mcp_json(res)


def imap_cfg(conn: dict) -> dict:
    a = conn.get("auth") or {}
    return dict(a.get("cfg") or {})


async def inbox(db, user_id: int, *, limit: int = 30, unread: bool = False, q: str = "") -> dict:
    """Samlet indbakke. db = brugerens egen session (hovedkontoen ligger i `mail_accounts`)."""
    from app.services import mail as M
    jobs, accounts = [], []
    primary = await M.account_cfg(db)
    if primary:
        acct = primary.get("email", "")
        accounts.append({"source": "main", "account": acct, "kind": "imap"})

        async def main_box():
            rows = await M.inbox(primary, min(limit, 30), unread, q)
            return [{**r, "source": "main", "account": acct, "kind": "imap"} for r in rows]
        jobs.append(_timed("main", main_box()))
    cp_key = None
    for c in await _conns(user_id):
        if c.get("status") not in (None, "ok"):
            continue
        if c.get("kind") == "outlook":
            from app.services import composio as CP
            accounts.append({"source": c["id"], "account": c.get("account", "") or c.get("name", ""), "kind": "outlook"})

            async def ol(c=c):
                return await CP.outlook_inbox(await _graph_get(user_id, c), c, limit=limit, unread=unread, q=q)
            jobs.append(_timed(c["id"], ol()))
            continue
        if c.get("via") == "composio" and c.get("kind") == "gmail":
            from app.services import composio as CP
            if cp_key is None:
                cp_key = await _composio_key()
            accounts.append({"source": c["id"], "account": c.get("account", "") or c.get("name", ""), "kind": c["kind"]})
            jobs.append(_timed(c["id"], CP.gmail_inbox(cp_key, c, limit=limit, unread=unread, q=q)))
            continue
        if c.get("kind") == "imap":
            cfg = imap_cfg(c)
            accounts.append({"source": c["id"], "account": c.get("account", ""), "kind": "imap"})

            async def box(cfg=cfg, c=c):
                rows = await M.inbox(cfg, min(limit, 30), unread, q)
                return [{**r, "source": c["id"], "account": c.get("account", ""), "kind": "imap"} for r in rows]
            jobs.append(_timed(c["id"], box()))
        elif c.get("kind") == "gmail":
            accounts.append({"source": c["id"], "account": c.get("account", "") or c.get("name", "Gmail"), "kind": "gmail"})

            async def gm(c=c):
                data = await _mcp_call(user_id, c, "search_threads", {"query": gmail_query(unread, q), "pageSize": min(limit, 50)})
                return gmail_threads(data, c.get("account", "") or c.get("name", "Gmail"), c["id"])
            jobs.append(_timed(c["id"], gm()))
    results = await asyncio.gather(*jobs) if jobs else []
    errors = {name: err for name, _, err in results if err}
    for a in accounts:
        a["error"] = errors.get(a["source"], "")
    return {"accounts": accounts, "messages": merge_mail([r for _, r, _ in results], limit)}


async def read(db, user_id: int, source: str, uid: str) -> dict:
    """Læs én mail fra en bestemt kilde."""
    from app.services import mail as M
    if source == "main":
        cfg = await M.account_cfg(db)
        if not cfg:
            raise ValueError("Ingen mailkonto forbundet")
        return {**await M.read(cfg, uid), "source": "main", "account": cfg.get("email", "")}
    conn = next((c for c in await _conns(user_id) if c["id"] == source), None)
    if not conn:
        raise ValueError("Kontoen findes ikke længere")
    if conn.get("kind") == "imap":
        return {**await M.read(imap_cfg(conn), uid), "source": source, "account": conn.get("account", "")}
    if conn.get("kind") == "outlook":
        from app.services import composio as CP
        return await CP.outlook_read(await _graph_get(user_id, conn), conn, uid)
    if conn.get("via") == "composio" and conn.get("kind") == "gmail":
        from app.services import composio as CP
        return await CP.gmail_read(await _composio_key(), conn, uid)
    if conn.get("kind") == "gmail":
        data = await _mcp_call(user_id, conn, "get_thread", {"threadId": uid, "messageFormat": "PLAIN_TEXT"})
        msgs = _first_list(data, "messages")
        last = msgs[-1] if msgs else data
        body = ""
        for k in ("plaintextBody", "textBody", "body", "text", "snippet"):
            v = last.get(k) if isinstance(last, dict) else None
            if isinstance(v, str) and v.strip():
                body = v
                break
        if not body:
            body = json.dumps(data, ensure_ascii=False)[:4000]
        sender = (last.get("sender") or last.get("from") or "") if isinstance(last, dict) else ""
        name, addr = parseaddr(sender if isinstance(sender, str) else "")
        mid = str(last.get("id") or last.get("messageId") or "") if isinstance(last, dict) else ""
        return {"uid": uid, "source": source, "account": conn.get("account", ""), "kind": "gmail", "subject": data.get("subject") or next((m.get("subject") for m in msgs if isinstance(m, dict) and m.get("subject")), "") or "",
                "gmail_message_id": mid,
                "from_name": name, "from": addr, "date": _iso(last.get("date")) if isinstance(last, dict) else None,
                "message": body[:20000], "text": body[:20000], "url": data.get("viewUrl") or ""}
    raise ValueError("Denne konto kan ikke læses som mail")


async def draft_or_send(db, user_id: int, *, to: list[str], subject: str, text: str, reply_source: str = "", reply_uid: str = "",
                        attachments: list[dict] | None = None) -> dict:
    """Svar/ny mail uden hovedkonto: IMAP-forbindelse → sendes; Gmail via Googles egen forbindelse → kladde i Gmail
    (Googles Gmail-forbindelse kan ikke sende – brugeren trykker send i Gmail). Returnerer {ok, draft, url, subject}."""
    from app.services import mail as M
    conns = [c for c in await _conns(user_id) if c.get("status") in (None, "ok")]
    conn = next((c for c in conns if c["id"] == reply_source), None) if reply_source else None
    if conn is None:
        conn = next((c for c in conns if c.get("kind") == "imap"), None) or next(
            (c for c in conns if c.get("kind") == "gmail" and c.get("via") != "composio"), None)
    if conn is None:
        raise LookupError("Ingen mailkonto forbundet")
    if conn.get("kind") == "imap":
        cfg = imap_cfg(conn)
        in_reply_to = refs = ""
        if reply_uid and conn["id"] == reply_source:
            orig = await M.read(cfg, reply_uid)
            in_reply_to, refs = orig["message_id"], orig["references"]
            subject = subject or M.reply_subject(orig["subject"])
        msg = M.build_message(sender=cfg["email"], display_name=cfg.get("display_name", ""), to=to, subject=subject, text=text,
                              in_reply_to=in_reply_to, references=refs, attachments=attachments or [])
        await M.send(cfg, msg)
        return {"ok": True, "draft": False, "subject": subject, "url": ""}
    if conn.get("kind") != "gmail":
        raise ValueError("Denne konto kan ikke sende mail")
    args: dict = {"to": to, "subject": subject, "body": text}
    if reply_uid and conn["id"] == reply_source:
        orig = await read(db, user_id, reply_source, reply_uid)
        if orig.get("gmail_message_id"):
            args["replyToMessageId"] = orig["gmail_message_id"]
        args["subject"] = subject or M.reply_subject(orig.get("subject") or "")
    files = [{"filename": str(a.get("filename") or "bilag")[:100], "mimeType": str(a.get("mime") or "application/pdf"),
              "content": str(a.get("content_b64") or "")} for a in (attachments or [])[:5] if a.get("content_b64")]
    if files:
        args["attachments"] = files
    data = await _mcp_call(user_id, conn, "create_draft", args)
    return {"ok": True, "draft": True, "subject": args["subject"], "url": str(data.get("viewUrl") or "")}


async def create_calendar_event(db, user_id: int, *, title: str, start: datetime, end: datetime, description: str = "",
                                location: str = "") -> dict | None:
    """Opret en aftale i brugerens egen Google-kalender (Googles Calendar-forbindelse). None, hvis brugeren ikke har en."""
    conn = next((c for c in await _conns(user_id) if c.get("kind") == "gcal" and c.get("via") != "composio"
                 and c.get("status") in (None, "ok")), None)
    if conn is None:
        return None
    tzname = get_settings().timezone
    tz = ZoneInfo(tzname)
    loc = lambda d: (d if d.tzinfo else d.replace(tzinfo=tz)).astimezone(tz).replace(tzinfo=None, microsecond=0).isoformat()  # noqa: E731
    args = {"summary": title[:300], "startTime": loc(start), "endTime": loc(end), "timeZone": tzname}
    if description:
        args["description"] = description[:4000]
    if location:
        args["location"] = location[:300]
    data = await _mcp_call(user_id, conn, "create_event", args)
    return {"id": str(data.get("id") or data.get("eventId") or ""), "calendar": conn.get("account", "") or "Google Kalender",
            "url": str(data.get("htmlLink") or data.get("viewUrl") or "")}


async def agenda(db, user_id: int, *, start: datetime | None = None, days: int = 2) -> dict:
    """Samlet kalender fra start (default: i dag kl. 0) og `days` dage frem."""
    from app.services import calendar as cal
    tz = ZoneInfo(get_settings().timezone)
    start = start or datetime.now(tz).replace(hour=0, minute=0, second=0, microsecond=0)
    if not start.tzinfo:
        start = start.replace(tzinfo=tz)
    days = max(1, min(days, 31))
    jobs, cals = [], []

    async def local():
        rows = await cal.events_between(db, start, start + timedelta(days=days))
        return [{"id": str(e.id), "source": "caldav", "account": e.calendar or "Kalender", "kind": "caldav", "title": e.title,
                 "start": e.start.isoformat() if hasattr(e.start, "isoformat") else e.start,
                 "end": e.end.isoformat() if getattr(e, "end", None) and hasattr(e.end, "isoformat") else None,
                 "all_day": bool(e.all_day), "location": e.location or ""} for e in rows]
    jobs.append(_timed("caldav", local()))
    s, en, tzname = local_window(start, days)
    cp_key = None
    for c in await _conns(user_id):
        if c.get("status") not in (None, "ok"):
            continue
        if c.get("kind") == "outlook":
            from app.services import composio as CP
            cals.append({"source": c["id"], "account": c.get("account", "") or c.get("name", ""), "kind": "outlook"})

            async def oe(c=c):
                return await CP.outlook_events(await _graph_get(user_id, c), c, s, en, tzname)
            jobs.append(_timed(c["id"], oe()))
            continue
        if c.get("via") == "composio" and c.get("kind") == "gcal":
            from app.services import composio as CP
            if cp_key is None:
                cp_key = await _composio_key()
            cals.append({"source": c["id"], "account": c.get("account", "") or c.get("name", ""), "kind": "gcal"})
            jobs.append(_timed(c["id"], CP.gcal_events(cp_key, c, s, en, tzname)))
            continue
        if c.get("kind") != "gcal":
            continue
        cals.append({"source": c["id"], "account": c.get("account", "") or c.get("name", "Google Kalender"), "kind": "gcal"})

        async def gc(c=c):
            data = await _mcp_call(user_id, c, "list_events", {"startTime": s, "endTime": en, "timeZone": tzname, "orderBy": "startTime", "pageSize": 100})
            return gcal_events(data, c.get("account", "") or c.get("name", "Google Kalender"), c["id"])
        jobs.append(_timed(c["id"], gc()))
    results = await asyncio.gather(*jobs)
    errors = {name: err for name, _, err in results if err}
    for x in cals:
        x["error"] = errors.get(x["source"], "")
    return {"calendars": cals, "events": merge_events([r for _, r, _ in results]), "caldav_error": errors.get("caldav", "")}
