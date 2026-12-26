"""Forbind en virksomheds konti med ét login i stedet for at kopiere nøgler: Meta (Facebook-side, Instagram, annoncer), LinkedIn og WordPress.

Forløbet er det samme for alle tre:
1. `start` gemmer en engangstilstand (15 min) og giver tjenestens egen loginadresse.
2. Tjenesten sender brugeren tilbage til `/api/marketing/public/login/…`. Koden veksles til tokens her på serveren.
3. Fundne sider og konti lægges krypteret i et *valg*. Kun den browser, der gennemførte login, får valgets id, og kun den bruger og
   virksomhed, der startede, kan bruge det. Så kan ingen lokke en anden til at koble sin konto på en fremmed virksomhed.
4. Brugeren vælger siden, og kontoen gemmes og testes som altid (accounts.py). Tokens sendes aldrig til appen.

Meta og LinkedIn kræver en app hos tjenesten, som ejeren registrerer én gang (nøglerne META_ID osv. nedenfor). WordPress kræver ingenting.
"""
from __future__ import annotations

import asyncio
from datetime import timedelta
from urllib.parse import quote, urlencode, urlsplit

from app.infra import runtime as R
from app.infra.engines.social import GRAPH, LINKEDIN_HEADERS
from app.marketing import accounts as A
from app.marketing.core import now

DIALOG = GRAPH.replace("graph.", "www.") + "/dialog/oauth"
LI_AUTH, LI_TOKEN = "https://www.linkedin.com/oauth/v2/authorization", "https://www.linkedin.com/oauth/v2/accessToken"
META_ID, META_SECRET, META_CONFIG = "meta_app_id", "meta_app_secret", "meta_login_config_id"
LI_ID, LI_SECRET = "linkedin_client_id", "linkedin_client_secret"
LIC_ID, LIC_SECRET = "linkedin_community_client_id", "linkedin_community_client_secret"

META_SCOPES = ("business_management", "pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_read_user_content", "pages_manage_engagement", "instagram_basic", "instagram_content_publish", "instagram_manage_comments")
# LinkedIn afviser hele login'et, hvis appen ikke har ret til bare ét scope. Derfor er profil, side og annoncer hver sin mulighed.
# Kommentarer kræver Community Management API, og LinkedIn kræver, at det er det ENESTE produkt på appen. Derfor er det en app for sig.
KINDS: dict[str, dict] = {
    "meta": {"name": "Facebook og Instagram", "app": "meta", "scopes": META_SCOPES, "platforms": ("facebook", "instagram")},
    "meta_ads": {"name": "Meta Ads", "app": "meta", "scopes": ("ads_management", "ads_read"), "platforms": ("meta_ads",)},
    "linkedin_page": {"name": "LinkedIn-virksomhedsside", "app": "linkedin", "scopes": ("r_organization_admin", "w_organization_social", "r_organization_social"),
                      "platforms": ("linkedin",)},
    "linkedin_community": {"name": "LinkedIn-side med kommentarer", "app": "linkedin_community", "platforms": ("linkedin",), "scopes": (
        "rw_organization_admin", "w_organization_social", "r_organization_social", "w_organization_social_feed", "r_organization_social_feed")},
    "linkedin_ads": {"name": "LinkedIn Ads", "app": "linkedin", "scopes": ("rw_ads", "r_ads_reporting"), "platforms": ("linkedin_ads",)},
    "linkedin_profile": {"name": "Din LinkedIn-profil", "app": "linkedin", "scopes": ("openid", "profile", "w_member_social"), "platforms": ("linkedin",)},
    "wordpress": {"name": "WordPress", "app": "", "scopes": (), "platforms": ("wordpress",)},
}


async def app_keys(db, app: str) -> tuple[str, str]:
    from app.services.appbuilder import secret
    names = {"meta": (META_ID, META_SECRET), "linkedin": (LI_ID, LI_SECRET), "linkedin_community": (LIC_ID, LIC_SECRET)}.get(app)
    return (await secret(db, names[0]), await secret(db, names[1])) if names else ("", "")


