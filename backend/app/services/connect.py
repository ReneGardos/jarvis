"""Forbindelser (MCP): ét sted at koble Jarvis til mail, kalender, filer, bank og alt andet med ét tryk.

Hver forbindelse er en MCP-server (Model Context Protocol) – den åbne standard, som Google, GitHub, Notion m.fl.
udgiver deres værktøjer i. Jarvis er MCP-klient: den kender serverens værktøjer (tools/list) og kalder dem (tools/call).
Ny tjeneste = en post i CATALOG eller en adresse, brugeren selv indsætter. Ingen ny kode pr. tjeneste.

- Google (Gmail, Kalender, Drive, Kontakter): Googles egne MCP-servere. Kræver ét OAuth-klient-id fra Google Cloud
  ("Personal mode onboarding" – ingen app-gennemgang), lagt som nøglerne google_oauth_client_id/_secret.
- Bank: Enable Banking (PSD2, 2.700+ banker, alle danske) – gratis "restricted mode" til egne konti. Tales med direkte
  (ikke MCP), men vises som en forbindelse med samme slags værktøjer. Nøgler: enablebanking_app_id + enablebanking_private_key.
- Egen adresse: enhver MCP-server over HTTPS – med nøgle, uden, eller OAuth med automatisk klientregistrering.

Sikkerhed: tokens gemmes krypteret pr. bruger (Fernet) og forlader aldrig serveren. Kun offentlige https-adresser.
Værktøjer, der ikke er markeret som kun-læsning, kræver brugerens ja (confirm) før de køres. Svar fra en server er data –
de markeres som utroværdige i chatten, så tekst i en mail aldrig bliver til instrukser.
"""
from __future__ import annotations

import base64
import hashlib
import ipaddress
import json
import re
import secrets as pysecrets
import socket
import time
from urllib.parse import urlencode, urlparse

GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
G = "https://www.googleapis.com/auth/"
EB_API = "https://api.enablebanking.com"
PROTOCOL = "2025-06-18"
MAX_CONNS = 30
MAX_RESULT = 12_000          # tegn fra et værktøjssvar, der sendes videre til chatten

GOOGLE_BUNDLE = ["gmail", "gcal", "gdrive", "gpeople"]
GOOGLE_ID_SCOPES = ["openid", "email"]            # så vi ved, hvilken konto der blev forbundet (flere konti kan skelnes)
GITHUB_AUTH = "https://github.com/login/oauth/authorize"
# Microsoft (Outlook/Hotmail/Live og arbejdskonti) – direkte, uden mellemmand. "common" = både private og arbejdskonti.
MS_AUTH = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
MS_TOKEN = "https://login.microsoftonline.com/common/oauth2/v2.0/token"
MS_SCOPES = ["openid", "email", "profile", "offline_access", "User.Read", "Mail.Read", "Mail.ReadWrite", "Mail.Send", "Calendars.Read"]
GITHUB_TOKEN = "https://github.com/login/oauth/access_token"

