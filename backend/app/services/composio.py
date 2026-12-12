"""Composio: "tryk → log ind på tjenestens egen side → forbundet" uden egen app hos Google/Microsoft/GitHub.

Composio har godkendte OAuth-apps hos udbyderne og holder adgangen (tokens) for os. Jarvis gemmer kun Composios
konto-id; mail og kalender hentes gennem Composios proxy (absolutte adresser til Gmail/Google Calendar/Microsoft
Graph), og andre handlinger gennem Composios værktøjer.

Ejeren lægger én nøgle (`composio_api_key`) under Nøgler. Hver Jarvis-bruger er en egen Composio-bruger
("jarvis-<id>"), så brugere aldrig ser hinandens konti.

API: https://backend.composio.dev/api/v3.1 med headeren x-api-key.
"""
from __future__ import annotations

import base64
import re
import time
from html import unescape
from urllib.parse import quote, urlencode

API = "https://backend.composio.dev/api/v3.1"
SECRET = "composio_api_key"

# Hvad brugeren ser → Composio-toolkits. Én knap kan give flere tjenester (flere samtykkesider efter hinanden).
PROVIDERS: dict[str, dict] = {
    "google": {"name": "Google-konto", "toolkits": [("gmail", "gmail"), ("googlecalendar", "gcal")],
               "about": "Gmail og Kalender – log ind hos Google"},
    "microsoft": {"name": "Outlook / Microsoft", "toolkits": [("outlook", "outlook")],
                  "about": "Outlook-mail og -kalender – log ind hos Microsoft"},
    "github": {"name": "GitHub", "toolkits": [("github", "github")], "about": "Issues, pull requests og kode – log ind hos GitHub"},
    "notion": {"name": "Notion", "toolkits": [("notion", "notion")], "about": "Sider og databaser"},
    "slack": {"name": "Slack", "toolkits": [("slack", "slack")], "about": "Kanaler og beskeder"},
    "dropbox": {"name": "Dropbox", "toolkits": [("dropbox", "dropbox")], "about": "Filer"},
}
KIND_NAMES = {"gmail": "Gmail", "gcal": "Google Kalender", "outlook": "Outlook", "github": "GitHub", "notion": "Notion",
              "slack": "Slack", "dropbox": "Dropbox"}

_auth_cache: dict[str, str] = {}
_key_cache: dict[str, tuple[float, bool]] = {}    # nøglens fingeraftryk → (tidspunkt, virker)
KEY_TTL = 600.0
_schema_cache: dict[str, dict] = {}


class ComposioError(Exception):
    pass


def user_key(user_id: int) -> str:
    return f"jarvis-{int(user_id)}"


async def _http():
    import httpx
    return httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=8.0), follow_redirects=False)


def _fp(key: str) -> str:
    import hashlib
    return hashlib.sha256(key.encode()).hexdigest()[:16]


async def key_ok(key: str) -> bool:
    """Virker nøglen? Ét billigt kald, husket i 10 min. Afviser Composio den (401/403), tilbydes Composio-tjenesterne ikke.
    Kan Composio ikke nås, regnes nøglen for god (ingen grund til at skjule tjenester ved et kort netværksudfald)."""
    if not key:
        return False
    fp, now = _fp(key), time.time()
    hit = _key_cache.get(fp)
    if hit and now - hit[0] < KEY_TTL:
        return hit[1]
    try:
        await api(key, "GET", "/auth_configs", params={"toolkit_slug": "gmail", "is_composio_managed": True, "limit": 1})
        ok = True
    except ComposioError as e:
        ok = "afviste nøglen" not in str(e)
    except Exception:
        ok = True
    _key_cache[fp] = (now, ok)
    return ok


