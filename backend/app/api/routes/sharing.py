"""Fælles projekter: del et projekt, inviter andre, og hold indholdet ens hos alle. Se app/services/sharing.py for adgangsreglerne."""
from __future__ import annotations

import base64
import binascii
import logging
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import ProjectFile, ProjectFilePart, SharedItem, SharedMember, SharedProject, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.services import accounts, contacts
from app.services import sharing as S
from app.services.audit import audit

log = logging.getLogger("jarvis.sharing")
router = APIRouter(prefix="/api/shared-projects", tags=["sharing"], dependencies=[Depends(current_user)])
files = APIRouter(prefix="/api/project-files", tags=["sharing"], dependencies=[Depends(current_user)])
GONE = "Projektet findes ikke, eller du har ikke adgang til det"


async def _need(db, pid: str, user: User, edit: bool = False, owner: bool = False) -> str:
    role = await S.role_in(db, pid, user)
    if role is None:
        raise HTTPException(404, GONE)
    if owner and role != "owner":
        raise HTTPException(403, "Kun projektets ejer kan gøre det")
    if edit and not S.can_edit(role):
        raise HTTPException(403, "Du kan se projektet, men ikke rette i det")
    return role


def _name(u: User | None, email: str = "") -> str:
    return (u.display_name if u else "") or (u.email if u else email).split("@")[0]


async def _members(db, p: SharedProject) -> list[dict]:
    owner = await db.get(User, p.owner_id)
    rows = (await db.execute(select(SharedMember, User).outerjoin(User, User.id == SharedMember.user_id)
                             .where(SharedMember.project_id == p.id).order_by(SharedMember.id))).all()
    return [{"id": 0, "user_id": p.owner_id, "name": _name(owner), "email": owner.email if owner else "", "role": "owner", "status": "active"},
            *({"id": m.id, "user_id": m.user_id, "name": _name(u, m.email), "email": m.email, "role": m.role, "status": m.status} for m, u in rows)]


