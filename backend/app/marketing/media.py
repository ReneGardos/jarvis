"""Mediebiblioteket. Hvert aktiv har virksomhed, kampagne, type, dato, model, prompt, version og godkendelse.

Billeder laves af JARVIS' eksisterende billedgenerator i appen (den vælger model), og gemmes her. Video renderes af medie-motoren
(`MediaProject`). En ny udgave er en ny række med `parent_id`, så den gamle aldrig overskrives.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import time

from sqlalchemy import func, select

from app.marketing.models import MkAsset

KINDS = {"image": "Billede", "video": "Video", "logo": "Logo", "document": "Dokument"}
STATUS = {"requested": "Bestilt", "draft": "Kladde", "approved": "Godkendt", "rejected": "Afvist"}
ASPECTS = ("1:1", "4:5", "9:16", "16:9", "3:2")
MAX_DATA = 2_500_000                       # tegn base64 ≈ 1,8 MB pr. billede
MAX_TOTAL = 150_000_000                    # pr. virksomhed – databasen er ikke et videolager
_DATA = re.compile(r"^data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$")
_MAGIC = {"image/png": b"\x89PNG", "image/jpeg": b"\xff\xd8\xff", "image/webp": b"RIFF"}


def check_data(data: str) -> str:
    """Data-URL → mimetype. Kun rigtige PNG/JPEG/WebP; SVG og HTML afvises, da de kan indeholde kode."""
    if len(data) > MAX_DATA:
        raise ValueError("Billedet er for stort (højst ca. 1,8 MB). Gør det mindre først.")
    m = _DATA.match(data)
    if not m:
        raise ValueError("Kun PNG, JPEG og WebP kan gemmes")
    try:
        raw = base64.b64decode(m.group(2), validate=True)
    except ValueError as e:
        raise ValueError("Billedet kunne ikke læses") from e
    if not raw.startswith(_MAGIC[m.group(1)]):
        raise ValueError("Filen er ikke det billedformat, den siger")
    return m.group(1)


def public(a: MkAsset) -> dict:
    keys = ("id", "campaign_id", "parent_id", "title", "kind", "mime", "url", "media_project_id", "model", "prompt", "aspect", "version", "status",
            "agent", "created_at")
    return {k: getattr(a, k) for k in keys} | {"has_data": bool(a.data), "status_name": STATUS.get(a.status, a.status), "bytes": len(a.data or "") * 3 // 4}


async def add(db, *, title: str = "", kind: str = "image", url: str = "", data: str = "", prompt: str = "", model: str = "", aspect: str = "1:1",
              campaign_id: int | None = None, parent_id: int | None = None, media_project_id: int | None = None, agent: str = "") -> MkAsset:
    if kind not in KINDS:
        raise ValueError(f"Ukendt medietype. Vælg en af: {', '.join(KINDS)}")
    mime = ""
    if url and not re.fullmatch(r"https://[^\s\"'<>]{4,900}", url):
        raise ValueError("Mediets adresse skal begynde med https://")
    if data:
        mime = check_data(data)
        used = await db.scalar(select(func.coalesce(func.sum(func.length(MkAsset.data)), 0))) or 0
        if used + len(data) > MAX_TOTAL:
            raise ValueError("Virksomhedens mediebibliotek er fyldt. Slet noget først.")
    version = 1
    if parent_id:
        old = await db.get(MkAsset, parent_id)
        if old is None:
            raise LookupError("Den tidligere version findes ikke")
        root = old.parent_id or old.id
        version = 1 + (await db.scalar(select(func.max(MkAsset.version)).where((MkAsset.id == root) | (MkAsset.parent_id == root))) or 1)
        parent_id, title, campaign_id = root, title or old.title, campaign_id or old.campaign_id
    ready = bool(url or data or media_project_id)
    a = MkAsset(title=title[:200], kind=kind, url=url, data=data, mime=mime, prompt=prompt[:4000], model=model[:120],
                aspect=aspect if aspect in ASPECTS else "1:1", campaign_id=campaign_id, parent_id=parent_id, media_project_id=media_project_id,
                version=version, agent=agent, status="draft" if ready else "requested")
    db.add(a)
    await db.commit()
    return a


async def fill(db, asset_id: int, *, url: str = "", data: str = "", model: str = "", media_project_id: int | None = None) -> MkAsset:
    """Et bestilt billede er lavet: læg det på bestillingen."""
    a = await db.get(MkAsset, asset_id)
    if a is None:
        raise LookupError("Aktivet findes ikke")
    if a.status != "requested":
        raise ValueError("Aktivet har allerede et indhold. Lav en ny version i stedet.")
    if data:
        a.mime, a.data = check_data(data), data
    elif re.fullmatch(r"https://[^\s\"'<>]{4,900}", url or ""):
        a.url = url
    elif media_project_id and a.kind == "video":
        a.media_project_id = media_project_id
    else:
        raise ValueError("Mangler billedet")
    a.model, a.status = model[:120], "draft"
    await db.commit()
    return a


def _sig(uid: int, aid: int, exp: int) -> str:
    from app.core.config import get_settings
    return hmac.new(get_settings().jwt_secret.encode(), f"mk-asset|{uid}|{aid}|{exp}".encode(), hashlib.sha256).hexdigest()[:40]


def public_url(a: MkAsset, ttl_s: int = 6 * 3600) -> str:
    """Adresse, som platformen kan hente billedet fra. Underskrevet, tidsbegrænset og kun til dette ene billede."""
    if a.url:
        return a.url
    base = os.environ.get("PUBLIC_API_URL", "").rstrip("/")
    if not a.data or not base.startswith("https://"):
        return ""
    exp = int(time.time()) + ttl_s
    return f"{base}/api/marketing/public/asset/{a.user_id}/{a.id}?e={exp}&s={_sig(a.user_id, a.id, exp)}"


def check_sig(uid: int, aid: int, exp: int, sig: str) -> bool:
    return exp > time.time() and hmac.compare_digest(_sig(uid, aid, exp), sig or "")


def decode(a: MkAsset) -> tuple[bytes, str]:
    return base64.b64decode(a.data.split(",", 1)[1]), a.mime
