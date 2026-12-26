"""Fjernsyn som skærm: parring med kode, fjernsynets eget login og postkassen mellem fjernsyn og telefon. Se app/services/tv.py."""
from __future__ import annotations

import hmac
import secrets
import time
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import client_ip, current_user
from app.core.config import get_settings
from app.core.ratelimit import DEFAULT_WINDOW
from app.core.security import create_token
from app.db.models import AuthSession, Device, NetworkDevice, TvLink, TvMsg, User
from app.db.session import SessionLocal, get_db
from app.services import devices as dv
from app.services import network as nw
from app.services import tv as T
from app.services.audit import audit

router = APIRouter(prefix="/api/tv", tags=["tv"])


async def _close(db: AsyncSession, link: TvLink) -> None:
    """Luk forbindelsen: fjernsynets login dør straks, og posten slettes."""
    link.status, link.code_hash, link.secret_hash = "closed", "", ""
    if link.session_id:
        await db.execute(update(AuthSession).where(AuthSession.id == link.session_id).values(revoked=True))
    await db.execute(delete(TvMsg).where(TvMsg.link_id == link.id))


async def _tidy(db: AsyncSession) -> None:
    now = T.now()
    await db.execute(delete(TvLink).where(TvLink.status == "pending", TvLink.expires_at < now))
    await db.execute(delete(TvLink).where(TvLink.status == "closed", TvLink.created_at < now - timedelta(days=7)))
    await db.execute(delete(TvMsg).where(TvMsg.at < now - T.MSG_TTL))
    # Ja sagt på telefonen, men fjernsynet hentede aldrig sit login – eller login er udløbet
    stale = select(TvLink).where(TvLink.status == "linked", ((TvLink.session_id == "") & (TvLink.linked_at < now - timedelta(minutes=5))) | ((TvLink.session_id != "") & (TvLink.expires_at < now)))
    for link in (await db.scalars(stale)).all():
        await _close(db, link)


async def _mine(db: AsyncSession, lid: int, user: User) -> TvLink:
    link = await db.get(TvLink, lid)
    if not link or link.user_id != user.id:
        raise HTTPException(404, "Fjernsynet findes ikke")
    if link.status != "linked":
        raise HTTPException(410, "Forbindelsen til fjernsynet er lukket")
    return link


async def _room(db: AsyncSession, user: User) -> None:
    """Gør plads til et fjernsyn mere: de ældste forbindelser lukkes, når loftet er nået."""
    await _tidy(db)
    mine = (await db.scalars(select(TvLink).where(TvLink.user_id == user.id, TvLink.status == "linked").order_by(TvLink.id))).all()
    for old in mine[: max(0, len(mine) - T.MAX_LINKS + 1)]:
        await _close(db, old)


def _may_cast(user: User) -> bool:
    from app.services.accounts import has_feature
    return has_feature(user.role or "user", getattr(user, "features", None), "computer")


# ------------------------------------------------------------------ fjernsynet, før det er logget ind
class StartIn(BaseModel):
    name: str = Field(default="", max_length=60)


@router.post("/start", summary="Fjernsynet beder om en kode at vise på skærmen")
async def start(body: StartIn, request: Request, db: AsyncSession = Depends(get_db)):
    ip = client_ip(request)
    if DEFAULT_WINDOW.hit(f"tvstart:{ip}", ((20, 600.0),)) > 0:
        raise HTTPException(429, "For mange forsøg – vent lidt")
    await _tidy(db)
    for _ in range(6):
        code = T.new_code()
        if not await db.scalar(select(TvLink.id).where(TvLink.code_hash == T.sha(code), TvLink.status == "pending")):
            break
    secret = T.new_secret()
    link = TvLink(status="pending", code_hash=T.sha(code), secret_hash=T.sha(secret), name=T.tv_name(request.headers.get("user-agent", ""), body.name),
                  ip=ip, expires_at=T.now() + T.CODE_TTL)
    db.add(link)
    await db.commit()
    return {"id": link.id, "code": code, "secret": secret, "name": link.name, "expires_in": int(T.CODE_TTL.total_seconds())}