CATALOG: dict[str, dict] = {
    "microsoft": {"name": "Outlook / Microsoft", "icon": "mail", "group": "Konti", "auth": "microsoft",
                  "about": "Outlook-mail og -kalender (Hotmail, Live, Office 365) – log ind hos Microsoft"},
    "google": {"name": "Google-konto", "icon": "mail", "group": "Konti", "auth": "google", "bundle": GOOGLE_BUNDLE,
               "about": "Ét login giver Gmail, Kalender, Drive og Kontakter. Tilføj lige så mange Google-konti, du vil."},
    "gmail": {"name": "Gmail", "icon": "mail", "group": "Mail og kalender", "auth": "google",
              "url": "https://gmailmcp.googleapis.com/mcp/v1",
              "scopes": [G + "gmail.readonly", G + "gmail.compose"],
              "about": "Læs, søg og lav kladder til svar. Jarvis sender ikke – du trykker send i Gmail."},
    "gcal": {"name": "Google Kalender", "icon": "calendar", "group": "Mail og kalender", "auth": "google",
             "url": "https://calendarmcp.googleapis.com/mcp/v1",
             "scopes": [G + "calendar.calendarlist.readonly", G + "calendar.events.readonly", G + "calendar.events"],
             "about": "Se dagens aftaler, find ledig tid og opret aftaler (med dit ja)."},
    "gdrive": {"name": "Google Drive", "icon": "folder", "group": "Filer", "auth": "google",
               "url": "https://drivemcp.googleapis.com/mcp/v1",
               "scopes": [G + "drive.readonly", G + "drive.file"],
               "about": "Find og læs dine dokumenter, regneark og PDF'er."},
    "gpeople": {"name": "Google Kontakter", "icon": "user", "group": "Mail og kalender", "auth": "google",
                "url": "https://people.googleapis.com/mcp/v1",
                "scopes": [G + "userinfo.profile", G + "contacts.readonly"],
                "about": "Slå navne, numre og mails op, når du skriver til nogen."},
    # Google-data til websites (app/infra/engines/google.py): officielle REST-API'er, kun læsning. Ingen MCP-adresse.
    "gsc": {"name": "Google Search Console", "icon": "search", "group": "Website og SEO", "auth": "google", "rest": True,
            "scopes": [G + "webmasters.readonly"],
            "about": "Søgeord, klik, visninger, CTR og placering for dine websites – kun læsning."},
    "ga4": {"name": "Google Analytics", "icon": "chart", "group": "Website og SEO", "auth": "google", "rest": True,
            "scopes": [G + "analytics.readonly"],
            "about": "Besøgende, sessioner, trafikkilder, landingssider og konverteringer (GA4) – kun læsning."},
    # Ét tryk på Infrastruktur → Google-tal: Search Console og Analytics med samme login (gemmes som to forbindelser).
    "google_web": {"name": "Google-tal for dine websites", "icon": "chart", "group": "Website og SEO", "auth": "google", "rest": True,
                   "bundle": ["gsc", "ga4"],
                   "about": "Search Console og Analytics med ét login: klik, søgeord, besøgende og konkrete råd – kun læsning."},
    # Udgivelse (app/infra/engines/social.py) med det samme Google-login: kun det, opslaget kræver.
    "social_youtube": {"name": "YouTube (udgivelse)", "icon": "play", "group": "Sociale medier", "auth": "google", "rest": True,
                       "scopes": [G + "youtube.upload", G + "youtube.readonly"],
                       "about": "Upload videoer til din kanal (privat, indtil dit Google-projekt er godkendt af YouTube). Hver udgivelse kræver dit ja."},
    "social_google_business": {"name": "Google Business Profile (opslag)", "icon": "building", "group": "Sociale medier", "auth": "google",
                               "rest": True, "scopes": [G + "business.manage"],
                               "about": "Opslag på din virksomhedsprofil. Kræver at Google har godkendt dit Cloud-projekt til Business Profile API."},
    "bank": {"name": "Bank (alle danske banker)", "icon": "tag", "group": "Penge", "auth": "enablebanking",
             "about": "Saldo og posteringer via PSD2 – du godkender med MitID i din egen bank. Kun læsning: Jarvis kan aldrig flytte penge."},
    "github": {"name": "GitHub", "icon": "code", "group": "Konti", "auth": "github",
               "url": "https://api.githubcopilot.com/mcp/", "key_help": "Personligt adgangstoken fra github.com/settings/tokens",
               "about": "Issues, pull requests og kode."},
    "openart": {"name": "OpenArt (video og billeder)", "icon": "play", "group": "Indhold", "auth": "auto",
                "url": "https://mcp.openart.ai/mcp",
                "about": "Lav korte videoer og billeder til Shorts/Reels. Kræver din egen OpenArt-konto (koster credits hos dem)."},
    "composio": {"name": "Composio (1.000+ apps)", "icon": "grid", "group": "Indhold", "auth": "auto",
                 "url": "https://connect.composio.dev/mcp",
                 "about": "Én forbindelse til YouTube, Instagram, Slack, Notion m.fl. Du vælger apps på din Composio-konto. Alt, der ændrer noget, kræver dit ja."},
    # Phone Harness (github.com/phone-harness, MIT): en agent ser skærmen og trykker/skriver/swiper på en rigtig telefon.
    # Den hostede MCP-server bruger Phone Harness' cloud-telefoner (koster pr. minut hos dem). Egen iPhone/Android kræver
    # deres CLI på en Mac (iPhone Mirroring) eller adb – se docs/JARVIS_PHONE_HARNESS.md. Alle tryk/skrivninger er
    # skrive-værktøjer og kræver derfor brugerens ja (confirm), som alle andre MCP-værktøjer.
    "phoneharness": {"name": "Phone Harness (styr en telefon)", "icon": "headset", "group": "Telefon", "auth": "auto",
                     "url": "https://mcp.phone-harness.com/mcp",
                     "about": "Jarvis kan se skærmen og trykke, skrive og swipe på en telefon hos Phone Harness. Kræver din egen Phone Harness-konto (cloud-telefoner koster pr. minut hos dem). Hver handling kræver dit ja."},
    "bland": {"name": "Bland (telefonopkald)", "icon": "headset", "group": "Telefon", "auth": "token",
              "url": "https://api.bland.ai/v1/mcp", "key_help": "API-nøgle fra din Bland-konto (app.bland.ai → API Keys). Opkald koster pr. minut hos Bland.",
              "about": "Jarvis ringer op for dig på dansk – med din klonede stemme og dit eget nummer (Indstillinger → Stemme og telefon). Hvert opkald kræver dit ja."},
    "custom": {"name": "Egen MCP-server", "icon": "plus", "group": "Andet", "auth": "auto",
               "about": "Indsæt adressen på en hvilken som helst MCP-server (fx Notion, Linear, Stripe, Home Assistant)."},
}

