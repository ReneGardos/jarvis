"""Forbindelser (MCP): katalog, forbind med ét tryk (OAuth/nøgle), liste, fjern og kald værktøjer. Tokens forlader aldrig serveren."""
from __future__ import annotations

import time
from datetime import date, timedelta
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from app.api.deps import current_user
from app.core.config import get_settings
from app.db.models import User
from app.db.session import SessionLocal
from app.db.tenant import system_session
from app.services import connect as C
from app.services.audit import audit

router = APIRouter(prefix="/api/connect", tags=["connect"], dependencies=[Depends(current_user)])
public_router = APIRouter(prefix="/api/connect", tags=["connect"])     # OAuth-tilbagekald: brugeren kommer fra Google/banken uden token


def _redirect(request: Request) -> str:
    base = str(request.base_url).rstrip("/")
    if base.startswith("http://") and "localhost" not in base and "127.0.0.1" not in base and "testserver" not in base:
        base = "https://" + base[len("http://"):]
    return base + "/api/connect/callback"


async def _ready(db) -> dict:
    from app.services.appbuilder import secret
    g = bool(await secret(db, "google_oauth_client_id")) and bool(await secret(db, "google_oauth_client_secret"))
    b = bool(await secret(db, "enablebanking_app_id")) and bool(await secret(db, "enablebanking_private_key"))
    from app.services import composio as CP
    from app.services import github_app
    gh = all(await github_app.oauth_client(db))
    cp_key = await secret(db, CP.SECRET)
    cp = bool(cp_key) and await CP.key_ok(cp_key)      # en afvist nøgle (401) tæller som ingen nøgle
    ms = bool(await secret(db, "microsoft_oauth_client_id")) and bool(await secret(db, "microsoft_oauth_client_secret"))
    return {"google": g, "enablebanking": b, "github": gh, "microsoft": ms, "token": True, "auto": True, "composio": cp,
            "composio_bad": bool(cp_key) and not cp}


@router.get("/catalog")
async def catalog(request: Request):
    async with system_session(SessionLocal) as db:
        ready = await _ready(db)
    from app.services import composio as CP
    cp = ready.get("composio", False)
    items = [{"kind": k, "name": v["name"], "icon": v["icon"], "group": v["group"], "about": v["about"], "auth": v["auth"],
              "ready": ready.get(v["auth"], False) or (cp and k in CP.PROVIDERS), "key_help": v.get("key_help", ""), "bundle": v.get("bundle", []),
              "via": "composio" if cp and k in CP.PROVIDERS else ""} for k, v in C.CATALOG.items()]
    have = {i["kind"] for i in items}
    items += [{"kind": k, "name": v["name"], "icon": "plus", "group": "Konti" if k == "microsoft" else "Arbejde", "about": v["about"], "auth": "composio",
               "ready": cp, "key_help": "", "bundle": [], "via": "composio"} for k, v in CP.PROVIDERS.items() if k not in have]
    own = {k: ready.get(k, False) for k in ("google", "microsoft", "github")}
    for i in items:                                  # egen app (ingen mellemmand) vinder over Composio
        if i["kind"] in own and own[i["kind"]]:
            i["via"] = ""
    from app.infra import zerocost
    zc = get_settings().zero_cost_mode
    for i in items:                                  # 0 kr.-tilstand: betalte tjenester vises, men kan ikke forbindes
        ok, why = zerocost.connector_allowed(i["kind"], zero_cost=zc)
        if not ok:
            i["ready"], i["blocked"] = False, why
    return {"redirect_uri": _redirect(request), "zero_cost": zc, "composio": cp, "composio_bad": ready.get("composio_bad", False), "own": own, "items": items}