class WaitIn(BaseModel):
    secret: str = Field(min_length=10, max_length=100)


@router.post("/{lid}/wait", summary="Fjernsynet spørger, om telefonen har sagt ja – og får så sit eget login (kun én gang)")
async def wait(lid: int, body: WaitIn, request: Request, db: AsyncSession = Depends(get_db)):
    link = await db.get(TvLink, lid)
    if not link or not link.secret_hash or not hmac.compare_digest(link.secret_hash, T.sha(body.secret)):
        raise HTTPException(404, "Ukendt fjernsyn – hent en ny kode")
    now = T.now()
    if link.status == "pending":
        if link.expires_at < now:
            raise HTTPException(410, "Koden er udløbet – hent en ny")
        return {"status": "pending", "expires_in": int((link.expires_at - now).total_seconds())}
    if link.status != "linked" or link.session_id or not link.user_id:
        raise HTTPException(410, "Forbindelsen er lukket – hent en ny kode")
    user = await db.get(User, link.user_id)
    if not user or (user.status or "active") != "active":
        raise HTTPException(410, "Kontoen er ikke aktiv")
    s = get_settings()
    sid = secrets.token_urlsafe(32)
    db.add(AuthSession(id=sid, user_id=user.id, user_agent=("Fjernsyn: " + link.name)[:300], ip=client_ip(request), expires_at=now + T.TV_LOGIN))
    link.session_id, link.secret_hash, link.seen_at, link.expires_at = sid, "", now, now + T.TV_LOGIN          # hemmeligheden kan ikke bruges igen
    from app.api.routes.auth import _me
    out = {"status": "linked", "access_token": create_token(user.id, sid, s.jwt_secret, int(T.TV_LOGIN.total_seconds() // 60)), "user": _me(user), "link": link.id, "name": link.name, "phone": link.phone}
    await db.commit()
    return out


# ------------------------------------------------------------------ telefonen (logget ind)
class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=20)
    phone: str = Field(default="", max_length=60)


async def _pending(db: AsyncSession, user: User, code: str) -> TvLink:
    if DEFAULT_WINDOW.hit(f"tvcode:{user.id}", ((15, 600.0),)) > 0:
        raise HTTPException(429, "For mange forsøg – vent 10 minutter")
    link = await db.scalar(select(TvLink).where(TvLink.code_hash == T.sha(T.normalize_code(code)), TvLink.status == "pending"))
    if not link or link.expires_at < T.now():
        raise HTTPException(400, "Koden er forkert eller udløbet. Se koden på fjernsynet og prøv igen.")
    return link


@router.post("/look", summary="Hvilket fjernsyn hører koden til? (vises, før man siger ja)")
async def look(body: CodeIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    link = await _pending(db, user, body.code)
    return {"name": link.name, "expires_in": int((link.expires_at - T.now()).total_seconds())}


@router.post("/claim", summary="Telefonen siger ja: fjernsynet må vise min Jarvis")
async def claim(body: CodeIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    link = await _pending(db, user, body.code)
    await _room(db, user)
    link.user_id, link.status, link.code_hash, link.linked_at = user.id, "linked", "", T.now()
    link.phone = " ".join(body.phone.split())[:60]
    out = T.link_dict(link)
    await audit(db, "user", "tv.link", link.name, "allow", ip=client_ip(request), user_id=user.id, commit=False)
    await db.commit()
    return out


@router.get("", summary="Mine fjernsyn")
async def links(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _tidy(db)
    rows = (await db.scalars(select(TvLink).where(TvLink.user_id == user.id, TvLink.status == "linked").order_by(TvLink.id.desc()))).all()
    out = [T.link_dict(r) for r in rows]
    await db.commit()
    return out


@router.delete("/{lid}", summary="Afbryd fjernsynet: det bliver logget af med det samme")
async def unlink(lid: int, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    link = await _mine(db, lid, user)
    name = link.name
    await _close(db, link)
    await audit(db, "user", "tv.unlink", name, "allow", ip=client_ip(request), user_id=user.id, commit=False)
    await db.commit()
    for role in T.ROLES:
        T.hub.ring(lid, role)
    return {"ok": True}


# ------------------------------------------------------------------ cast: fjernsynet starter selv (gennem hjemmebasen eller en computer)
@router.get("/targets", summary="Fjernsyn og computere, Jarvis selv kan starte på – som listen, når man caster fra en tv-app")
async def targets(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not _may_cast(user):
        return []
    out = []
    bridges = {b.id: b for b in (await db.scalars(select(Device).where(Device.status == "active"))).all()}
    for nd in (await db.scalars(select(NetworkDevice).where(NetworkDevice.hidden.is_(False), NetworkDevice.category == "tv").order_by(NetworkDevice.id))).all():
        way, b = T.page_way(nd.protocols), bridges.get(nd.bridge_id)
        if not way or b is None:
            continue
        old = way != "LG" and dv.version_tuple(b.version or "0") < dv.version_tuple(T.CAST_HELPER)
        ready = bool(nd.online) and nw.bridge_online(b) and "net_play" in (b.capabilities or []) and "play_url" in (nd.capabilities or []) and not old
        why = "" if ready else ("Hjemmebasen er offline" if not nw.bridge_online(b) else "Hjemmebasen opdaterer sig selv – prøv igen om lidt" if old or "play_url" not in (nd.capabilities or [])
                               else "Fjernsynet er slukket")
        out.append({"kind": "net", "id": nd.id, "name": nw.display_name(nd), "way": way, "ready": ready, "why": why})
    for d in bridges.values():
        if d.platform in (*dv.PHONE_PLATFORMS, "cloud") or "open_url" not in (d.capabilities or []):
            continue
        on = dv.is_online(d.last_seen_at)
        out.append({"kind": "pc", "id": d.id, "name": d.name, "way": "Computer", "ready": on, "why": "" if on else "Computeren er slukket eller offline"})
    return out


class CastIn(BaseModel):
    kind: str = Field(pattern="^(net|pc)$")
    id: int
    base: str = Field(min_length=8, max_length=200)
    phone: str = Field(default="", max_length=60)


@router.post("/cast", summary="Start Jarvis på et fjernsyn eller en computer: enheden åbner siden og er forbundet med det samme, uden kode")
async def cast(body: CastIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not _may_cast(user):
        raise HTTPException(403, "Du har ikke adgang til at styre enheder. Spørg ejeren.")
    if DEFAULT_WINDOW.hit(f"tvcast:{user.id}", ((12, 60.0), (120, 3600.0))) > 0:
        raise HTTPException(429, "For mange forsøg – vent lidt")
    if not T.base_ok(body.base, get_settings().allowed_origins):
        raise HTTPException(400, "Ukendt adresse til appen")
    nd = b = None
    if body.kind == "net":
        nd = await db.get(NetworkDevice, body.id)
        b = await db.get(Device, nd.bridge_id) if nd else None
        if not nd or not b or b.status != "active" or not T.page_way(nd.protocols):
            raise HTTPException(404, "Fjernsynet findes ikke")
        if not nw.bridge_online(b):
            raise HTTPException(409, f"Hjemmebasen “{b.name}” er offline – computeren derhjemme skal være tændt og på nettet")
        name = nw.display_name(nd)
    else:
        b = await db.get(Device, body.id)
        if not b or b.status != "active" or "open_url" not in (b.capabilities or []):
            raise HTTPException(404, "Computeren findes ikke")
        if not dv.is_online(b.last_seen_at):
            raise HTTPException(409, f"{b.name} er slukket eller offline")
        name = b.name
    await _room(db, user)
    now, secret = T.now(), T.new_secret()
    # Forbindelsen er godkendt på forhånd (det er dig selv, der trykker). Siden henter sit login med engangsnøglen i adressen.
    link = TvLink(user_id=user.id, status="linked", code_hash="", secret_hash=T.sha(secret), name=name[:60], phone=" ".join(body.phone.split())[:60],
                  ip=client_ip(request), expires_at=now + T.CODE_TTL, linked_at=now)
    db.add(link)
    await db.flush()
    lid, url = link.id, T.tv_page(body.base, link.id, secret)
    await audit(db, "user", "tv.cast", name, "allow", ip=client_ip(request), user_id=user.id, commit=False)
    await db.commit()

    async def fail(msg: str):
        old = await db.get(TvLink, lid)
        if old and old.status == "linked" and not old.session_id:
            await _close(db, old)
            await db.commit()
        raise HTTPException(409, msg)
    try:
        if nd is not None:
            a, status = await nw.request_command(db, nd, b, "play_url", url=url, actor="user")
            if status == "awaiting_approval":
                await fail(f"{name} kræver godkendelse hver gang. Sæt tilladelsen til “Almindelig styring” under Enheder.")
        else:
            a = await dv.enqueue(db, b, "open_url", {"url": url})
    except (PermissionError, ValueError) as e:
        await fail(str(e))
    done = await dv.wait_for(user.id, a.id, 25)
    if done is not None and done.status in ("failed", "expired", "cancelled"):
        await fail((done.error or "Enheden kunne ikke åbne siden")[:300])
    link = await db.get(TvLink, lid)
    return {**T.link_dict(link), "started": bool(done is not None and done.status == "done")}


class SendIn(BaseModel):
    to: str = Field(pattern="^(tv|ctl)$")
    msgs: list[dict] = Field(max_length=80)


@router.post("/{lid}/send", summary="Læg post til fjernsynet (to=tv) eller til den, der styrer (to=ctl)")
async def send(lid: int, body: SendIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _mine(db, lid, user)
    msgs = T.clean_msgs(body.msgs)
    for m in msgs:
        db.add(TvMsg(link_id=lid, dest=body.to, body=m))
    await db.commit()
    if msgs:
        T.hub.ring(lid, body.to)
    return {"ok": True, "n": len(msgs)}


@router.get("/{lid}/recv", summary="Hent post (venter højst 8 sek.). after = sidste nummer, jeg har fået")
async def recv(lid: int, role: str = Query("ctl", alias="as", pattern="^(tv|ctl)$"), after: int = 0, wait: float = 8,
               user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    link = await _mine(db, lid, user)
    now = T.now()
    if role == "tv" and (not link.seen_at or now - link.seen_at > timedelta(seconds=5)):
        link.seen_at = now
    if after > 0 and role == "tv":                             # fjernsynet er ene om sin post; flere kan styre samtidig, så deres post udløber i stedet
        await db.execute(delete(TvMsg).where(TvMsg.link_id == lid, TvMsg.dest == role, TvMsg.id <= after))
    await db.execute(delete(TvMsg).where(TvMsg.link_id == lid, TvMsg.at < now - T.MSG_TTL))
    await db.commit()                                         # slip forbindelsen, mens vi venter
    end = time.monotonic() + max(0.0, min(10.0, wait))
    while True:
        async with SessionLocal() as q:
            rows = (await q.scalars(select(TvMsg).where(TvMsg.link_id == lid, TvMsg.dest == role, TvMsg.id > after).order_by(TvMsg.id).limit(200))).all()
            status, seen = (await q.execute(select(TvLink.status, TvLink.seen_at).where(TvLink.id == lid))).one_or_none() or ("closed", None)
        if status != "linked":
            raise HTTPException(410, "Forbindelsen til fjernsynet er lukket")
        if rows or time.monotonic() >= end:
            break
        await T.hub.wait(lid, role, 0.35)
    return {"msgs": [r.body for r in rows], "last": rows[-1].id if rows else after, "online": T.is_online(seen)}