READ_WORDS = re.compile(r"^(get|list|search|read|find|fetch|query|lookup|describe|show|view|count|check|whoami)[_\-.]", re.I)


# ---------------------------------------------------------------- rene hjælpere (testes i tests/test_connect.py)
def _zero_cost() -> bool:
    from app.core.config import get_settings
    return get_settings().zero_cost_mode


def safe_url(url: str, resolve: bool = True) -> str:
    """Kun https og kun offentlige adresser (ingen 10.x, 127.x, metadata-tjenester …)."""
    u = urlparse(str(url or "").strip())
    if u.scheme != "https" or not u.hostname or u.username or u.password:
        raise ValueError("Adressen skal starte med https://")
    host = u.hostname.lower()
    if host in ("localhost",) or host.endswith((".local", ".internal", ".localhost")):
        raise ValueError("Kun offentlige adresser")
    try:
        ips = [ipaddress.ip_address(host)]
    except ValueError:
        ips = []
        if resolve:
            try:
                ips = [ipaddress.ip_address(a[4][0]) for a in socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)]
            except OSError as e:
                raise ValueError(f"Kan ikke finde {host}") from e
    for ip in ips:
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
            raise ValueError("Kun offentlige adresser")
    return u.geturl()


def pkce() -> tuple[str, str]:
    verifier = base64.urlsafe_b64encode(pysecrets.token_bytes(40)).rstrip(b"=").decode()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def auth_url(endpoint: str, *, client_id: str, redirect: str, state: str, challenge: str, scopes: list[str],
             resource: str = "", google: bool = False) -> str:
    q = {"response_type": "code", "client_id": client_id, "redirect_uri": redirect, "state": state,
         "code_challenge": challenge, "code_challenge_method": "S256"}
    if scopes:
        q["scope"] = " ".join(scopes)
    if resource:
        q["resource"] = resource
    if "login.microsoftonline.com" in endpoint:
        q.update({"prompt": "select_account", "response_mode": "query"})
    if google:
        # select_account: man kan vælge/tilføje en anden Google-konto hver gang (flere konti)
        q.update({"access_type": "offline", "prompt": "consent select_account"})
    return endpoint + ("&" if "?" in endpoint else "?") + urlencode(q)


