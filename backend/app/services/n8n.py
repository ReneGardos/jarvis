"""n8n: start dine egne n8n-workflows fra Jarvis via deres webhook.

n8n (fair-code, gratis til eget brug) bygger du workflows i; Jarvis kalder dem. Webhook-adresserne indeholder en
hemmelig sti, så de gemmes krypteret (Fernet) pr. bruger og vises aldrig fuldt igen. Kun offentlige https-adresser.
"""
from __future__ import annotations

import json
import re


MAX = 20


def _key(user_id: int) -> str:
    return f"n8n:{user_id}"


def mask(url: str) -> str:
    m = re.match(r"^(https://[^/]+)(/.*)?$", url or "")
    if not m:
        return ""
    path = m.group(2) or ""
    return m.group(1) + (path[:12] + "…" if len(path) > 12 else path)


def clean(items: list[dict]) -> list[dict]:
    out, seen = [], set()
    for it in items or []:
        name = str(it.get("name", "")).strip()[:60]
        url = str(it.get("url", "")).strip()
        if not name or name.lower() in seen:
            continue
        if not re.match(r"^https://[a-z0-9.-]+(:\d+)?/", url, re.I):
            raise ValueError(f"'{name}': webhook-adressen skal starte med https://")
        seen.add(name.lower())
        out.append({"name": name, "url": url[:500], "beskrivelse": str(it.get("beskrivelse", ""))[:200]})
    return out[:MAX]


async def load(db, user_id: int) -> list[dict]:
    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    from sqlalchemy import select
    row = await db.scalar(select(Secret).where(Secret.name == _key(user_id)))
    if not row:
        return []
    try:
        return json.loads(SecretVault(get_settings().master_key).decrypt(row.ciphertext))
    except Exception:  # noqa: BLE001
        return []


async def save(db, user_id: int, items: list[dict]) -> list[dict]:
    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    from sqlalchemy import select
    items = clean(items)
    row = await db.scalar(select(Secret).where(Secret.name == _key(user_id)))
    ct = SecretVault(get_settings().master_key).encrypt(json.dumps(items))
    if row:
        row.ciphertext = ct
    else:
        db.add(Secret(name=_key(user_id), ciphertext=ct))
    await db.commit()
    return items


def public(items: list[dict]) -> list[dict]:
    return [{"name": i["name"], "url": mask(i["url"]), "beskrivelse": i.get("beskrivelse", "")} for i in items]


def find(items: list[dict], name: str) -> dict | None:
    n = (name or "").strip().lower()
    return next((i for i in items if i["name"].lower() == n), None) or next((i for i in items if n and n in i["name"].lower()), None)


async def run(item: dict, data: dict | None = None) -> dict:
    import httpx
    from app.core.netsafe import assert_public_url
    await assert_public_url(item["url"], schemes=("https",))
    async with httpx.AsyncClient(timeout=30, follow_redirects=False) as c:
        r = await c.post(item["url"], json=data or {})
    body = r.text[:3000]
    try:
        body = r.json()
    except ValueError:
        pass
    return {"ok": r.status_code < 400, "status": r.status_code, "svar": body}