async def ready(db) -> dict:
    return {a: all(await app_keys(db, a)) for a in ("meta", "linkedin", "linkedin_community")}


def return_url(wanted: str, allowed: list[str], fallback: str) -> str:
    """Hvor brugeren lander bagefter: siden, de kom fra, men kun hvis dens adresse er en af vores egne. Ren funktion."""
    u = urlsplit(wanted or "")
    if u.scheme in ("https", "http") and f"{u.scheme}://{u.netloc}" in [o.rstrip("/") for o in allowed]:
        return f"{u.scheme}://{u.netloc}{u.path or '/'}"
    return fallback


async def start(db, *, user_id: int, business_id: int, kind: str, redirect_base: str, app_url: str, site: str = "") -> str:
    from app.services import connect as C
    k = KINDS.get(kind)
    if not k:
        raise ValueError("Ukendt login")
    state = C.pysecrets.token_urlsafe(32)
    st = {"mk": "login", "user_id": user_id, "business_id": business_id, "kind": kind, "app_url": app_url}
    if kind == "wordpress":
        site = C.safe_url(site if "://" in (site or "") else f"https://{site}", resolve=False).split("?")[0].split("#")[0].rstrip("/")
        await C.put_state(db, state, {**st, "site": site})
        done = f"{redirect_base}/wordpress/{state}"
        return f"{site}/wp-admin/authorize-application.php?" + urlencode({"app_name": "SUCCESS MARKETING", "success_url": done, "reject_url": f"{done}?rejected=1"})
    cid, sec = await app_keys(db, k["app"])
    if not cid or not sec:
        raise R.AuthError(f"{k['name']}: appen er ikke registreret endnu. Følg de tre trin under Forbind konti.")
    redirect = f"{redirect_base}/callback"
    await C.put_state(db, state, {**st, "redirect": redirect})
    q = {"client_id": cid, "redirect_uri": redirect, "state": state, "response_type": "code"}
    if k["app"].startswith("linkedin"):
        return f"{LI_AUTH}?" + urlencode({**q, "scope": " ".join(k["scopes"])}, quote_via=quote)
    from app.services.appbuilder import secret
    config = await secret(db, META_CONFIG) if kind == "meta" else ""
    return f"{DIALOG}?" + urlencode({**q, **({"config_id": config, "override_default_response_type": "true"} if config else {"scope": ",".join(k["scopes"])})})


# ------------------------------------------------------------------ tjenesternes svar → valg
async def _json(name: str, method: str, url: str, **kw) -> dict:
    from app.infra.engines.social import _http
    r = await _http(method, url, **kw)
    try:
        j = r.json()
    except ValueError:
        j = {}
    if r.status_code >= 300 or not isinstance(j, dict):
        e = j.get("error") if isinstance(j, dict) else None
        why = (e.get("message") if isinstance(e, dict) else None) or (j.get("error_description") or j.get("message") if isinstance(j, dict) else "") or f"fejl {r.status_code}"
        raise R.AuthError(f"{name} sagde nej: {str(why)[:200]}")
    return j


def _choice(platform: str, ident: str, name: str, fields: dict, token: str, *, about: str = "", expires: int = 0) -> dict:
    return {"id": f"{platform}:{ident}", "platform": platform, "name": str(name)[:160], "about": about, "fields": fields, "token": token,
            "expires_at": (now() + timedelta(seconds=expires)).isoformat() if expires else ""}