def parse_rpc(text: str, content_type: str, want_id) -> dict:
    """Svar fra en MCP-server: enten JSON eller en SSE-strøm. Find svaret med vores id."""
    if "text/event-stream" in (content_type or ""):
        for block in re.split(r"\r?\n\r?\n", text or ""):
            data = "\n".join(l[5:].lstrip() for l in block.splitlines() if l.startswith("data:"))
            if not data:
                continue
            try:
                msg = json.loads(data)
            except ValueError:
                continue
            if isinstance(msg, dict) and msg.get("id") == want_id and ("result" in msg or "error" in msg):
                return msg
        raise ValueError("Serveren sendte intet svar")
    msg = json.loads(text or "{}")
    if isinstance(msg, list):
        msg = next((m for m in msg if m.get("id") == want_id), {})
    return msg


def is_readonly(tool: dict) -> bool:
    ann = tool.get("annotations") or {}
    if "readOnlyHint" in ann:
        return bool(ann["readOnlyHint"])
    return bool(READ_WORDS.match(str(tool.get("name", ""))))


def slim_tools(tools: list[dict]) -> list[dict]:
    """Det chatten behøver at vide om værktøjerne – kort, så det ikke æder tokens."""
    out = []
    for t in tools or []:
        props = ((t.get("inputSchema") or {}).get("properties") or {})
        req = set((t.get("inputSchema") or {}).get("required") or [])
        args = {k: (("*" if k in req else "") + str((v or {}).get("type", "")))[:20] for k, v in list(props.items())[:12]}
        out.append({"name": str(t.get("name", ""))[:80], "about": re.sub(r"\s+", " ", str(t.get("description", "")))[:200],
                    "args": args, "read": is_readonly(t)})
    return out[:80]


def result_text(res: dict) -> str:
    """MCP tools/call-resultat → tekst (struktureret indhold foretrækkes)."""
    if res.get("structuredContent") is not None:
        txt = json.dumps(res["structuredContent"], ensure_ascii=False)
    else:
        parts = []
        for c in res.get("content") or []:
            if c.get("type") == "text":
                parts.append(str(c.get("text", "")))
            elif c.get("type") == "resource":
                parts.append(str((c.get("resource") or {}).get("text", ""))[:4000])
            elif c.get("type") in ("image", "audio"):
                parts.append(f"[{c['type']} udeladt]")
        txt = "\n".join(parts)
    if len(txt) > MAX_RESULT:
        txt = txt[:MAX_RESULT] + f"\n… (forkortet – {len(txt)} tegn i alt)"
    return txt


# Konti der ikke er MCP-servere, men gemmes samme sted (krypteret pr. bruger)
OTHER_KINDS = {"imap": {"name": "Mail", "icon": "mail", "group": "Konti"},
               "outlook": {"name": "Outlook", "icon": "mail", "group": "Konti"},
               "notion": {"name": "Notion", "icon": "doc", "group": "Arbejde"},
               "slack": {"name": "Slack", "icon": "chat", "group": "Arbejde"},
               "dropbox": {"name": "Dropbox", "icon": "folder", "group": "Arbejde"}}


def public(conn: dict) -> dict:
    """Det appen må se: aldrig tokens eller adgangskoder."""
    c = CATALOG.get(conn.get("kind")) or OTHER_KINDS.get(conn.get("kind"), {})
    return {"id": conn["id"], "kind": conn.get("kind"), "name": conn.get("name") or c.get("name", ""), "icon": c.get("icon", "plus"),
            "via": conn.get("via", ""), "host": urlparse(conn.get("url") or "").hostname or ("via Composio" if conn.get("via") == "composio" else "") or ("Enable Banking" if conn.get("kind") == "bank" else (conn.get("auth") or {}).get("cfg", {}).get("imap_host", "") if conn.get("kind") == "imap" else ""),
            "tools": len(conn.get("tools") or []), "status": conn.get("status", "ok"), "error": conn.get("error", ""),
            "since": conn.get("since"), "detail": conn.get("detail", ""), "account": conn.get("account", "")}


# ---------------------------------------------------------------- lager (krypteret pr. bruger)
def _key(user_id: int) -> str:
    return f"connect:{user_id}"


async def _read(db, name: str):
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


async def _write(db, name: str, value) -> None:
    from sqlalchemy import delete, select

    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    if value is None:
        await db.execute(delete(Secret).where(Secret.name == name))
    else:
        ct = SecretVault(get_settings().master_key).encrypt(json.dumps(value))
        row = await db.scalar(select(Secret).where(Secret.name == name))
        if row:
            row.ciphertext = ct
        else:
            db.add(Secret(name=name, ciphertext=ct))
    await db.commit()