async def api(key: str, method: str, path: str, *, json: dict | None = None, params: dict | None = None) -> dict:
    if not key:
        raise ComposioError("Composio er ikke sat op (mangler nøglen composio_api_key)")
    async with await _http() as c:
        r = await c.request(method, API + path, json=json, params=params, headers={"x-api-key": key, "Accept": "application/json"})
    if r.status_code >= 400:
        try:
            j = r.json()
            msg = (j.get("error") or {}).get("message") if isinstance(j.get("error"), dict) else j.get("error") or j.get("message") or j.get("detail")
        except ValueError:
            msg = r.text[:200]
        if r.status_code in (401, 403) and path.startswith(("/auth_configs", "/connected_accounts/link")):
            _key_cache[_fp(key)] = (time.time(), False)
            raise ComposioError("Composio afviste nøglen – tjek composio_api_key")
        raise ComposioError(f"Composio svarede {r.status_code}: {str(msg or '')[:200]}")
    return r.json() if r.content else {}


async def auth_config(key: str, toolkit: str) -> str:
    """Composio-styret login for en tjeneste: find eller opret (én pr. toolkit)."""
    if toolkit in _auth_cache:
        return _auth_cache[toolkit]
    j = await api(key, "GET", "/auth_configs", params={"toolkit_slug": toolkit, "is_composio_managed": "true", "limit": 10})
    items = [i for i in (j.get("items") or []) if (i.get("toolkit") or {}).get("slug", toolkit) == toolkit and not i.get("is_disabled")]
    if items:
        _auth_cache[toolkit] = items[0]["id"]
        return items[0]["id"]
    j = await api(key, "POST", "/auth_configs", json={"toolkit": {"slug": toolkit}})
    aid = (j.get("auth_config") or {}).get("id") or j.get("id")
    if not aid:
        raise ComposioError(f"Kunne ikke slå {toolkit} til hos Composio")
    _auth_cache[toolkit] = aid
    return aid


async def link(key: str, user_id: int, toolkit: str, callback: str) -> dict:
    """Login-link (Composios side sender videre til Google/Microsoft/…). Returnerer {redirect_url, connected_account_id}."""
    aid = await auth_config(key, toolkit)
    j = await api(key, "POST", "/connected_accounts/link", json={"auth_config_id": aid, "user_id": user_key(user_id), "callback_url": callback})
    if not j.get("redirect_url"):
        raise ComposioError("Composio gav intet login-link")
    return {"redirect_url": j["redirect_url"], "connected_account_id": j.get("connected_account_id", "")}


async def account(key: str, cid: str) -> dict:
    return await api(key, "GET", f"/connected_accounts/{quote(cid, safe='')}")


async def delete(key: str, cid: str) -> None:
    try:
        await api(key, "DELETE", f"/connected_accounts/{quote(cid, safe='')}")
    except ComposioError:
        pass                                    # allerede væk hos Composio – vi sletter vores egen alligevel


async def proxy(key: str, cid: str, url: str, method: str = "GET", body: dict | None = None) -> dict:
    """Kald udbyderens eget API med brugerens adgang (Composio sætter tokenet på). Returnerer data (dict)."""
    j = await api(key, "POST", "/tools/execute/proxy", json={"endpoint": url, "method": method, "connected_account_id": cid, **({"body": body} if body else {})})
    status = int(j.get("status") or 200)
    data = j.get("data")
    if status >= 400:
        msg = ""
        if isinstance(data, dict):
            e = data.get("error")
            msg = (e.get("message") if isinstance(e, dict) else e) or data.get("message") or ""
        if status in (401, 403):
            raise ComposioError(f"Adgang nægtet ({status}) – log ind igen under Forbindelser" + (f": {msg}" if msg else ""))
        raise ComposioError(f"Tjenesten svarede {status}" + (f": {str(msg)[:150]}" if msg else ""))
    return data if isinstance(data, dict) else {"value": data}


async def tool_schema(key: str, slug: str) -> dict:
    if slug not in _schema_cache:
        j = await api(key, "GET", f"/tools/{quote(slug, safe='')}")
        _schema_cache[slug] = j.get("input_parameters") or {}
    return _schema_cache[slug]


