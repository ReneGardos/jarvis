"""Beskeder fra ejerens hjemmesider (Webstudiet): en kontaktformular på en udgivet side sender til Jarvis.

Adressen /api/form/{id} står i sidens kildekode og er derfor offentlig. Den kan kun aflevere en besked – aldrig læse noget.
Alt, der kommer ind, er ubetroede data: det gemmes og vises som ren tekst og sendes ikke til nogen AI eller agent.
Gemmes i settings under "siteform:{id}" (ingen migration): højst 200 beskeder pr. formular.
"""
from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl

PREFIX = "siteform:"
MAX_BODY = 20_000
MAX_FIELDS = 15
MAX_VALUE = 3_000
KEEP = 200
PER_HOUR = 40
MAX_FORMS = 30
HONEYPOT = "_hjemmeside"          # usynligt felt: kun robotter udfylder det
_ID = re.compile(r"^[a-z0-9]{20}$")
_CTRL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]")


def new_id() -> str:
    return "".join(secrets.choice("abcdefghijkmnpqrstuvwxyz23456789") for _ in range(20))


def valid_id(fid: str) -> bool:
    return bool(_ID.match(fid or ""))


def _clean(s: str, limit: int) -> str:
    return _CTRL.sub("", s.replace("\r\n", "\n").replace("\r", "\n")).strip()[:limit]


def parse_body(raw: bytes) -> tuple[dict[str, str], bool]:
    """Formularens felter → (felter, er_robot). Kun almindelige formulardata (ingen filer)."""
    out: dict[str, str] = {}
    bot = False
    for k, v in parse_qsl(raw[:MAX_BODY].decode("utf-8", "replace"), keep_blank_values=False, max_num_fields=60):
        if k == HONEYPOT:
            bot = bot or bool(v.strip())
            continue
        name = _clean(k, 40).replace("\n", " ")
        val = _clean(v, MAX_VALUE)
        if name and val and not name.startswith("_") and len(out) < MAX_FIELDS:
            out[name] = f"{out[name]}, {val}"[:MAX_VALUE] if name in out else val
    return out, bot


def too_many(messages: list[dict], now: datetime) -> bool:
    limit = (now - timedelta(hours=1)).isoformat()
    return sum(1 for m in messages if m.get("ts", "") > limit) >= PER_HOUR


def add_message(value: dict, fields: dict[str, str], page: str, now: datetime) -> dict:
    msgs = list(value.get("messages") or [])
    msgs.append({"id": secrets.token_hex(6), "ts": now.isoformat(), "fields": fields, "page": _clean(page, 200), "read": False})
    return {**value, "messages": msgs[-KEEP:]}


def summary(fields: dict[str, str]) -> str:
    return "\n".join(f"{k}: {v[:160]}" for k, v in list(fields.items())[:5])[:500]


def public(fid: str, value: dict, base: str) -> dict:
    msgs = list(reversed(value.get("messages") or []))
    return {"id": fid, "name": value.get("name") or "", "enabled": value.get("enabled", True), "url": f"{base}/api/form/{fid}",
            "messages": msgs, "unread": sum(1 for m in msgs if not m.get("read"))}


def utcnow() -> datetime:
    return datetime.now(timezone.utc)