@router.get("", summary="Projekter, jeg er med i, og invitationer, der venter på mig")
async def list_projects(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    own = (await db.scalars(select(SharedProject).where(SharedProject.owner_id == user.id))).all()
    rows = (await db.execute(select(SharedMember, SharedProject, User).join(SharedProject, SharedProject.id == SharedMember.project_id)
                             .join(User, User.id == SharedProject.owner_id).where(S.mine(user), SharedProject.owner_id != user.id))).all()
    return {"projects": [{"id": p.id, "name": p.name, "role": "owner", "seq": p.seq, "owner": _name(user)} for p in own]
            + [{"id": p.id, "name": p.name, "role": m.role, "seq": p.seq, "owner": _name(o)} for m, p, o in rows if m.status == "active" and m.user_id == user.id],
            "invites": [{"id": p.id, "name": p.name, "role": m.role, "owner": _name(o)} for m, p, o in rows if m.status == "invited"]}


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


@router.post("")
async def create_project(body: ProjectIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if (user.role or "user") == "restricted":
        raise HTTPException(403, "Din konto kan ikke dele projekter")
    if (await db.scalar(select(func.count()).select_from(SharedProject).where(SharedProject.owner_id == user.id)) or 0) >= 200:
        raise HTTPException(400, "Du kan højst dele 200 projekter")
    p = SharedProject(id=secrets.token_urlsafe(12), owner_id=user.id, name=body.name.strip()[:80] or "Projekt", seq=0)
    db.add(p)
    await db.commit()
    await audit(db, f"user:{user.id}", "project.shared", p.id, user_id=user.id)
    return {"id": p.id, "role": "owner", "seq": 0}


@router.delete("/{pid}", summary="Stop delingen (kun ejeren). De andre mister adgangen med det samme.")
async def stop_sharing(pid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _need(db, pid, user, owner=True)
    await db.execute(delete(SharedProject).where(SharedProject.id == pid))
    await db.commit()
    await audit(db, f"user:{user.id}", "project.unshared", pid, user_id=user.id)
    return {"ok": True}


# ---------------- Deltagere ----------------
class MemberIn(BaseModel):
    email: str = Field(default="", max_length=255)
    user_id: int | None = None            # valgt på listen over folk, man er forbundet med
    role: str = "editor"


@router.get("/{pid}/members")
async def members(pid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _need(db, pid, user)
    return {"members": await _members(db, await db.get(SharedProject, pid))}


async def _push(uid: int, title: str, text: str) -> None:
    """Besked på en brugers egne enheder. Må aldrig få kaldet til at fejle."""
    try:
        from app.services import webpush
        async with user_session(SessionLocal, uid) as udb:
            await webpush.send_to_user(udb, title, text, "/jarvis/", "projekt")
    except Exception as e:  # noqa: BLE001
        log.warning("besked: %s", type(e).__name__)


@router.post("/{pid}/members", summary="Inviter en person på mail. Personen skal selv sige ja i Jarvis.")
async def invite(pid: str, body: MemberIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _need(db, pid, user, owner=True)
    if body.role not in S.ROLES:
        raise HTTPException(400, "Ukendt rolle")
    if body.user_id is not None:
        person = next((x for x in await contacts.people(db, user) if x["user_id"] == body.user_id), None)
        if person is None:
            raise HTTPException(404, "Du er ikke forbundet med personen")
        body.email = person["email"]
    try:
        email = accounts.normalize_email(body.email)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if email == (user.email or "").lower():
        raise HTTPException(400, "Du er allerede med. Det er dit projekt.")
    rows = (await db.scalars(select(SharedMember).where(SharedMember.project_id == pid))).all()
    m = next((x for x in rows if x.email == email), None)
    u = await db.scalar(select(User).where(User.email == email))
    fresh = m is None
    if fresh:
        if len(rows) >= S.MAX_MEMBERS:
            raise HTTPException(400, f"Der kan højst være {S.MAX_MEMBERS} deltagere")
        m = SharedMember(project_id=pid, email=email, role=body.role, status="invited", user_id=u.id if u else None)
        db.add(m)
    else:
        m.role = body.role
    await db.commit()
    p = await db.get(SharedProject, pid)
    await audit(db, f"user:{user.id}", "project.invited", email, details={"project": pid, "role": body.role}, user_id=user.id)
    if fresh and u and u.status == "active":
        await _push(u.id, "Invitation til et projekt", f"{_name(user)} vil dele {p.name} med dig")
    # Om mailen har en konto, siges kun til en administrator – ellers kunne enhver afprøve, hvem der bruger Jarvis
    admin = (user.role or "user") in ("super_admin", "org_admin")
    return {"members": await _members(db, p), **({"account": u is not None} if admin else {})}


class RoleIn(BaseModel):
    role: str


async def _member(db, pid: str, mid: int) -> SharedMember:
    m = await db.scalar(select(SharedMember).where(SharedMember.id == mid, SharedMember.project_id == pid))
    if not m:
        raise HTTPException(404, "Deltageren findes ikke")
    return m


@router.patch("/{pid}/members/{mid}")
async def set_role(pid: str, mid: int, body: RoleIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _need(db, pid, user, owner=True)
    if body.role not in S.ROLES:
        raise HTTPException(400, "Ukendt rolle")
    (await _member(db, pid, mid)).role = body.role
    await db.commit()
    return {"members": await _members(db, await db.get(SharedProject, pid))}


@router.delete("/{pid}/members/{mid}", summary="Fjern en deltager (kun ejeren)")
async def remove_member(pid: str, mid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _need(db, pid, user, owner=True)
    m = await _member(db, pid, mid)
    email = m.email
    await db.delete(m)
    await db.commit()
    await audit(db, f"user:{user.id}", "project.removed", email, details={"project": pid}, user_id=user.id)
    return {"members": await _members(db, await db.get(SharedProject, pid))}


async def _my_row(db, pid: str, user: User) -> SharedMember:
    m = await db.scalar(select(SharedMember).where(SharedMember.project_id == pid, S.mine(user)))
    if not m:
        raise HTTPException(404, GONE)
    return m


@router.post("/{pid}/accept")
async def accept(pid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    m = await _my_row(db, pid, user)
    m.user_id, m.status = user.id, "active"
    await db.commit()
    p = await db.get(SharedProject, pid)
    return {"id": pid, "name": p.name, "role": m.role}


@router.post("/{pid}/leave", summary="Sig nej til en invitation, eller forlad projektet")
async def leave(pid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await db.delete(await _my_row(db, pid, user))
    await db.commit()
    return {"ok": True}


# ---------------- Indhold ----------------
@router.get("/{pid}/items", summary="Alt, der er ændret siden seq. more = hent igen fra den nye seq")
async def get_items(pid: str, since: int = 0, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    role = await _need(db, pid, user)
    heads = (await db.execute(select(SharedItem.id, SharedItem.rev, SharedItem.size)
                              .where(SharedItem.project_id == pid, SharedItem.rev > since).order_by(SharedItem.rev))).all()
    take, total = [], 0
    for i, _rev, size in heads:
        if take and total + size > S.MAX_PAGE:
            break
        take.append(i)
        total += size
    rows = (await db.scalars(select(SharedItem).where(SharedItem.id.in_(take)).order_by(SharedItem.rev))).all() if take else []
    p = await db.get(SharedProject, pid)
    return {"role": role, "name": p.name, "seq": rows[-1].rev if rows else since, "more": len(take) < len(heads), "me": user.id,
            "members": await _members(db, p), "items": [_item(x) for x in rows]}


def _item(x: SharedItem) -> dict:
    return {"kind": x.kind, "id": x.item_id, "title": x.title, "data": None if x.deleted else x.data, "rev": x.rev, "deleted": x.deleted,
            "created_by": x.created_by, "updated_by": x.updated_by, "at": x.updated_at}


class ItemIn(BaseModel):
    kind: str
    id: str
    title: str = Field(default="", max_length=200)
    data: dict | None = None
    base: int = 0
    deleted: bool = False


class ItemsIn(BaseModel):
    items: list[ItemIn] = Field(min_length=1, max_length=100)


@router.put("/{pid}/items", summary="Gem ændringer. En ting, som en anden har ændret imens, afvises med den nye udgave")
async def put_items(pid: str, body: ItemsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _need(db, pid, user, edit=True)
    for it in body.items:
        if not S.KIND.match(it.kind) or not S.ITEM_ID.match(it.id):
            raise HTTPException(400, "Ugyldigt indhold")
        if it.deleted and it.kind == "info":
            raise HTTPException(400, "Projektets oplysninger kan ikke slettes")
    # Projektet låses, så to enheder ikke får samme rev
    p = await db.scalar(select(SharedProject).where(SharedProject.id == pid).with_for_update().execution_options(populate_existing=True))
    if p is None:
        raise HTTPException(404, GONE)
    count, used = (await db.execute(select(func.count(), func.coalesce(func.sum(SharedItem.size), 0))
                                    .where(SharedItem.project_id == pid, SharedItem.deleted.is_(False)))).one()
    out = []
    for it in body.items:
        ref = {"kind": it.kind, "id": it.id}
        size = 0 if it.deleted else S.size_of(it.data)
        if size > S.MAX_ITEM:
            out.append({**ref, "error": f"for stor til at dele ({size // 1_000_000} MB, højst {S.MAX_ITEM // 1_000_000} MB)"})
            continue
        x = await db.scalar(select(SharedItem).where(SharedItem.project_id == pid, SharedItem.kind == it.kind, SharedItem.item_id == it.id))
        if (x.rev if x else 0) != it.base:
            out.append({**ref, "conflict": True})
            continue
        if x is None and it.deleted:
            out.append({**ref, "rev": 0})
            continue
        new = x is None or x.deleted
        if not it.deleted and (used + size - (0 if new else x.size) > S.MAX_PROJECT or (new and count >= S.MAX_ITEMS)):
            out.append({**ref, "error": "der er ikke plads til mere i projektet"})
            continue
        if x is None:
            x = SharedItem(project_id=pid, kind=it.kind, item_id=it.id, created_by=user.id, size=0)
            db.add(x)
        gone = S.file_refs(x.data) - (set() if it.deleted else S.file_refs(it.data))       # filer, tingen ikke længere bruger
        if gone:
            await db.execute(delete(ProjectFile).where(ProjectFile.id.in_(gone), ProjectFile.project_id == pid))
        used += size - (x.size or 0)
        count += (1 if new and not it.deleted else 0) - (1 if it.deleted and not new else 0)
        p.seq += 1
        x.title, x.data, x.size, x.deleted = it.title.strip(), None if it.deleted else it.data, size, it.deleted
        x.rev, x.updated_by, x.updated_at = p.seq, user.id, datetime.now(timezone.utc)
        if it.kind == "info" and isinstance(it.data, dict) and str(it.data.get("name") or "").strip():
            p.name = str(it.data["name"]).strip()[:80]
        await db.flush()
        out.append({**ref, "rev": x.rev})
    await db.commit()
    return {"results": out}


# ---------------- Originale filer (i dele på 2,5 MB) ----------------
class FileIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    size: int = Field(gt=0)
    project_id: str | None = None


class PartIn(BaseModel):
    data: str = Field(max_length=3_600_000)


@files.post("")
async def new_file(body: FileIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if body.size > S.MAX_FILE:
        raise HTTPException(413, f"Filen er for stor til at gemme på serveren (højst {S.MAX_FILE // 1_000_000} MB)")
    if body.project_id:
        await _need(db, body.project_id, user, edit=True)
    have = select(ProjectFilePart.file_id, func.count().label("c")).group_by(ProjectFilePart.file_id).subquery()
    stale = (await db.scalars(select(ProjectFile.id).outerjoin(have, have.c.file_id == ProjectFile.id)
                              .where(ProjectFile.user_id == user.id, ProjectFile.created_at < datetime.now(timezone.utc) - timedelta(days=1),
                                     func.coalesce(have.c.c, 0) < ProjectFile.parts))).all()
    if stale:       # afbrudte uploads
        await db.execute(delete(ProjectFile).where(ProjectFile.id.in_(stale)))
    used = await db.scalar(select(func.coalesce(func.sum(ProjectFile.size), 0)).where(ProjectFile.user_id == user.id))
    if used + body.size > S.MAX_FILES_USER:
        raise HTTPException(413, f"Der er ikke plads til flere originale filer på serveren (højst {S.MAX_FILES_USER // 1_000_000} MB i alt)")
    f = ProjectFile(id=secrets.token_urlsafe(16), user_id=user.id, project_id=body.project_id, name=body.name.strip()[:200], size=body.size, parts=S.parts_for(body.size))
    db.add(f)
    await db.commit()
    return {"id": f.id, "parts": f.parts, "part_size": S.PART}


async def _own_file(db, fid: str, user: User) -> ProjectFile:
    f = await db.get(ProjectFile, fid)
    if f is None or f.user_id != user.id:
        raise HTTPException(404, "Filen findes ikke")
    return f


@files.put("/{fid}/parts/{n}")
async def put_part(fid: str, n: int, body: PartIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    f = await _own_file(db, fid, user)
    try:
        raw = base64.b64decode(body.data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "Ugyldige data")
    want = S.PART if n < f.parts - 1 else f.size - S.PART * (f.parts - 1)
    if not 0 <= n < f.parts or len(raw) != want:
        raise HTTPException(400, "Delen passer ikke til filen")
    x = await db.get(ProjectFilePart, (fid, n))
    if x:
        x.data = raw
    else:
        db.add(ProjectFilePart(file_id=fid, n=n, data=raw))
    await db.commit()
    return {"ok": True}


@files.get("/{fid}")
async def file_info(fid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    f = await S.file_for(db, fid, user)
    have = await db.scalar(select(func.count()).select_from(ProjectFilePart).where(ProjectFilePart.file_id == fid)) if f else 0
    if not f or have < f.parts:
        raise HTTPException(404, "Filen findes ikke")
    return {"id": f.id, "name": f.name, "size": f.size, "parts": f.parts}


@files.get("/{fid}/parts/{n}")
async def get_part(fid: str, n: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    f = await S.file_for(db, fid, user)
    x = await db.get(ProjectFilePart, (fid, n)) if f else None
    if x is None:
        raise HTTPException(404, "Filen findes ikke")
    return {"data": base64.b64encode(x.data).decode()}


class AttachIn(BaseModel):
    project_id: str


@files.post("/{fid}/share", summary="Giv et projekts deltagere adgang til en fil, jeg selv har lagt op")
async def attach(fid: str, body: AttachIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    f = await _own_file(db, fid, user)
    await _need(db, body.project_id, user, edit=True)
    f.project_id = body.project_id
    await db.commit()
    return {"ok": True}


@files.delete("/{fid}")
async def delete_file(fid: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await db.delete(await _own_file(db, fid, user))
    await db.commit()
    return {"ok": True}