async def load(db, user_id: int) -> list[dict]:
    return (await _read(db, _key(user_id))) or []


async def save(db, user_id: int, conns: list[dict]) -> None:
    await _write(db, _key(user_id), conns[:MAX_CONNS])


async def upsert(db, user_id: int, conn: dict) -> dict:
    conns = [c for c in await load(db, user_id) if c["id"] != conn["id"]]
    conns.append(conn)
    await save(db, user_id, conns)
    return conn


async def remove(db, user_id: int, conn_id: str) -> bool:
    conns = await load(db, user_id)
    left = [c for c in conns if c["id"] != conn_id]
    await save(db, user_id, left)
    return len(left) != len(conns)


async def put_state(db, state: str, data: dict) -> None:
    await _write(db, f"cstate:{state}", {**data, "at": time.time()})


async def take_state(db, state: str) -> dict | None:
    if not re.fullmatch(r"[A-Za-z0-9_\-]{20,80}", state or ""):
        return None
    d = await _read(db, f"cstate:{state}")
    await _write(db, f"cstate:{state}", None)
    if not d or time.time() - d.get("at", 0) > 900:      # 15 minutter til at logge ind
        return None
    return d


def google_scopes(kind: str) -> list[str]:
    """Scopes til én Google-tjeneste eller hele pakken ("google") – plus e-mail, så kontoen kan navngives."""
    kinds = CATALOG[kind].get("bundle") or [kind]
    out: list[str] = []
    for k in kinds:
        for sc in CATALOG[k]["scopes"]:
            if sc not in out:
                out.append(sc)
    return out + [x for x in GOOGLE_ID_SCOPES if x not in out]


def id_email(id_token: str) -> str:
    """E-mailen i Googles/Microsofts id_token (læses uden signaturtjek – tokenet kommer direkte fra Googles token-endpoint over TLS)."""
    try:
        part = (id_token or "").split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
        e = str(claims.get("email") or claims.get("preferred_username") or claims.get("upn") or "").strip().lower()
        return e if re.fullmatch(r"[^@\s]{1,64}@[^@\s]{1,255}", e) else ""
    except Exception:  # noqa: BLE001
        return ""


def conn_name(kind: str, account: str = "") -> str:
    base = CATALOG.get(kind, {}).get("name", kind)
    return f"{base} – {account}"[:60] if account else base


async def replace_account(db, user_id: int, conn: dict) -> dict:
    """Gem forbindelsen. Samme tjeneste + samme konto afløser den gamle (nyt login = ingen dubletter); andre konti bliver."""
    conns = await load(db, user_id)
    acct = conn.get("account")
    if acct:
        conns = [c for c in conns if not (c.get("kind") == conn["kind"] and c.get("account") == acct)]
    conns = [c for c in conns if c["id"] != conn["id"]]
    conns.append(conn)
    await save(db, user_id, conns)
    return conn


def new_id(kind: str) -> str:
    return f"{kind}-{pysecrets.token_hex(4)}"


# ---------------------------------------------------------------- MCP over HTTP (Streamable HTTP)
async def _http():
    import httpx
    return httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=8.0), follow_redirects=False)


class AuthNeeded(Exception):
    """Serveren vil have login (401). www_auth = WWW-Authenticate-headeren, så vi kan finde login-serveren."""

    def __init__(self, www_auth: str = ""):
        super().__init__("Login påkrævet")
        self.www_auth = www_auth


async def _rpc(client, url: str, token: str, method: str, params: dict | None, sid: str | None, rid) -> tuple[dict, str | None]:
    h = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json", "MCP-Protocol-Version": PROTOCOL}
    if token:
        h["Authorization"] = f"Bearer {token}"
    if sid:
        h["Mcp-Session-Id"] = sid
    body = {"jsonrpc": "2.0", "method": method, **({"params": params} if params is not None else {})}
    if rid is not None:
        body["id"] = rid
    r = await client.post(url, json=body, headers=h)
    if r.status_code == 401:
        raise AuthNeeded(r.headers.get("www-authenticate", ""))
    if r.status_code == 403:
        raise ValueError("Serveren afviste adgangen (403) – mangler der en tilladelse?")
    if rid is None:
        return {}, sid
    if r.status_code >= 400:
        raise ValueError(f"Serveren svarede {r.status_code}: {r.text[:200]}")
    msg = parse_rpc(r.text, r.headers.get("content-type", ""), rid)
    if msg.get("error"):
        raise ValueError(str(msg["error"].get("message") or msg["error"])[:300])
    return msg.get("result") or {}, r.headers.get("mcp-session-id") or sid