async def execute(key: str, cid: str, user_id: int, slug: str, args: dict) -> dict:
    j = await api(key, "POST", f"/tools/execute/{quote(slug, safe='')}", json={"connected_account_id": cid, "user_id": user_key(user_id), "arguments": args or {}})
    if j.get("successful") is False:
        raise ComposioError(str(j.get("error") or "Handlingen mislykkedes")[:200])
    return j.get("data") if isinstance(j.get("data"), dict) else {"value": j.get("data")}


async def tools_for(key: str, toolkit: str, limit: int = 60) -> list[dict]:
    """Værktøjer for en tjeneste i samme form som MCP-værktøjer (name, description, inputSchema, annotations)."""
    j = await api(key, "GET", "/tools", params={"toolkit_slug": toolkit, "limit": limit})
    out = []
    for t in j.get("items") or []:
        slug = t.get("slug") or ""
        if not slug:
            continue
        tags = [str(x).lower() for x in (t.get("tags") or [])]
        out.append({"name": slug, "description": str(t.get("description") or t.get("name") or "")[:300], "inputSchema": t.get("input_parameters") or {},
                    "annotations": {"readOnlyHint": "readonlyhint" in tags or is_read_slug(slug)}})
    return out


def is_read_slug(slug: str) -> bool:
    """Læse-handlinger efter navnet (GET/LIST/FETCH/SEARCH/FIND). Alt andet kræver brugerens ja."""
    s = slug.upper()
    return bool(re.search(r"_(GET|LIST|FETCH|SEARCH|FIND|READ|QUERY|RETRIEVE|DOWNLOAD|WHO_AM_I)(_|$)", s)) and not re.search(r"_(SEND|CREATE|DELETE|UPDATE|MOVE|REPLY|POST|PATCH|REMOVE|ADD|MODIFY|TRASH|INSERT)(_|$)", s)


# ---------------------------------------------------------------- kontoens navn
async def who(key: str, cid: str, kind: str) -> str:
    """E-mail/brugernavn til at navngive kontoen ("" hvis det ikke kan hentes)."""
    try:
        if kind in ("gmail", "gcal"):
            if kind == "gmail":
                d = await proxy(key, cid, "https://gmail.googleapis.com/gmail/v1/users/me/profile")
                return str(d.get("emailAddress") or "").lower()
            d = await proxy(key, cid, "https://www.googleapis.com/calendar/v3/calendars/primary")
            return str(d.get("id") or "").lower()
        if kind == "outlook":
            d = await proxy(key, cid, "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName")
            return str(d.get("mail") or d.get("userPrincipalName") or "").lower()
        if kind == "github":
            d = await proxy(key, cid, "https://api.github.com/user")
            return str(d.get("login") or "")
    except Exception:  # noqa: BLE001
        return ""
    return ""


# ---------------------------------------------------------------- mail og kalender (rene funktioner + kald)
def _hdr(headers: list, name: str) -> str:
    for h in headers or []:
        if str(h.get("name", "")).lower() == name.lower():
            return str(h.get("value") or "")
    return ""


def gmail_message(m: dict, account: str, source: str) -> dict:
    """Gmail API-besked (format=metadata/full) → indbakke-formen."""
    from email.utils import parseaddr

    from app.services.hub import _iso
    p = m.get("payload") or {}
    name, addr = parseaddr(_hdr(p.get("headers"), "From"))
    labels = m.get("labelIds") or []
    return {"uid": str(m.get("id") or ""), "source": source, "account": account, "kind": "gmail", "from_name": name, "from": addr,
            "subject": _hdr(p.get("headers"), "Subject")[:300] or "(intet emne)", "snippet": unescape(str(m.get("snippet") or ""))[:240],
            "date": _iso(m.get("internalDate")) or _iso(_hdr(p.get("headers"), "Date")), "unread": "UNREAD" in labels,
            "message_id": _hdr(p.get("headers"), "Message-ID") or None,
            "url": f"https://mail.google.com/mail/u/0/#all/{m.get('threadId') or m.get('id')}", "count": 1}