async def _meta(kind: str, code: str, redirect: str, cid: str, sec: str) -> list[dict]:
    url = f"{GRAPH}/oauth/access_token"
    short = await _json("Meta", "POST", url, data={"client_id": cid, "client_secret": sec, "redirect_uri": redirect, "code": code})
    # Det korte token gælder et par timer. Det lange giver side-tokens uden udløb og 60 dage til annoncer.
    long = await _json("Meta", "POST", url, data={"grant_type": "fb_exchange_token", "client_id": cid, "client_secret": sec, "fb_exchange_token": short["access_token"]})
    tok = long["access_token"]
    if kind == "meta_ads":
        j = await _json("Meta", "GET", f"{GRAPH}/me/adaccounts", token=tok, params={"fields": "account_id,name,currency", "limit": 100})
        return [_choice("meta_ads", a["account_id"], a.get("name") or a["account_id"], {"ad_account_id": a["account_id"]}, tok,
                        about=f"Afregnes i {a.get('currency', '?')}", expires=int(long.get("expires_in") or 5_184_000)) for a in j.get("data") or []]
    j, out = await _json("Meta", "GET", f"{GRAPH}/me/accounts", token=tok, params={"fields": "id,name,access_token,instagram_business_account{id,username}", "limit": 100}), []
    for p in j.get("data") or []:
        if not p.get("access_token"):
            continue
        out.append(_choice("facebook", p["id"], p.get("name") or p["id"], {"page_id": p["id"]}, p["access_token"], about="Facebook-side"))
        if ig := p.get("instagram_business_account"):
            out.append(_choice("instagram", ig["id"], f"@{ig.get('username') or ig['id']}", {"ig_user_id": ig["id"]}, p["access_token"], about=f"Knyttet til {p.get('name', '')}"))
    return out


async def _linkedin(kind: str, code: str, redirect: str, cid: str, sec: str) -> list[dict]:
    t = await _json("LinkedIn", "POST", LI_TOKEN, data={"grant_type": "authorization_code", "code": code, "client_id": cid, "client_secret": sec, "redirect_uri": redirect})
    tok, exp = t["access_token"], int(t.get("expires_in") or 5_184_000)
    if kind == "linkedin_profile":
        me = await _json("LinkedIn", "GET", "https://api.linkedin.com/v2/userinfo", token=tok)
        return [_choice("linkedin", me["sub"], me.get("name") or "Din profil", {"author_urn": f"urn:li:person:{me['sub']}"}, tok, about="Din egen profil", expires=exp)]
    h = LINKEDIN_HEADERS
    if kind == "linkedin_ads":
        j = await _json("LinkedIn", "GET", "https://api.linkedin.com/rest/adAccountUsers?q=authenticatedUser", token=tok, headers=h)
        ids = [str(e.get("account") or "").rsplit(":", 1)[-1] for e in j.get("elements") or [] if e.get("role") != "VIEWER"]
        ids = [i for i in dict.fromkeys(ids) if i.isdigit()][:20]
        got = await asyncio.gather(*(_json("LinkedIn", "GET", f"https://api.linkedin.com/rest/adAccounts/{i}", token=tok, headers=h) for i in ids))
        return [_choice("linkedin_ads", i, x.get("name") or i, {"account_id": i}, tok, about=f"Afregnes i {x.get('currency', '?')}", expires=exp)
                for i, x in zip(ids, got, strict=True)]
    acl = await _json("LinkedIn", "GET", "https://api.linkedin.com/rest/organizationAcls", token=tok, headers=h,
                      params={"q": "roleAssignee", "role": "ADMINISTRATOR", "state": "APPROVED", "count": 50})
    urns = list(dict.fromkeys(e.get("organization") or e.get("organizationTarget") or "" for e in acl.get("elements") or []))
    urns = [u for u in urns if u.startswith("urn:li:organization:")][:20]

    async def name(urn: str) -> str:
        try:
            return (await _json("LinkedIn", "GET", f"https://api.linkedin.com/rest/organizations/{urn.rsplit(':', 1)[1]}", token=tok, headers=h)).get("localizedName") or urn
        except R.TaskError:
            return urn
    return [_choice("linkedin", u.rsplit(":", 1)[1], n, {"author_urn": u}, tok, about="Virksomhedsside", expires=exp) | {"comments": kind == "linkedin_community"}
            for u, n in zip(urns, await asyncio.gather(*(name(u) for u in urns)), strict=True)]


