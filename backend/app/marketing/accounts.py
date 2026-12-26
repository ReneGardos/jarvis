"""Eksterne konti pr. virksomhed. Tokens er krypterede med serverens hovednøgle, sendes aldrig tilbage til appen og logges aldrig.

En virksomheds opslag bruger KUN virksomhedens egen konto. Der er bevidst ingen reserveløsning til brugerens fælles konto (SM-6).
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass

from sqlalchemy import select

from app.infra import runtime as R
from app.infra.engines.social import LINKEDIN_VERSION
from app.marketing.core import now
from app.marketing.models import MkAccount
from app.marketing.scope import business_session

LINKEDIN_ADS_VERSION = LINKEDIN_VERSION
GOOGLE_ADS = "https://googleads.googleapis.com/v25"


@dataclass(frozen=True)
class Spec:
    key: str
    name: str
    group: str
    fields: dict[str, str]          # felt → forklaring
    secret: str                     # hvad tokenet er
    help: str
    extra_secrets: tuple[str, ...] = ()


SPECS: dict[str, Spec] = {s.key: s for s in [
    Spec("facebook", "Facebook-side", "social", {"page_id": "Sidens id"}, "Side-token (Page access token)",
         "Fra Metas udviklerværktøj med pages_manage_posts og pages_read_engagement."),
    Spec("instagram", "Instagram", "social", {"ig_user_id": "Instagram-kontoens id"}, "Adgangstoken fra Meta",
         "Professionel konto, der er knyttet til Facebook-siden. Kræver instagram_content_publish og instagram_manage_comments."),
    Spec("linkedin", "LinkedIn", "social", {"author_urn": "urn:li:organization:… eller urn:li:person:…"}, "Adgangstoken fra LinkedIn",
         "Fra din LinkedIn-app. Virksomhedssider kræver w_organization_social; din egen profil kræver w_member_social. Kommentarer kræver r_organization_social_feed og w_organization_social_feed."),
    Spec("meta_ads", "Meta Ads", "ads", {"ad_account_id": "Annoncekontoens id (kun tal)"}, "Adgangstoken med ads_management",
         "Fra Business Manager. Annoncekroner betales direkte til Meta."),
    Spec("google_ads", "Google Ads", "ads", {"customer_id": "Kunde-id (10 cifre)", "login_customer_id": "Administrator-id (hvis brugt)",
                                          "client_id": "OAuth-klient-id"},
         "Refresh token", "Kræver et developer token, som Google har godkendt.", ("developer_token", "client_secret")),
    Spec("linkedin_ads", "LinkedIn Ads", "ads", {"account_id": "Annoncekontoens id (kun tal)"}, "Adgangstoken med rw_ads og r_ads_reporting",
         "Kræver adgang til LinkedIns Advertising API."),
    Spec("wordpress", "WordPress", "website", {"site_url": "https://…", "username": "Brugernavn"}, "Application Password",
         "Lav en Application Password under din profil i WordPress. Bruges til at lægge artikler og godkendte rettelser på siden."),
]}
OPTIONAL = {"login_customer_id"}
_DIGITS = {"page_id", "ig_user_id", "ad_account_id", "customer_id", "login_customer_id", "account_id"}


def check_fields(platform: str, raw: dict) -> dict:
    """Felterne indgår i adresser hos tjenesterne, så formatet er stramt. Ren funktion."""
    spec = SPECS.get(platform)
    if not spec:
        raise ValueError("Ukendt platform")
    out = {}
    for k, label in spec.fields.items():
        v = str((raw or {}).get(k) or "").strip()
        if k in _DIGITS:
            v = v.removeprefix("act_").replace("-", "").replace(" ", "")
            if v and not re.fullmatch(r"\d{3,25}", v):
                raise ValueError(f"{label}: kun tal")
        if not v and k not in OPTIONAL:
            raise ValueError(f"Mangler: {label}")
        if k == "author_urn" and not re.fullmatch(r"urn:li:(organization|person):[A-Za-z0-9_-]{3,60}", v):
            raise ValueError("LinkedIn-id'et skal ligne urn:li:organization:12345")
        if k == "site_url":
            v = v.rstrip("/")
            if not re.fullmatch(r"https://[A-Za-z0-9.-]+(/[\w./-]*)?", v):
                raise ValueError("WordPress-adressen skal begynde med https://")
        out[k] = v[:200]
    return out


def _vault():
    from app.core.config import get_settings
    from app.core.security import SecretVault
    return SecretVault(get_settings().master_key)


def public(a: MkAccount) -> dict:
    return {"id": a.id, "platform": a.platform, "name": a.name, "fields": {k: v for k, v in (a.fields or {}).items()}, "status": a.status,
            "error": a.error, "checked_at": a.checked_at}


async def save(db, platform: str, name: str, fields: dict, token: str, extra: dict | None = None) -> MkAccount:
    spec, clean = SPECS.get(platform), check_fields(platform, fields)
    token = (token or "").strip()
    row = await db.scalar(select(MkAccount).where(MkAccount.platform == platform))
    if len(token) < 12 and not row:
        raise ValueError(f"Indsæt {spec.secret.lower()}")
    if token and len(token) >= 12:
        sec = {"token": token}
        for k in spec.extra_secrets:
            v = str((extra or {}).get(k) or "").strip()
            if not v:
                raise ValueError(f"Mangler: {k}")
            sec[k] = v
        cipher = _vault().encrypt(json.dumps(sec))
    else:
        cipher = row.ciphertext
    if row is None:
        row = MkAccount(platform=platform)
        db.add(row)
    row.name, row.fields, row.ciphertext, row.status, row.error = (name or spec.name)[:160], clean, cipher, "untested", ""
    await db.commit()
    return row


async def load(db, platform: str) -> dict:
    """{"token", …felter} for den virksomhed, sessionen er låst til. AuthError, hvis kontoen mangler."""
    row = await db.scalar(select(MkAccount).where(MkAccount.platform == platform))
    if row is None:
        raise R.AuthError(f"{SPECS[platform].name} er ikke forbundet for denne virksomhed. Forbind kontoen under Indstillinger.")
    return {**json.loads(_vault().decrypt(row.ciphertext)), **(row.fields or {})}


async def for_business(user_id: int, business_id: int, platform: str) -> dict:
    from app.db.session import SessionLocal
    async with business_session(SessionLocal, user_id, business_id) as db:
        return await load(db, platform)


async def google_ads_token(acc: dict) -> str:
    from app.infra.engines.social import _http
    r = await _http("POST", "https://oauth2.googleapis.com/token", data={"grant_type": "refresh_token", "refresh_token": acc["token"],
                                                                       "client_id": acc["client_id"], "client_secret": acc["client_secret"]})
    if r.status_code >= 300:
        raise R.AuthError("Google afviste login til Google Ads. Lav et nyt refresh token.")
    return r.json()["access_token"]


def google_headers(acc: dict) -> dict:
    h = {"developer-token": acc["developer_token"]}
    if acc.get("login_customer_id"):
        h["login-customer-id"] = acc["login_customer_id"]
    return h


async def probe(platform: str, acc: dict) -> str:
    """Et læsekald mod den rigtige tjeneste. → kontoens navn. Fejler med tjenestens egen forklaring."""
    from app.infra.engines.social import GRAPH, _http
    if platform == "facebook":
        r = await _http("GET", f"{GRAPH}/{acc['page_id']}", params={"fields": "name", "access_token": acc["token"]})
    elif platform == "instagram":
        r = await _http("GET", f"{GRAPH}/{acc['ig_user_id']}", params={"fields": "username", "access_token": acc["token"]})
    elif platform == "linkedin":
        if ":organization:" in acc["author_urn"]:
            r = await _http("GET", f"https://api.linkedin.com/rest/organizations/{acc['author_urn'].rsplit(':', 1)[1]}", token=acc["token"],
                            headers={"LinkedIn-Version": LINKEDIN_ADS_VERSION, "X-Restli-Protocol-Version": "2.0.0"})
        else:
            r = await _http("GET", "https://api.linkedin.com/v2/userinfo", token=acc["token"])
    elif platform == "meta_ads":
        r = await _http("GET", f"{GRAPH}/act_{acc['ad_account_id']}", params={"fields": "name,currency", "access_token": acc["token"]})
    elif platform == "google_ads":
        tok = await google_ads_token(acc)
        r = await _http("POST", f"{GOOGLE_ADS}/customers/{acc['customer_id']}/googleAds:search", token=tok, headers=google_headers(acc),
                        json={"query": "SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1"})
    elif platform == "linkedin_ads":
        r = await _http("GET", f"https://api.linkedin.com/rest/adAccounts/{acc['account_id']}", token=acc["token"],
                        headers={"LinkedIn-Version": LINKEDIN_ADS_VERSION, "X-Restli-Protocol-Version": "2.0.0"})
    else:
        from app.marketing.website import wp
        r = await wp(acc, "GET", "users/me")
    if r.status_code >= 300:
        raise R.AuthError(f"{SPECS[platform].name} svarede {r.status_code}: {r.text[:200]}")
    j = r.json() if isinstance(r.json(), dict) else {}
    if platform == "google_ads":
        j = ((j.get("results") or [{}])[0]).get("customer") or {}
    currency = j.get("currency") or j.get("currencyCode") or ""
    if currency and currency != "DKK":
        raise R.PermanentError(f"Annoncekontoen afregner i {currency}. Lofterne i SUCCESS MARKETING er i DKK, så kontoen kan ikke bruges.")
    return str(j.get("name") or j.get("username") or j.get("descriptiveName") or j.get("localizedName") or SPECS[platform].name)[:160]


async def test(db, platform: str) -> MkAccount:
    acc = await load(db, platform)
    row = await db.scalar(select(MkAccount).where(MkAccount.platform == platform))
    try:
        row.name, row.status, row.error = await probe(platform, acc), "ok", ""
    except R.TaskError as e:
        row.status, row.error = "error", str(e)[:500]
    row.checked_at = now()
    await db.commit()
    return row