def gmail_text(m: dict) -> str:
    """Brødtekst fra en Gmail-besked (format=full): text/plain foretrækkes, ellers HTML uden tags."""
    plain, html = [], []

    def walk(part):
        mt = part.get("mimeType") or ""
        data = (part.get("body") or {}).get("data")
        if data:
            try:
                txt = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", "replace")
            except Exception:  # noqa: BLE001
                txt = ""
            (plain if mt == "text/plain" else html if mt == "text/html" else plain).append(txt)
        for sp in part.get("parts") or []:
            walk(sp)
    walk(m.get("payload") or {})
    if plain and any(x.strip() for x in plain):
        return "\n".join(plain).strip()
    return strip_html("\n".join(html)) or unescape(str(m.get("snippet") or ""))


def strip_html(h: str) -> str:
    h = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", h or "")
    h = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</tr>", "\n", h)
    h = re.sub(r"<[^>]+>", " ", h)
    h = unescape(h)
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n\n", h)).strip()


def graph_message(m: dict, account: str, source: str) -> dict:
    from app.services.hub import _iso
    f = (m.get("from") or {}).get("emailAddress") or {}
    return {"uid": str(m.get("id") or ""), "source": source, "account": account, "kind": "outlook", "from_name": str(f.get("name") or ""),
            "from": str(f.get("address") or ""), "subject": str(m.get("subject") or "(intet emne)")[:300], "snippet": str(m.get("bodyPreview") or "")[:240],
            "date": _iso(m.get("receivedDateTime")), "unread": m.get("isRead") is False, "url": m.get("webLink") or "",
            "message_id": m.get("internetMessageId") or None, "count": 1}


def graph_event(e: dict, account: str, source: str) -> dict | None:
    if e.get("isCancelled"):
        return None
    s, en = e.get("start") or {}, e.get("end") or {}
    all_day = bool(e.get("isAllDay"))
    st = str(s.get("dateTime") or "")
    if not st:
        return None
    # Vi beder om lokal tid (Prefer: outlook.timezone) – uden zone i strengen; tilføj Europe/Copenhagen-forskydning via hub
    from app.services.hub import _local_iso
    return {"id": str(e.get("id") or ""), "source": source, "account": account, "kind": "outlook", "title": str(e.get("subject") or "(uden titel)")[:200],
            "start": st[:10] if all_day else _local_iso(st, s.get("timeZone")), "end": (str(en.get("dateTime") or "")[:10] if all_day else _local_iso(en.get("dateTime"), en.get("timeZone"))) or None,
            "all_day": all_day, "location": str((e.get("location") or {}).get("displayName") or "")[:200], "url": e.get("webLink") or ""}


