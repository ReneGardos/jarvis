"""Fælles projekter: hvem må hvad. ALLE ruter går gennem role_in (projekter) og file_for (filer).

Et projekts id er ikke en adgang i sig selv: man skal være ejer eller en deltager, der har sagt ja."""
from __future__ import annotations

import json
import re

from sqlalchemy import or_, select

from app.db.models import ProjectFile, SharedMember, SharedProject, User

KIND = re.compile(r"^[a-z][a-z0-9]{1,19}$")      # appen kender slagsen (tegning, regning, møde …); serveren gemmer dem alle ens
ROLES = {"editor", "viewer"}
ITEM_ID = re.compile(r"^[A-Za-z0-9_.:-]{1,80}$")       # id'er ender i HTML-attributter i appen: aldrig andet end disse tegn
MAX_ITEM = 3_000_000            # Vercel tillader ca. 4,5 MB pr. kald
MAX_PAGE = 3_000_000
MAX_PROJECT = 60_000_000
MAX_ITEMS = 1000
MAX_MEMBERS = 50
PART = 2_500_000
MAX_FILE = 25_000_000           # samme grænse som i appen: det, der kan lægges i et projekt, kan også deles
MAX_FILES_USER = 250_000_000


def size_of(data) -> int:
    return len(json.dumps(data, ensure_ascii=False, default=str).encode())


def can_edit(role: str | None) -> bool:
    return role in ("owner", "editor")


def mine(user: User):
    """Rækker i shared_members, der er denne bruger: på konto-id, eller på mail, når mailen er bekræftet."""
    by_mail = (SharedMember.user_id.is_(None)) & (SharedMember.email == (user.email or "").lower())
    return or_(SharedMember.user_id == user.id, by_mail) if user.email_verified_at else SharedMember.user_id == user.id


async def role_in(db, pid: str, user: User) -> str | None:
    """"owner", "editor", "viewer" eller None (ikke deltager, eller har ikke sagt ja endnu)."""
    p = await db.get(SharedProject, pid)
    if p is None:
        return None
    if p.owner_id == user.id:
        return "owner"
    m = await db.scalar(select(SharedMember).where(SharedMember.project_id == pid, SharedMember.user_id == user.id, SharedMember.status == "active"))
    return m.role if m and m.role in ROLES else None


async def file_for(db, fid: str, user: User) -> ProjectFile | None:
    f = await db.get(ProjectFile, fid)
    if f is None:
        return None
    if f.user_id == user.id or (f.project_id and await role_in(db, f.project_id, user)):
        return f
    return None


def file_refs(data) -> set[str]:
    """Filer, en ting peger på: originalen bag en fil, indhold, der var for stort til ét kald, og bilag (fx 3D-net)."""
    if not isinstance(data, dict):
        return set()
    bilag = data.get("bilag") if isinstance(data.get("bilag"), dict) else {}
    return {str(v) for v in (data.get("fil"), data.get("$stor"), *bilag.values()) if isinstance(v, str) and v}


def parts_for(size: int) -> int:
    return max(1, -(-size // PART))