async def mcp(url: str, token: str, method: str, params: dict | None = None) -> dict:
    """Én samlet tur: initialize → (notifications/initialized) → method. Statsløs, så det virker på serverless."""
    async with await _http() as client:
        init, sid = await _rpc(client, url, token, "initialize",
                               {"protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": {"name": "Jarvis", "version": "6"}}, None, 1)
        await _rpc(client, url, token, "notifications/initialized", None, sid, None)
        if method == "initialize":
            return init
        if method == "tools/list":
            tools, cursor = [], None
            for _ in range(5):
                res, sid = await _rpc(client, url, token, "tools/list", {"cursor": cursor} if cursor else {}, sid, 2)
                tools += res.get("tools") or []
                cursor = res.get("nextCursor")
                if not cursor:
                    break
            return {"tools": tools}
        res, sid = await _rpc(client, url, token, method, params or {}, sid, 3)
        return res


# ---------------------------------------------------------------- OAuth
async def discover(www_auth: str, url: str) -> dict:
    """Find login-serveren for en MCP-server (RFC 9728 + RFC 8414). Returnerer endpoints og evt. registrering."""
    async with await _http() as client:
        meta_url = ""
        m = re.search(r'resource_metadata="([^"]+)"', www_auth or "")
        if m:
            meta_url = m.group(1)
        else:
            u = urlparse(url)
            meta_url = f"{u.scheme}://{u.netloc}/.well-known/oauth-protected-resource{u.path.rstrip('/')}"
        issuer = ""
        try:
            r = await client.get(safe_url(meta_url))
            if r.status_code == 200:
                issuer = (r.json().get("authorization_servers") or [""])[0]
        except Exception:  # noqa: BLE001
            pass
        if not issuer:
            u = urlparse(url)
            issuer = f"{u.scheme}://{u.netloc}"
        iu = urlparse(issuer)
        for cand in (f"{iu.scheme}://{iu.netloc}/.well-known/oauth-authorization-server{iu.path.rstrip('/')}",
                     f"{iu.scheme}://{iu.netloc}/.well-known/openid-configuration{iu.path.rstrip('/')}"):
            try:
                r = await client.get(safe_url(cand))
                if r.status_code == 200 and r.json().get("authorization_endpoint"):
                    j = r.json()
                    return {"authorization_endpoint": j["authorization_endpoint"], "token_endpoint": j["token_endpoint"],
                            "registration_endpoint": j.get("registration_endpoint", ""), "scopes": j.get("scopes_supported") or []}
            except Exception:  # noqa: BLE001
                continue
    raise ValueError("Serveren kræver login, men oplyser ikke hvordan (ingen OAuth-metadata)")


async def register_client(endpoint: str, redirect: str) -> dict:
    async with await _http() as client:
        r = await client.post(safe_url(endpoint), json={"client_name": "Jarvis", "redirect_uris": [redirect], "grant_types": ["authorization_code", "refresh_token"],
                                                         "response_types": ["code"], "token_endpoint_auth_method": "none"})
        if r.status_code >= 400:
            raise ValueError(f"Serveren ville ikke registrere Jarvis ({r.status_code})")
        j = r.json()
        return {"client_id": j["client_id"], "client_secret": j.get("client_secret", "")}


async def exchange(token_endpoint: str, data: dict) -> dict:
    async with await _http() as client:
        r = await client.post(token_endpoint, data=data, headers={"Accept": "application/json"})
        if r.status_code >= 400:
            raise ValueError(f"Login mislykkedes ({r.status_code}): {r.text[:200]}")
        j = r.json()
        if not j.get("access_token"):
            raise ValueError("Intet adgangstoken i svaret")
        out = {"access_token": j["access_token"], "refresh_token": j.get("refresh_token", ""),
               "expires_at": time.time() + float(j.get("expires_in") or 3600) - 60}
        if j.get("id_token"):
            out["id_token"] = j["id_token"]
        return out


