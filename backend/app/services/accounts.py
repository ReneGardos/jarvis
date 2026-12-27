"""Konti: registrering, engangstokens, roller og administrationsregler.

Reglerne her er rene funktioner, så de kan testes uden database (tests/test_accounts.py):
* Ingen kan ændre sin egen rolle eller status.
* `org_admin` styrer kun brugere i egen organisation og kan kun give rollerne `user` og `restricted`.
* Kun `super_admin` kan udnævne admins, og den sidste aktive super-admin kan aldrig degraderes eller suspenderes.
"""
from __future__ import annotations

import hashlib
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

EMAIL_RX = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[A-Za-z]{2,}$")
TOKEN_TTL = {"verify_email": timedelta(days=2), "reset_password": timedelta(hours=1), "invite": timedelta(days=7), "contact": timedelta(days=7)}

# Funktioner ejeren kan give eller tage fra en bruger. Chat, tale, opgaver, viden og indstillinger har alle altid.
FEATURES = {
    "agents": "Agenter",
    "firma": "Firma, forretning og regninger",
    "byggeri": "Byggeri og tegning",
    "bolig": "Bolig og marked",
    "web": "Web og kode",
    "mail": "Mail og svar",
    "computer": "Computer (Mac)",
}


def clean_features(value) -> list[str] | None:
    """None = alle funktioner. Ellers en sorteret liste af kendte nøgler (ukendte afvises)."""
    if value is None:
        return None
    if not isinstance(value, list) or any(k not in FEATURES for k in value):
        raise ValueError("Ukendt funktion")
    return sorted(set(value))


def has_feature(role: str, features, key: str) -> bool:
    """Ejer og administratorer har altid alt. En bruger har det, ejeren har givet (None = alt)."""
    if role in ("super_admin", "org_admin"):
        return True
    return features is None or key in features
ROLE_RANK = {"restricted": 0, "user": 1, "org_admin": 2, "super_admin": 3}


def normalize_email(email: str) -> str:
    from app.services.email_service import is_valid   # samme adressekontrol som resten af Jarvis
    e = (email or "").strip().lower()
    if not EMAIL_RX.match(e) or not is_valid(e):
        raise ValueError("Ugyldig e-mailadresse")
    return e


def new_token() -> tuple[str, str]:
    """(token til brugeren, sha256-hash til databasen). Kun hashen gemmes."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_token(raw)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def token_expiry(purpose: str, now: datetime | None = None) -> datetime:
    return (now or datetime.now(timezone.utc)) + TOKEN_TTL[purpose]


def token_valid(row, purpose: str, now: datetime | None = None) -> bool:
    if row is None or row.purpose != purpose or row.used_at is not None:
        return False
    now = now or datetime.now(timezone.utc)
    exp = row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=timezone.utc)
    return exp > now


def initial_status(mode: str) -> str:
    """Status for en ny selvregistreret konto: altid 'pending', indtil admin godkender ('approval') eller e-mailen
    bekræftes ('open'). Uden SMTP kan e-mail ikke bekræftes – så er admin-godkendelse eneste vej."""
    if mode == "closed":
        raise PermissionError("Registrering er lukket – kontakt administratoren")
    return "pending"  # 'approval': admin godkender · 'open': aktiveres når e-mailen bekræftes


def activates_on_verify(mode: str) -> bool:
    return mode == "open"


@dataclass
class Actor:
    id: int
    role: str
    org_id: int | None


@dataclass
class Target:
    id: int
    role: str
    org_id: int | None
    status: str = "active"


def check_admin_change(actor: Actor, target: Target, *, new_role: str | None = None, new_status: str | None = None,
                       active_super_admins: int = 1) -> None:
    """Rejser PermissionError/ValueError hvis ændringen ikke er tilladt."""
    if new_role is not None and new_role not in ROLE_RANK:
        raise ValueError("Ukendt rolle")
    if new_status is not None and new_status not in ("pending", "active", "suspended"):
        raise ValueError("Ukendt status")
    if actor.id == target.id:
        raise PermissionError("Du kan ikke ændre din egen rolle eller status")
    if actor.role == "super_admin":
        pass
    elif actor.role == "org_admin":
        if actor.org_id is None or target.org_id != actor.org_id:
            raise PermissionError("Du kan kun administrere brugere i din egen organisation")
        if ROLE_RANK.get(target.role, 0) >= ROLE_RANK["org_admin"]:
            raise PermissionError("Du kan ikke ændre en anden administrator")
        if new_role is not None and ROLE_RANK[new_role] >= ROLE_RANK["org_admin"]:
            raise PermissionError("Kun en super-admin kan udnævne administratorer")
    else:
        raise PermissionError("Du har ikke adgang til at administrere brugere")
    losing_super = target.role == "super_admin" and target.status == "active" and (
        (new_role is not None and new_role != "super_admin") or (new_status is not None and new_status != "active"))
    if losing_super and active_super_admins <= 1:
        raise PermissionError("Den sidste aktive super-admin kan ikke fjernes")


def can_view_user(actor: Actor, target: Target) -> bool:
    if actor.id == target.id or actor.role == "super_admin":
        return True
    return actor.role == "org_admin" and actor.org_id is not None and actor.org_id == target.org_id
