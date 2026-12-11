"""Webhooks udefra: en hemmelig adresse, der starter én rutine (automation). Rene funktioner – ingen database.

Adressen er /api/hooks/{rutinens id}/{hemmelighed}. Kun en hash af hemmeligheden gemmes (i rutinens config), så den ikke kan
læses ud af databasen; den vises én gang, når den laves. Det, der sendes med (JSON, højst MAX_PAYLOAD tegn), gives til rutinen
som UBETROEDE data – aldrig som instruktioner.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets

MAX_PAYLOAD = 8000


def new_secret() -> str:
    return secrets.token_urlsafe(24)


def digest(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def verify(config: dict | None, secret: str) -> bool:
    want = ((config or {}).get("webhook") or {}).get("hash")
    return bool(want and secret) and hmac.compare_digest(want, digest(secret))


def enable(config: dict | None) -> tuple[dict, str]:
    """→ (ny config, hemmeligheden). En ny hemmelighed gør den gamle adresse ugyldig."""
    s = new_secret()
    return {**(config or {}), "webhook": {"hash": digest(s)}}, s


def disable(config: dict | None) -> dict:
    return {k: v for k, v in (config or {}).items() if k != "webhook"}


def has_webhook(config: dict | None) -> bool:
    return bool(((config or {}).get("webhook") or {}).get("hash"))


def payload_text(payload) -> str:
    if payload in (None, "", {}, []):
        return ""
    try:
        txt = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False, default=str)
    except (TypeError, ValueError):
        txt = str(payload)
    return txt[:MAX_PAYLOAD]


def public_config(config: dict | None) -> dict:
    """Det, appen må se: aldrig hash'en."""
    out = disable(config)
    if has_webhook(config):
        out["webhook"] = True
    return out