async def fresh_token(db, user_id: int, conn: dict) -> str:
    """Adgangstoken, fornyet med refresh_token når det er udløbet (og gemt igen)."""
    a = conn.get("auth") or {}
    if a.get("type") == "token":
        return a.get("token", "")
    if a.get("type") != "oauth":
        return ""
    if a.get("expires_at", 0) > time.time() or not a.get("refresh_token"):
        return a.get("access_token", "")
    data = {"grant_type": "refresh_token", "refresh_token": a["refresh_token"], "client_id": a["client_id"]}
    if a.get("client_secret"):
        data["client_secret"] = a["client_secret"]
    if a.get("resource"):
        data["resource"] = a["resource"]
    t = await exchange(a["token_endpoint"], data)
    a.update({k: v for k, v in t.items() if v and k != "id_token"})
    conn["auth"] = a
    await upsert(db, user_id, conn)
    return a["access_token"]


# ---------------------------------------------------------------- Enable Banking (bank – kun læsning)
def eb_jwt(app_id: str, private_key: str, now: float | None = None) -> str:
    import jwt
    now = int(now or time.time())
    return jwt.encode({"iss": "enablebanking.com", "aud": "api.enablebanking.com", "iat": now, "exp": now + 3600},
                      private_key, algorithm="RS256", headers={"kid": app_id, "typ": "JWT"})


async def eb_keys(db) -> tuple[str, str]:
    from app.services.appbuilder import secret
    app_id, key = await secret(db, "enablebanking_app_id"), await secret(db, "enablebanking_private_key")
    if not app_id or not key:
        raise ValueError("Bank er ikke sat op endnu: ejeren lægger enablebanking_app_id og enablebanking_private_key under Konto → Nøgler.")
    return app_id, key.replace("\\n", "\n")


async def eb(db, method: str, path: str, **kw) -> dict:
    app_id, key = await eb_keys(db)
    async with await _http() as client:
        r = await client.request(method, EB_API + path, headers={"Authorization": f"Bearer {eb_jwt(app_id, key)}", "Accept": "application/json"}, **kw)
        if r.status_code >= 400:
            raise ValueError(f"Banken svarede {r.status_code}: {r.text[:200]}")
        return r.json()


BANK_TOOLS = [
    {"name": "bank_accounts", "description": "Dine forbundne bankkonti (navn, IBAN, valuta).", "annotations": {"readOnlyHint": True},
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "bank_balances", "description": "Saldo på alle eller én konto.", "annotations": {"readOnlyHint": True},
     "inputSchema": {"type": "object", "properties": {"konto": {"type": "string"}}}},
    {"name": "bank_transactions", "description": "Posteringer (standard: sidste 30 dage, højst 400). Søg evt. på tekst; retning ud/ind; max antal (standard 200).", "annotations": {"readOnlyHint": True},
     "inputSchema": {"type": "object", "properties": {"konto": {"type": "string"}, "dage": {"type": "integer"}, "q": {"type": "string"}, "retning": {"type": "string", "enum": ["ud", "ind"]}, "max": {"type": "integer"}}}},
]


def tx_rows(txs: list[dict], q: str = "") -> list[dict]:
    """Enable Banking-posteringer → korte rækker (beløb med fortegn). Ren funktion."""
    out = []
    for t in txs or []:
        amt = float(((t.get("transaction_amount") or {}).get("amount")) or 0)
        if t.get("credit_debit_indicator") == "DBIT":
            amt = -abs(amt)
        who = ((t.get("creditor") or {}).get("name") if amt < 0 else (t.get("debtor") or {}).get("name")) or ""
        text = " ".join(t.get("remittance_information") or []) or who
        row = {"dato": t.get("booking_date") or t.get("value_date") or t.get("transaction_date") or "", "beloeb": round(amt, 2),
               "valuta": (t.get("transaction_amount") or {}).get("currency", ""), "tekst": text[:120], "modpart": who[:80]}
        if q and q.lower() not in (row["tekst"] + " " + row["modpart"]).lower():
            continue
        out.append(row)
    return sorted(out, key=lambda r: r["dato"], reverse=True)


