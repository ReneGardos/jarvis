"""Feedback på Jarvis: alle med login (og folk med ejerens feedback-link) kan melde fejl og ønsker; ejeren får én arbejdsliste.

Gemmes i settings (ingen migration): "fb:{id}" pr. melding, "fbimg:{id}" for et skærmbillede og "fblink" for det åbne link.
Alt, der kommer ind, er ubetroede data: det vises som ren tekst, og intet bygges, før ejeren selv har læst og sendt det videre.
"""
from __future__ import annotations

import base64
import re
import secrets
from datetime import datetime, timedelta, timezone

PREFIX, IMG, LINK = "fb:", "fbimg:", "fblink"
KINDS = {"fejl": "Fejl", "ide": "Idé", "ros": "Ros"}
STATUS = {"ny": "Ny", "igang": "I gang", "loest": "Løst", "nej": "Bliver ikke lavet"}
MAX_TEXT, MAX_ITEMS, MAX_IMG = 3000, 1000, 450_000
PUBLIC_PER_HOUR = 40
_ID = re.compile(r"^[a-z0-9]{20}$")
_CTRL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return "".join(secrets.choice("abcdefghijkmnpqrstuvwxyz23456789") for _ in range(20))


def valid_id(x: str) -> bool:
    return bool(_ID.match(x or ""))


def clean(s, limit: int, line: bool = False) -> str:
    s = _CTRL.sub("", str(s or "").replace("\r\n", "\n").replace("\r", "\n")).strip()
    return (re.sub(r"\s+", " ", s) if line else s)[:limit]


def image_ok(data: str | None) -> bool:
    """Kun rigtige JPEG/PNG/WebP-billeder som data-URL. SVG afvises (kan indeholde kode)."""
    m = re.match(r"^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$", data or "")
    if not m or len(data) > MAX_IMG:
        return False
    try:
        head = base64.b64decode(m[2][:64])
    except ValueError:
        return False
    return {"jpeg": head.startswith(b"\xff\xd8\xff"), "png": head.startswith(b"\x89PNG"), "webp": head[:4] == b"RIFF" and head[8:12] == b"WEBP"}[m[1]]


def make(body: dict, *, user_id: int | None, name: str, now: datetime) -> dict:
    """En melding klar til at gemme. Afsenderen kommer fra login – aldrig fra det, der er skrevet i kaldet."""
    kind = body.get("kind") if body.get("kind") in KINDS else "ide"
    return {"kind": kind, "text": clean(body.get("text"), MAX_TEXT), "page": clean(body.get("page"), 40, True), "page_name": clean(body.get("page_name"), 80, True),
            "device": clean(body.get("device"), 120, True), "version": clean(body.get("version"), 40, True), "errors": clean(body.get("errors"), 1200) if kind == "fejl" else "",
            "user_id": user_id, "name": clean(name, 80, True) or "Ukendt", "contact": clean(body.get("contact"), 120, True) if user_id is None else "",
            "status": "ny", "title": "", "reply": "", "note": "", "image": False, "ts": now.isoformat(), "updated": now.isoformat()}


def view(fid: str, v: dict, *, owner: bool) -> dict:
    keys = ["kind", "text", "page", "page_name", "status", "reply", "ts", "updated", "image"]
    if owner:
        keys += ["name", "contact", "device", "version", "errors", "title", "note", "built"]
    out = {"id": fid, **{k: v.get(k) for k in keys}}
    if owner:
        out["outside"] = v.get("user_id") is None
    return out


def change(v: dict, body: dict, now: datetime) -> dict:
    out = dict(v)
    if body.get("status") in STATUS:
        out["status"] = body["status"]
    for k, n in (("title", 120), ("reply", 1000), ("note", 2000)):
        if isinstance(body.get(k), str):
            out[k] = clean(body[k], n, k == "title")
    if out != v:
        out["updated"] = now.isoformat()
    return out


def message_for_sender(old: dict, new: dict) -> tuple[str, str] | None:
    """Besked til den, der meldte: kun når der er sket noget, de har glæde af."""
    what = f"“{clean(new.get('text'), 80, True)}”"
    if new["status"] != old["status"] and new["status"] in ("loest", "nej"):
        return ("Din feedback er løst" if new["status"] == "loest" else "Svar på din feedback"), (new.get("reply") or what)
    if new.get("reply") and new["reply"] != old.get("reply"):
        return "Svar på din feedback", new["reply"]
    return None


def too_many_public(values: list[dict], now: datetime) -> bool:
    limit = (now - timedelta(hours=1)).isoformat()
    return sum(1 for v in values if v.get("user_id") is None and v.get("ts", "") > limit) >= PUBLIC_PER_HOUR