async def gmail_inbox(key: str, conn: dict, *, limit: int, unread: bool, q: str) -> list[dict]:
    from app.services.hub import gmail_query
    cid, acct = conn["cid"], conn.get("account") or "Gmail"
    lst = await proxy(key, cid, "https://gmail.googleapis.com/gmail/v1/users/me/messages?" + urlencode({"q": gmail_query(unread, q), "maxResults": min(limit, 20)}))
    ids = [m["id"] for m in lst.get("messages") or [] if m.get("id")]
    import asyncio
    meta = "format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID"
    msgs = await asyncio.gather(*[proxy(key, cid, f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{quote(i, safe='')}?{meta}") for i in ids], return_exceptions=True)
    return [gmail_message(m, acct, conn["id"]) for m in msgs if isinstance(m, dict)]


async def gmail_read(key: str, conn: dict, uid: str) -> dict:
    m = await proxy(key, conn["cid"], f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{quote(uid, safe='')}?format=full")
    out = gmail_message(m, conn.get("account", ""), conn["id"])
    text = gmail_text(m)[:20000]
    return {**out, "message": text, "text": text}


def getter(key: str, cid: str):
    """GET-funktion gennem Composios proxy (samme form som den direkte Graph-adgang i hub.py)."""
    return lambda url: proxy(key, cid, url)


async def outlook_inbox(get, conn: dict, *, limit: int, unread: bool, q: str) -> list[dict]:
    params = {"$top": str(min(limit, 30)), "$select": "id,subject,from,receivedDateTime,isRead,bodyPreview,webLink,internetMessageId",
              "$orderby": "receivedDateTime desc"}
    if unread:
        params["$filter"] = "isRead eq false"
    if q:
        params = {k: v for k, v in params.items() if k != "$orderby"}             # Graph tillader ikke $search sammen med $orderby
        params["$search"] = '"' + re.sub(r'["\\]', " ", q)[:80] + '"'
    d = await get("https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?" + urlencode(params))
    return [graph_message(m, conn.get("account") or "Outlook", conn["id"]) for m in d.get("value") or []]


async def outlook_read(get, conn: dict, uid: str) -> dict:
    m = await get(f"https://graph.microsoft.com/v1.0/me/messages/{quote(uid, safe='')}?$select=id,subject,from,receivedDateTime,isRead,body,webLink,internetMessageId")
    out = graph_message(m, conn.get("account", ""), conn["id"])
    b = m.get("body") or {}
    text = (strip_html(b.get("content") or "") if str(b.get("contentType", "")).lower() == "html" else str(b.get("content") or ""))[:20000]
    return {**out, "message": text, "text": text}


async def gcal_events(key: str, conn: dict, start: str, end: str, tzname: str) -> list[dict]:
    from app.services.hub import gcal_events as norm
    from zoneinfo import ZoneInfo
    from datetime import datetime
    tz = ZoneInfo(tzname)
    tmin = datetime.fromisoformat(start).replace(tzinfo=tz).isoformat()
    tmax = datetime.fromisoformat(end).replace(tzinfo=tz).isoformat()
    d = await proxy(key, conn["cid"], "https://www.googleapis.com/calendar/v3/calendars/primary/events?" + urlencode(
        {"timeMin": tmin, "timeMax": tmax, "singleEvents": "true", "orderBy": "startTime", "maxResults": "100", "timeZone": tzname}))
    return norm({"items": d.get("items") or []}, conn.get("account") or "Google Kalender", conn["id"])


async def outlook_events(get, conn: dict, start: str, end: str, tzname: str) -> list[dict]:
    from zoneinfo import ZoneInfo
    from datetime import datetime
    tz = ZoneInfo(tzname)
    s = datetime.fromisoformat(start).replace(tzinfo=tz).isoformat()
    e = datetime.fromisoformat(end).replace(tzinfo=tz).isoformat()
    d = await get("https://graph.microsoft.com/v1.0/me/calendarView?" + urlencode(
        {"startDateTime": s, "endDateTime": e, "$top": "100", "$orderby": "start/dateTime", "$select": "id,subject,start,end,isAllDay,location,webLink,isCancelled"}))
    return [x for x in (graph_event(ev, conn.get("account") or "Outlook", conn["id"]) for ev in d.get("value") or []) if x]


def conn_from(kind: str, cid: str, account: str, now: float | None = None) -> dict:
    """Forbindelsen, som den gemmes i Jarvis (ingen tokens – dem har Composio)."""
    name = KIND_NAMES.get(kind, kind)
    return {"id": f"cmp-{kind}-{re.sub(r'[^A-Za-z0-9_-]', '', cid)[:40]}", "kind": kind, "via": "composio", "cid": cid,
            "name": f"{name} – {account}"[:60] if account else name, "account": account, "url": "", "auth": {"type": "composio"},
            "tools": [], "since": int(now or time.time()), "status": "ok"}