async def bank_call(db, conn: dict, tool: str, args: dict) -> str:
    accounts = conn.get("accounts") or []
    want = str(args.get("konto") or "").lower()
    pick = [a for a in accounts if not want or want in (a.get("name", "") + " " + a.get("iban", "")).lower()] or accounts
    if tool == "bank_accounts":
        return json.dumps([{k: a.get(k) for k in ("name", "iban", "currency")} for a in accounts], ensure_ascii=False)
    if tool == "bank_balances":
        out = []
        for a in pick:
            b = await eb(db, "GET", f"/accounts/{a['uid']}/balances")
            bal = (b.get("balances") or [{}])[0]
            out.append({"konto": a.get("name") or a.get("iban"), "saldo": (bal.get("balance_amount") or {}).get("amount"),
                        "valuta": (bal.get("balance_amount") or {}).get("currency"), "type": bal.get("balance_type"), "dato": bal.get("reference_date")})
        return json.dumps(out, ensure_ascii=False)
    if tool == "bank_transactions":
        from datetime import date, timedelta
        days = max(1, min(int(args.get("dage") or 30), 400))
        limit = max(1, min(int(args.get("max") or 200), 3000))
        way = str(args.get("retning") or "").lower()          # "ud" = kun udgifter, "ind" = kun indbetalinger
        rows = []
        for a in pick[:5]:
            konto = a.get("name") or a.get("iban", "")[-4:]
            for span in ([days, 90] if days > 90 else [days]):     # mange banker giver kun 90 dage uden nyt samtykke
                params, n, got = {"date_from": (date.today() - timedelta(days=span)).isoformat()}, 0, []
                try:
                    while n < 25:
                        j = await eb(db, "GET", f"/accounts/{a['uid']}/transactions", params=params)
                        got += [{**r, "konto": konto} for r in tx_rows(j.get("transactions") or [], str(args.get("q") or ""))]
                        if not j.get("continuation_key"):
                            break
                        params["continuation_key"], n = j["continuation_key"], n + 1
                except ValueError:
                    if span != days or days <= 90:
                        raise
                    continue
                rows += got
                break
        if way in ("ud", "ind"):
            rows = [r for r in rows if (r["beloeb"] < 0) == (way == "ud")]
        rows.sort(key=lambda r: r["dato"], reverse=True)
        return json.dumps(rows[:limit], ensure_ascii=False)
    raise ValueError(f"Ukendt bankværktøj: {tool}")


# ---------------------------------------------------------------- samlet kald fra chatten/appen
async def call(db, user_id: int, conn: dict, tool: str, args: dict, confirmed: bool = False) -> dict:
    from app.infra import zerocost
    ok, why = zerocost.connector_allowed(conn.get("kind", ""), zero_cost=_zero_cost())
    if not ok:                                        # betalt tjeneste i 0 kr.-tilstand: aldrig kaldt, aldrig stille reserve
        raise ValueError(why)
    t = next((x for x in conn.get("tools") or [] if x.get("name") == tool), None)
    if not t:
        raise ValueError(f"{conn.get('name')} har intet værktøj der hedder {tool}")
    if not is_readonly(t) and not confirmed:
        return {"needs_confirm": True, "tool": tool, "about": t.get("description", "")[:200]}
    if conn.get("kind") == "bank":
        return {"ok": True, "text": await bank_call(db, conn, tool, args or {})}
    if conn.get("via") == "composio":
        from app.services import composio as CP
        from app.services.appbuilder import secret
        data = await CP.execute(await secret(db, CP.SECRET), conn["cid"], user_id, tool, args or {})
        return {"ok": True, "text": json.dumps(data, ensure_ascii=False)[:12000]}
    token = await fresh_token(db, user_id, conn)
    res = await mcp(conn["url"], token, "tools/call", {"name": tool, "arguments": args or {}})
    return {"ok": not res.get("isError"), "text": result_text(res)}