@router.get("")
async def mine(user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        return [C.public(c) for c in await C.load(db, user.id)]


@router.get("/tools")
async def tools(user: User = Depends(current_user)):
    """Alle forbundne værktøjer i kort form – det chatten slår op i."""
    async with system_session(SessionLocal) as db:
        return [{"id": c["id"], "name": c.get("name"), "tools": C.slim_tools(c.get("tools") or [])} for c in await C.load(db, user.id)]


class StartIn(BaseModel):
    kind: str = Field(max_length=20)
    url: str = Field(default="", max_length=500)
    token: str = Field(default="", max_length=4000)
    name: str = Field(default="", max_length=60)
    bank: str = Field(default="", max_length=120)


async def _finish(db, user_id: int, kind: str, url: str, auth: dict, name: str = "", account: str = "") -> dict:
    token = auth.get("token") or auth.get("access_token") or ""
    try:
        listed = await C.mcp(url, token, "tools/list")
    except C.AuthNeeded as e:
        raise HTTPException(401, "Serveren afviste nøglen") from e
    conn = {"id": C.new_id(kind), "kind": kind, "name": name or (C.conn_name(kind, account) if kind in C.CATALOG and kind != "custom" else "") or (url.split("/")[2]),
            "url": url, "auth": auth, "tools": listed.get("tools") or [], "since": int(time.time()), "status": "ok"}
    if account:
        conn["account"] = account
    return await C.replace_account(db, user_id, conn)


async def _github_login(token: str) -> str:
    """GitHub-brugernavnet til kontoens navn ("" hvis det ikke kan hentes)."""
    try:
        async with await C._http() as client:
            r = await client.get("https://api.github.com/user", headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"})
            login = str((r.json() or {}).get("login") or "") if r.status_code == 200 else ""
            return login if C.re.fullmatch(r"[A-Za-z0-9-]{1,39}", login) else ""
    except Exception:  # noqa: BLE001
        return ""


@router.post("/start")
async def start(body: StartIn, request: Request, user: User = Depends(current_user)):
    from app.services import composio as CP
    cat = C.CATALOG.get(body.kind) or ({"auth": "composio", **CP.PROVIDERS[body.kind]} if body.kind in CP.PROVIDERS else None)
    if not cat:
        raise HTTPException(400, "Ukendt forbindelse")
    from app.infra import zerocost
    ok, why = zerocost.connector_allowed(body.kind, zero_cost=get_settings().zero_cost_mode)
    if not ok:
        raise HTTPException(403, why)
    redirect = _redirect(request)
    async with system_session(SessionLocal) as db:
        if len(await C.load(db, user.id)) >= C.MAX_CONNS:
            raise HTTPException(400, f"Højst {C.MAX_CONNS} forbindelser")
        state = C.pysecrets.token_urlsafe(32)
        try:
            from app.services import composio as CP
            from app.services.appbuilder import secret as _secret
            own = (await _ready(db)).get(cat["auth"], False) if cat["auth"] in ("google", "microsoft", "github") else False
            cp_key = await _secret(db, CP.SECRET) if body.kind in CP.PROVIDERS and not body.token and not own else ""
            if cp_key:
                steps = [k for k, _ in CP.PROVIDERS[body.kind]["toolkits"]]
                return {"auth_url": await _composio_step(db, cp_key, user.id, body.kind, steps, request)}
            if cat["auth"] == "microsoft":
                cid, csec = await _secret(db, "microsoft_oauth_client_id"), await _secret(db, "microsoft_oauth_client_secret")
                if not cid or not csec:
                    raise HTTPException(409, "Microsoft-login er ikke slået til endnu: ejeren registrerer Jarvis én gang hos Microsoft "
                                             f"(se Forbindelser). Omdirigerings-adresse: {redirect}")
                verifier, challenge = C.pkce()
                await C.put_state(db, state, {"user_id": user.id, "kind": "microsoft", "verifier": verifier, "redirect": redirect,
                                              "client_id": cid, "client_secret": csec, "token_endpoint": C.MS_TOKEN, "url": ""})
                return {"auth_url": C.auth_url(C.MS_AUTH, client_id=cid, redirect=redirect, state=state, challenge=challenge, scopes=C.MS_SCOPES)}
            if cat["auth"] == "google":
                from app.services.appbuilder import secret
                cid, csec = await secret(db, "google_oauth_client_id"), await secret(db, "google_oauth_client_secret")
                if not cid or not csec:
                    raise HTTPException(409, "Google er ikke sat op endnu: ejeren laver ét OAuth-klient-id i Google Cloud "
                                             "(Personal mode onboarding) og lægger google_oauth_client_id og google_oauth_client_secret under Konto → Nøgler. "
                                             f"Godkendt redirect-adresse: {redirect}")
                verifier, challenge = C.pkce()
                await C.put_state(db, state, {"user_id": user.id, "kind": body.kind, "verifier": verifier, "redirect": redirect,
                                              "client_id": cid, "client_secret": csec, "token_endpoint": C.GOOGLE_TOKEN, "url": cat.get("url", "")})
                return {"auth_url": C.auth_url(C.GOOGLE_AUTH, client_id=cid, redirect=redirect, state=state, challenge=challenge,
                                               scopes=C.google_scopes(body.kind), google=True)}
            if cat["auth"] == "github" and not body.token:
                from app.services import github_app
                cid, csec = await github_app.oauth_client(db)
                if not cid or not csec:
                    raise HTTPException(409, "GitHub er ikke sat op endnu: ejeren trykker først \"Forbind GitHub\" under Forbindelser "
                                             "(opretter Jarvis' egen GitHub-app). Derefter kan alle logge ind med ét tryk.")
                verifier, challenge = C.pkce()
                await C.put_state(db, state, {"user_id": user.id, "kind": "github", "verifier": verifier, "redirect": redirect,
                                              "client_id": cid, "client_secret": csec, "token_endpoint": C.GITHUB_TOKEN, "url": cat["url"]})
                return {"auth_url": C.auth_url(C.GITHUB_AUTH, client_id=cid, redirect=redirect, state=state, challenge=challenge, scopes=[])}
            if cat["auth"] == "enablebanking":
                if not body.bank:
                    raise HTTPException(400, "Vælg din bank")
                until = (date.today() + timedelta(days=180)).isoformat() + "T00:00:00Z"
                j = await C.eb(db, "POST", "/auth", json={"access": {"valid_until": until}, "aspsp": {"name": body.bank, "country": "DK"},
                                                          "state": state, "redirect_url": redirect, "psu_type": "personal", "language": "da"})
                await C.put_state(db, state, {"user_id": user.id, "kind": "bank", "bank": body.bank})
                return {"auth_url": j["url"]}
            url = C.safe_url(body.url or cat.get("url", ""))
            if body.token:
                conn = await _finish(db, user.id, body.kind, url, {"type": "token", "token": body.token.strip()}, body.name)
                await audit(db, "user", "connect.add", conn["kind"], user_id=user.id)
                return {"done": True, "conn": C.public(conn)}
            try:
                conn = await _finish(db, user.id, body.kind, url, {"type": "none"}, body.name)
                return {"done": True, "conn": C.public(conn)}
            except HTTPException as e:
                if e.status_code != 401:
                    raise
            try:
                await C.mcp(url, "", "initialize")
                www = ""
            except C.AuthNeeded as e:
                www = e.www_auth
            meta = await C.discover(www, url)
            if not meta.get("registration_endpoint"):
                raise HTTPException(409, "Serveren kræver login, men lader ikke Jarvis registrere sig selv. Indsæt en nøgle/et token i stedet.")
            client = await C.register_client(meta["registration_endpoint"], redirect)
            verifier, challenge = C.pkce()
            await C.put_state(db, state, {"user_id": user.id, "kind": body.kind, "verifier": verifier, "redirect": redirect, "url": url,
                                          "name": body.name, "token_endpoint": meta["token_endpoint"], "resource": url, **client})
            return {"auth_url": C.auth_url(meta["authorization_endpoint"], client_id=client["client_id"], redirect=redirect, state=state,
                                           challenge=challenge, scopes=meta.get("scopes", [])[:10], resource=url)}
        except ValueError as e:
            raise HTTPException(400, str(e)) from e


class ImapIn(BaseModel):
    email: str = Field(min_length=5, max_length=200)
    password: str = Field(min_length=4, max_length=200)
    provider: str = Field(default="custom", max_length=20)
    imap_host: str = Field(default="", max_length=200)
    smtp_host: str = Field(default="", max_length=200)
    username: str = Field(default="", max_length=200)


@router.post("/imap")
async def add_imap(body: ImapIn, user: User = Depends(current_user)):
    """Ekstra mailkonto med adgangskode (iCloud, Outlook, one.com …). Login testes, før noget gemmes."""
    from app.services import mail as M
    p = M.PRESETS.get(body.provider)
    if not p:
        raise HTTPException(400, "Ukendt udbyder")
    imap_host, imap_port = (body.imap_host, 993) if body.provider == "custom" else p["imap"]
    smtp_host, smtp_port = (body.smtp_host, 587) if body.provider == "custom" else p["smtp"]
    email = body.email.strip().lower()
    try:
        cfg = {"imap_host": M.check_host(imap_host), "imap_port": imap_port, "smtp_host": M.check_host(smtp_host) if smtp_host else "",
               "smtp_port": smtp_port, "username": (body.username or email).strip(),
               "password": body.password.replace(" ", "") if body.provider in ("gmail", "icloud") else body.password, "email": email}
        await M.test_login(cfg)
    except M.MailError as e:
        raise HTTPException(400, str(e)) from None
    async with system_session(SessionLocal) as db:
        if len(await C.load(db, user.id)) >= C.MAX_CONNS:
            raise HTTPException(400, f"Højst {C.MAX_CONNS} forbindelser")
        conn = {"id": C.new_id("imap"), "kind": "imap", "name": f"Mail – {email}"[:60], "account": email, "auth": {"type": "imap", "cfg": cfg},
                "tools": [], "since": int(time.time()), "status": "ok", "detail": p["label"]}
        await C.replace_account(db, user.id, conn)
        await audit(db, "user", "connect.add", "imap", user_id=user.id)
    return C.public(conn)


@router.get("/banks")
async def banks():
    async with system_session(SessionLocal) as db:
        try:
            j = await C.eb(db, "GET", "/aspsps", params={"country": "DK", "psu_type": "personal"})
        except ValueError as e:
            raise HTTPException(409, str(e)) from e
    return sorted({a["name"] for a in j.get("aspsps") or [] if a.get("name")})


async def _composio_step(db, key: str, user_id: int, provider: str, steps: list[str], request: Request) -> str:
    """Login-link til næste tjeneste i rækken (fx Gmail, så Kalender). Tilstanden gemmes, så tilbagekaldet kan tjekkes."""
    from app.services import composio as CP
    state = C.pysecrets.token_urlsafe(32)
    cb = _redirect(request).replace("/api/connect/callback", "/api/connect/composio/callback") + f"?st={state}"
    try:
        ln = await CP.link(key, user_id, steps[0], cb)
    except CP.ComposioError as e:
        raise HTTPException(502, str(e)) from None
    await C.put_state(db, state, {"user_id": user_id, "kind": provider, "steps": steps, "cid": ln["connected_account_id"],
                                  "via": "composio", "base": cb.split("?")[0]})
    return ln["redirect_url"]


@public_router.get("/composio/callback")
async def composio_callback(request: Request, st: str = "", status: str = "", connected_account_id: str = ""):
    """Tilbage fra Composio (efter login hos Google/Microsoft/GitHub …). Gem forbindelsen, og gå videre til næste tjeneste."""
    from app.services import composio as CP
    from app.services.appbuilder import secret as _secret
    app = get_settings().public_app_url.rstrip("/") + "/"
    back = lambda kind, err="", extra="": RedirectResponse(app + (f"?forbind_fejl={quote(err[:160])}" if err else f"?forbundet={quote(kind)}{extra}") + "#forbindelser", 302)  # noqa: E731
    async with system_session(SessionLocal) as db:
        stt = await C.take_state(db, st) if st else None
        if not stt or stt.get("via") != "composio":
            return back("", "Login-forsøget er udløbet – prøv igen")
        if status and status.lower() != "success":
            return back(stt["kind"], "Login blev afbrudt eller afvist")
        key = await _secret(db, CP.SECRET)
        cid = connected_account_id or stt.get("cid", "")
        try:
            acc = await CP.account(key, cid)
        except CP.ComposioError as e:
            return back(stt["kind"], str(e))
        # Kontoen skal tilhøre netop denne Jarvis-bruger og være aktiv (så ingen kan binde en andens konto til sig)
        if acc.get("user_id") not in (None, CP.user_key(stt["user_id"])) or str(acc.get("status") or "").upper() not in ("ACTIVE", ""):
            return back(stt["kind"], "Forbindelsen blev ikke godkendt")
        steps = list(stt.get("steps") or [])
        toolkit = steps.pop(0) if steps else ((acc.get("toolkit") or {}).get("slug") or "")
        kind = dict(sum((p["toolkits"] for p in CP.PROVIDERS.values()), [])).get(toolkit, toolkit)
        who = await CP.who(key, cid, kind)
        conn = CP.conn_from(kind, cid, who)
        if kind not in ("gmail", "gcal", "outlook"):
            try:
                conn["tools"] = await CP.tools_for(key, toolkit)
            except CP.ComposioError:
                conn["tools"] = []
        await C.replace_account(db, stt["user_id"], conn)
        await audit(db, "user", "connect.add", f"composio:{kind}", user_id=stt["user_id"])
        if steps:                                    # næste tjeneste (fx Kalender efter Gmail) – samme konto vælges hos Google
            try:
                return RedirectResponse(await _composio_step(db, key, stt["user_id"], stt["kind"], steps, request), 302)
            except HTTPException as e:
                return back(stt["kind"], extra=(f"&konto={quote(who)}" if who else "") + f"&mangler={quote(CP.KIND_NAMES.get(steps[0], steps[0]))}")
    return back(stt["kind"], extra=f"&konto={quote(who)}" if who else "")


@public_router.get("/callback")
async def callback(state: str = "", code: str = "", error: str = "", error_description: str = ""):
    app = get_settings().public_app_url.rstrip("/") + "/"
    back = lambda kind, err="", extra="": RedirectResponse(app + (f"?forbind_fejl={quote(err[:160])}" if err else f"?forbundet={quote(kind)}{extra}") + "#forbindelser", 302)  # noqa: E731
    async with system_session(SessionLocal) as db:
        st = await C.take_state(db, state)
        if not st:
            return back("", "Login udløb eller blev afbrudt – prøv igen")
        if error or not code:
            return back(st["kind"], error_description or error or "Afbrudt")
        try:
            if st["kind"] == "bank":
                s = await C.eb(db, "POST", "/sessions", json={"code": code})
                accounts = [{"uid": a["uid"], "name": a.get("name") or a.get("product") or "", "iban": (a.get("account_id") or {}).get("iban", ""),
                             "currency": a.get("currency", "")} for a in s.get("accounts") or [] if a.get("uid")]
                conn = {"id": C.new_id("bank"), "kind": "bank", "name": f"Bank – {st['bank']}", "session_id": s.get("session_id"),
                        "accounts": accounts, "tools": C.BANK_TOOLS, "since": int(time.time()), "status": "ok",
                        "detail": f"{len(accounts)} konti · gyldig til {(s.get('access') or {}).get('valid_until', '')[:10]}"}
                await C.upsert(db, st["user_id"], conn)
            else:
                data = {"grant_type": "authorization_code", "code": code, "redirect_uri": st["redirect"], "client_id": st["client_id"],
                        "code_verifier": st["verifier"]}
                if st.get("client_secret"):
                    data["client_secret"] = st["client_secret"]
                if st.get("resource"):
                    data["resource"] = st["resource"]
                tok = await C.exchange(st["token_endpoint"], data)
                account = C.id_email(tok.pop("id_token", ""))
                auth = {"type": "oauth", **tok, "client_id": st["client_id"], "client_secret": st.get("client_secret", ""),
                        "token_endpoint": st["token_endpoint"], "resource": st.get("resource", "")}
                if st["kind"] == "github":
                    account = await _github_login(tok["access_token"])
                if st["kind"] == "microsoft":                # Outlook: mail + kalender via Microsoft Graph, direkte
                    conn = {"id": C.new_id("outlook"), "kind": "outlook", "name": f"Outlook – {account}"[:60] if account else "Outlook",
                            "account": account, "url": "", "auth": auth, "tools": [], "since": int(time.time()), "status": "ok"}
                    await C.replace_account(db, st["user_id"], conn)
                    await audit(db, "user", "connect.add", "microsoft", user_id=st["user_id"])
                    return back("microsoft", extra=f"&konto={quote(account)}" if account else "")
                if C.CATALOG.get(st["kind"], {}).get("rest") and C.CATALOG[st["kind"]].get("bundle"):  # Google-tal: to REST-forbindelser
                    for k in C.CATALOG[st["kind"]]["bundle"]:
                        await C.replace_account(db, st["user_id"], {"id": C.new_id(k), "kind": k, "name": C.conn_name(k, account),
                                                                    "account": account, "url": "", "auth": dict(auth), "tools": [],
                                                                    "since": int(time.time()), "status": "ok"})
                    await audit(db, "user", "connect.add", st["kind"], user_id=st["user_id"])
                    return RedirectResponse(app + f"?forbundet={quote(st['kind'])}#infrastruktur", 302)
                if C.CATALOG.get(st["kind"], {}).get("rest"):  # Search Console / Analytics: REST-API, intet MCP-værktøjskatalog
                    conn = {"id": C.new_id(st["kind"]), "kind": st["kind"], "name": C.conn_name(st["kind"], account), "account": account,
                            "url": "", "auth": auth, "tools": [], "since": int(time.time()), "status": "ok"}
                    await C.replace_account(db, st["user_id"], conn)
                    await audit(db, "user", "connect.add", st["kind"], user_id=st["user_id"])
                    return back(st["kind"], extra=f"&konto={quote(account)}" if account else "")
                bundle = C.CATALOG.get(st["kind"], {}).get("bundle")
                if bundle:                                   # Google-konto: én godkendelse → alle tjenesterne
                    ok, errors = [], []
                    for k in bundle:
                        try:
                            await _finish(db, st["user_id"], k, C.CATALOG[k]["url"], dict(auth), account=account)
                            ok.append(k)
                        except Exception as e:  # noqa: BLE001 – én tjeneste, der ikke er slået til, må ikke vælte resten
                            errors.append(f"{C.CATALOG[k]['name']}: {getattr(e, 'detail', None) or e}")
                    if not ok:
                        return back(st["kind"], "Google-login lykkedes, men ingen tjenester svarede. " + "; ".join(errors)[:120])
                    await audit(db, "user", "connect.add", f"google:{','.join(ok)}", user_id=st["user_id"])
                    return back(st["kind"], extra=(f"&konto={quote(account)}" if account else "") + (f"&mangler={quote(', '.join(e.split(':')[0] for e in errors))}" if errors else ""))
                await _finish(db, st["user_id"], st["kind"], st["url"], auth, st.get("name", ""), account=account)
            await audit(db, "user", "connect.add", st["kind"], user_id=st["user_id"])
        except HTTPException as e:
            return back(st["kind"], str(e.detail))
        except Exception as e:  # noqa: BLE001
            return back(st["kind"], str(e) or type(e).__name__)
    return back(st["kind"])


@router.delete("/{conn_id}")
async def delete(conn_id: str, user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        conn = next((c for c in await C.load(db, user.id) if c["id"] == conn_id), None)
        if conn and conn.get("via") == "composio":
            from app.services import composio as CP
            from app.services.appbuilder import secret as _secret
            await CP.delete(await _secret(db, CP.SECRET), conn["cid"])
        if not await C.remove(db, user.id, conn_id):
            raise HTTPException(404, "Findes ikke")
        await audit(db, "user", "connect.remove", conn_id, user_id=user.id)
    return {"ok": True}


@router.post("/{conn_id}/refresh")
async def refresh(conn_id: str, user: User = Depends(current_user)):
    """Hent værktøjslisten igen (fx når en tjeneste har fået nye værktøjer)."""
    async with system_session(SessionLocal) as db:
        conn = next((c for c in await C.load(db, user.id) if c["id"] == conn_id), None)
        if not conn:
            raise HTTPException(404, "Findes ikke")
        if conn.get("kind") == "bank":
            return C.public(conn)
        if conn.get("kind") == "imap":
            from app.services import mail as M
            try:
                await M.test_login((conn.get("auth") or {}).get("cfg") or {})
                conn["status"], conn["error"] = "ok", ""
            except Exception as e:  # noqa: BLE001
                conn["status"], conn["error"] = "error", (str(e) or type(e).__name__)[:200]
            await C.upsert(db, user.id, conn)
            return C.public(conn)
        try:
            conn["tools"] = (await C.mcp(conn["url"], await C.fresh_token(db, user.id, conn), "tools/list")).get("tools") or []
            conn["status"], conn["error"] = "ok", ""
        except Exception as e:  # noqa: BLE001
            conn["status"], conn["error"] = "error", (str(e) or type(e).__name__)[:200]
        await C.upsert(db, user.id, conn)
        return C.public(conn)


class CallIn(BaseModel):
    conn: str = Field(max_length=80)                  # id eller navn ("Gmail")
    tool: str = Field(max_length=120)
    args: dict = Field(default_factory=dict)
    confirm: bool = False


@router.post("/call")
async def call(body: CallIn, user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        conns = await C.load(db, user.id)
        n = body.conn.strip().lower()
        conn = next((c for c in conns if c["id"] == body.conn), None) or next((c for c in conns if (c.get("name") or "").lower() == n), None) \
            or next((c for c in conns if n and (n in (c.get("name") or "").lower() or n == c.get("kind"))), None)
        if not conn:
            raise HTTPException(404, f"Ingen forbindelse der hedder '{body.conn}' – forbind den under Kom i gang → Forbindelser")
        try:
            res = await C.call(db, user.id, conn, body.tool, body.args, body.confirm)
        except C.AuthNeeded as e:
            conn["status"], conn["error"] = "login", "Log ind igen"
            await C.upsert(db, user.id, conn)
            raise HTTPException(401, f"{conn.get('name')}: log ind igen under Forbindelser") from e
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        if not res.get("needs_confirm"):
            await audit(db, "user", "connect.call", f"{conn['id']}:{body.tool}", decision="confirmed" if body.confirm else "read", user_id=user.id)
        return {"conn": conn.get("name"), **res}