NONE_FOUND = {"meta": "Meta fandt ingen Facebook-sider på din konto. Du skal være administrator for siden og sætte flueben ved den under login.",
              "meta_ads": "Meta fandt ingen annoncekonti på din konto.",
              "linkedin_page": "LinkedIn fandt ingen virksomhedssider, hvor du er administrator.",
              "linkedin_ads": "LinkedIn fandt ingen annoncekonti, hvor du må oprette kampagner."}
NONE_FOUND["linkedin_community"] = NONE_FOUND["linkedin_page"]


async def finish(db, state: str, *, code: str = "", error: str = "", wp: dict | None = None) -> tuple[dict | None, str, str]:
    """Tjenesten har sendt brugeren tilbage. → (tilstand, id på valget, fejl)."""
    from app.services import connect as C
    st = await C.take_state(db, state)
    if not st or st.get("mk") != "login" or (st["kind"] == "wordpress") != (wp is not None):
        return None, "", "Login udløb. Prøv igen."
    try:
        if wp is not None:
            if not wp.get("password") or not wp.get("user_login"):
                return st, "", "WordPress-login blev afbrudt"
            if urlsplit(wp.get("site_url") or st["site"]).hostname not in {urlsplit(st["site"]).hostname, f"www.{urlsplit(st['site']).hostname}"}:
                return st, "", "WordPress svarede for en anden hjemmeside end den, du valgte"
            found = [_choice("wordpress", "site", urlsplit(st["site"]).hostname, {"site_url": st["site"], "username": wp["user_login"]}, wp["password"], about="Hjemmeside")]
        elif not code:
            return st, "", error[:160] or "Login blev afbrudt"
        else:
            cid, sec = await app_keys(db, KINDS[st["kind"]]["app"])
            found = await (_linkedin if st["kind"].startswith("linkedin") else _meta)(st["kind"], code, st["redirect"], cid, sec)
        if not found:
            return st, "", NONE_FOUND.get(st["kind"], "Der blev ikke fundet nogen konti")
    except (R.TaskError, KeyError) as e:
        return st, "", str(e)[:200] if isinstance(e, R.TaskError) else "Tjenesten svarede ikke som ventet"
    pick = C.pysecrets.token_urlsafe(32)
    await C.put_state(db, pick, {"mk": "pick", "user_id": st["user_id"], "business_id": st["business_id"], "kind": st["kind"], "found": found})
    return st, pick, ""


async def _pick(db, user_id: int, business_id: int, pick: str) -> dict:
    """Læs valget uden at bruge det op. Kun for den bruger og virksomhed, der startede login."""
    import time

    from app.services import connect as C
    p = await C._read(db, f"cstate:{pick}") if C.re.fullmatch(r"[A-Za-z0-9_\-]{20,80}", pick or "") else None
    if not p or p.get("mk") != "pick" or p["user_id"] != user_id or p["business_id"] != business_id or time.time() - p.get("at", 0) > 900:
        raise LookupError("Valget er udløbet. Log ind igen.")
    return p


async def choices(db, user_id: int, business_id: int, pick: str) -> dict:
    p = await _pick(db, user_id, business_id, pick)
    return {"kind": p["kind"], "name": KINDS[p["kind"]]["name"], "found": [{k: f[k] for k in ("id", "platform", "name", "about")} for f in p["found"]]}


async def choose(sys_db, db, user_id: int, business_id: int, pick: str, ids: list[str]) -> list[dict]:
    """Gem og test de valgte konti: højst én pr. platform."""
    from app.services import connect as C
    p = await _pick(sys_db, user_id, business_id, pick)
    chosen = [f for f in p["found"] if f["id"] in ids]
    if not chosen:
        raise ValueError("Vælg mindst én konto")
    if len({f["platform"] for f in chosen}) != len(chosen):
        raise ValueError("Vælg kun én konto pr. platform")
    out = []
    for f in chosen:
        row = await A.save(db, f["platform"], f["name"], f["fields"], f["token"])
        if f["expires_at"]:
            row.fields = {**row.fields, "expires_at": f["expires_at"], **({"comments": True} if f.get("comments") else {})}
            await db.commit()
        out.append(A.public(await A.test(db, f["platform"])))
    await C.take_state(sys_db, pick)
    return out
