"""Universal Device Manager over HTTP.

Bruger (app):  /api/network/… – overblik, broer, søgning, enhedsregister, kommandoer og godkendelser.
Bro:           /api/device/network/sync – broen melder en søgning (logger ind med sin egen nøgle, X-Device-Token).

Parring og fjernelse af broer genbruger computerstyringen: POST /api/devices/pair og DELETE /api/devices/{id}.
Resultatet af en kommando: GET /api/network/commands/{id}.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.api.routes.devices import _device
from app.db.models import Device, DeviceAction, NetworkDevice, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.services import devices as dv
from app.services import network as nw
from app.services.audit import audit

router = APIRouter(prefix="/api/network", tags=["network"])
bridge_router = APIRouter(prefix="/api", tags=["network"])
USER = [Depends(require_feature("computer"))]


def _is_bridge(d: Device) -> bool:
    return d.status == "active" and "net_scan" in (d.capabilities or [])


def _bridge_dict(d: Device, counts: dict) -> dict:
    c = counts.get(d.id, {})
    return {"id": d.id, "name": d.name, "platform": d.platform, "version": d.version, "online": dv.is_online(d.last_seen_at),
            "last_seen_at": d.last_seen_at, "last_scan_at": d.last_scan_at, "last_scan_error": d.last_scan_error,
            "network": {k: v for k, v in (d.network or {}).items() if k in ("ip", "cidr")},
            "scan_minutes": int((d.settings or {}).get("scan_minutes", 15)), "devices": c.get("total", 0),
            "online_devices": c.get("online", 0), "capabilities": d.capabilities or [],
            "health": "offline" if not dv.is_online(d.last_seen_at) else ("warning" if d.last_scan_error else "ok")}


async def _counts(db: AsyncSession) -> dict:
    rows = (await db.execute(select(NetworkDevice.bridge_id, NetworkDevice.online, func.count())
                             .where(NetworkDevice.hidden.is_(False))
                             .group_by(NetworkDevice.bridge_id, NetworkDevice.online))).all()
    out: dict = {}
    for bid, online, n in rows:
        c = out.setdefault(bid, {"total": 0, "online": 0})
        c["total"] += n
        if online:
            c["online"] += n
    return out


async def _bridges(db: AsyncSession) -> list[Device]:
    return [d for d in (await db.scalars(select(Device).where(Device.status == "active").order_by(Device.id))).all() if _is_bridge(d)]


async def _bridge(db: AsyncSession, bid: int) -> Device:
    d = await db.get(Device, bid)
    if not d or not _is_bridge(d):
        raise HTTPException(404, "Broen findes ikke (eller kan ikke søge efter enheder – opdatér den)")
    return d


async def _nd(db: AsyncSession, nid: int) -> tuple[NetworkDevice, Device]:
    nd = await db.get(NetworkDevice, nid)
    if not nd:
        raise HTTPException(404, "Enheden findes ikke")
    b = await db.get(Device, nd.bridge_id)
    if not b or b.status != "active":
        raise HTTPException(404, "Enhedens bro er fjernet")
    return nd, b


# ------------------------------------------------------------------ overblik og broer
@router.get("/overview", dependencies=USER)
async def overview(db: AsyncSession = Depends(get_db)):
    bridges = await _bridges(db)
    ids = [b.id for b in bridges]
    rows = (await db.scalars(select(NetworkDevice).where(NetworkDevice.bridge_id.in_(ids or [0]),
                                                         NetworkDevice.hidden.is_(False)))).all()
    await nw.expire_approvals(db)
    pending = await db.scalar(select(func.count()).select_from(DeviceAction).where(DeviceAction.status == "awaiting"))
    last = max((b.last_scan_at for b in bridges if b.last_scan_at), default=None)
    online_bridges = sum(1 for b in bridges if dv.is_online(b.last_seen_at))
    return {"bridges": len(bridges), "bridges_online": online_bridges, "devices": len(rows),
            "online": sum(1 for r in rows if r.online), "offline": sum(1 for r in rows if not r.online),
            "unknown": sum(1 for r in rows if r.category == "other"),
            "controllable": sum(1 for r in rows if any(c in nw.COMMAND_LABEL and c != "status" for c in r.capabilities or [])),
            "pending_approvals": pending or 0, "last_scan_at": last,
            "health": "none" if not bridges else ("ok" if online_bridges == len(bridges) and not any(b.last_scan_error for b in bridges)
                                                  else "warning" if online_bridges else "offline")}


@router.get("/bridges", dependencies=USER)
async def list_bridges(db: AsyncSession = Depends(get_db)):
    counts = await _counts(db)
    return [_bridge_dict(b, counts) for b in await _bridges(db)]


class BridgeIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    scan_minutes: int | None = Field(default=None, ge=0, le=1440)


@router.patch("/bridges/{bid}", dependencies=USER)
async def update_bridge(bid: int, body: BridgeIn, db: AsyncSession = Depends(get_db)):
    """Omdøb broen (fx "Kontoret") og vælg, hvor tit den selv søger. Broen henter indstillingen ved næste søgning."""
    b = await _bridge(db, bid)
    if body.name is not None:
        b.name = body.name.strip()
    if body.scan_minutes is not None:
        b.settings = {**(b.settings or {}), "scan_minutes": body.scan_minutes}
    await db.commit()
    await audit(db, "user", "network.bridge.update", f"#{b.id} {b.name}", details=body.model_dump(exclude_none=True))
    return _bridge_dict(b, await _counts(db))


class ScanIn(BaseModel):
    bridge_id: int | None = None
    wait: bool = True


@router.post("/scan", dependencies=USER)
async def scan(body: ScanIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Bed én eller alle broer søge nu. Med wait venter vi på svaret og lægger fundene i registret."""
    targets = [await _bridge(db, body.bridge_id)] if body.bridge_id else await _bridges(db)
    if not targets:
        raise HTTPException(404, "Der er ingen bro endnu – tilføj en under Enheder → Broer")
    out = []
    for b in targets:
        if not dv.is_online(b.last_seen_at):
            out.append({"bridge_id": b.id, "bridge": b.name, "status": "offline"})
            continue
        a = await dv.enqueue(db, b, "net_scan", {"seconds": 4}, requested_by="user")
        a.level = 1
        await db.commit()
        out.append({"bridge_id": b.id, "bridge": b.name, "status": "queued", "action_id": a.id})
    await audit(db, "user", "network.scan", ",".join(str(x["bridge_id"]) for x in out))
    if body.wait:
        for x in out:
            if x["status"] != "queued":
                continue
            done = await dv.wait_for(user.id, x["action_id"], 25)
            x["status"] = done.status if done else "queued"
            if done and done.status == "failed":
                x["error"] = done.error
            if done and done.status == "done":            # registret er allerede opdateret, da broen meldte resultatet
                x["devices"] = (done.result or {}).get("count", 0)
    return {"scans": out}


# ------------------------------------------------------------------ enhedsregister
@router.get("/devices", dependencies=USER)
async def list_devices(bridge_id: int | None = None, category: str = "", q: str = "", online: bool | None = None,
                       controllable: bool | None = None, hidden: bool = False, db: AsyncSession = Depends(get_db)):
    bridges = {b.id: b.name for b in await _bridges(db)}
    stmt = select(NetworkDevice).where(NetworkDevice.bridge_id.in_(list(bridges) or [0]))
    if bridge_id:
        stmt = stmt.where(NetworkDevice.bridge_id == bridge_id)
    if category:
        stmt = stmt.where(NetworkDevice.category == category)
    if online is not None:
        stmt = stmt.where(NetworkDevice.online.is_(online))
    if not hidden:
        stmt = stmt.where(NetworkDevice.hidden.is_(False))
    rows = (await db.scalars(stmt.order_by(NetworkDevice.online.desc(), NetworkDevice.category, NetworkDevice.id).limit(1000))).all()
    out = [nw.device_dict(r, bridges.get(r.bridge_id, "")) for r in rows]
    if q:
        ql = q.lower().strip()
        out = [d for d in out if ql in " ".join(str(d[k]) for k in ("name", "discovered_name", "ip", "hostname", "manufacturer",
                                                                    "model", "category_label", "mac", "bridge")).lower()]
    if controllable is not None:
        out = [d for d in out if d["controllable"] is controllable]
    return out


@router.get("/devices/{nid}", dependencies=USER)
async def device_detail(nid: int, db: AsyncSession = Depends(get_db)):
    nd, b = await _nd(db, nid)
    d = nw.device_dict(nd, b.name)
    d["actions"] = nw.actions_for(d)
    d["bridge_online"] = dv.is_online(b.last_seen_at)
    drivers = (b.network or {}).get("drivers") or []
    d["drivers"] = [x for x in drivers if isinstance(x, dict) and set(x.get("protocols") or []) & set(nd.protocols or [])]
    rows = (await db.scalars(select(DeviceAction).where(DeviceAction.network_device_id == nd.id)
                             .order_by(DeviceAction.id.desc()).limit(20))).all()
    d["activity"] = [nw.command_dict(a, nd) for a in rows]
    return d


class DeviceIn(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    permission_level: int | None = Field(default=None, ge=1, le=4)
    hidden: bool | None = None


@router.patch("/devices/{nid}", dependencies=USER)
async def update_device(nid: int, body: DeviceIn, db: AsyncSession = Depends(get_db)):
    nd, b = await _nd(db, nid)
    if body.name is not None:
        nd.name = body.name.strip()
    if body.permission_level is not None:
        nd.permission_level = body.permission_level
    if body.hidden is not None:
        nd.hidden = body.hidden
    await db.commit()
    await audit(db, "user", "network.device.update", f"#{nd.id} {nw.display_name(nd)}", details=body.model_dump(exclude_none=True))
    return nw.device_dict(nd, b.name)


@router.delete("/devices/{nid}", dependencies=USER)
async def forget_device(nid: int, db: AsyncSession = Depends(get_db)):
    """Glem enheden. Dukker den op ved næste søgning, kommer den tilbage som ny (med standard-tilladelse)."""
    nd, _ = await _nd(db, nid)
    name = nw.display_name(nd)
    await db.delete(nd)
    await db.commit()
    await audit(db, "user", "network.device.forget", f"#{nid} {name}")
    return {"ok": True}


# ------------------------------------------------------------------ kommandoer og godkendelser
class CommandIn(BaseModel):
    command: str = Field(min_length=2, max_length=20)
    value: str | float | int | None = None
    url: str = Field(default="", max_length=2000)
    radio: str = Field(default="", max_length=60)
    idempotency_key: str = Field(default="", max_length=64)
    wait: bool = True


@router.post("/devices/{nid}/actions", dependencies=USER)
async def device_action(nid: int, body: CommandIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.core.ratelimit import DEFAULT_WINDOW
    if DEFAULT_WINDOW.hit(f"netcmd:{user.id}", ((30, 60.0), (600, 3600.0))) > 0:
        raise HTTPException(429, "For mange kommandoer på kort tid – vent lidt")
    nd, b = await _nd(db, nid)
    if not dv.is_online(b.last_seen_at):
        raise HTTPException(409, f"Broen “{b.name}” er offline – computeren derhjemme skal være tændt og på nettet")
    try:
        a, status = await nw.request_command(db, nd, b, body.command, value=body.value, url=body.url, radio=body.radio,
                                             actor="user", idempotency_key=body.idempotency_key)
    except PermissionError as e:
        raise HTTPException(403, str(e)) from None
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    if status == "queued" and body.wait:
        a = await dv.wait_for(user.id, a.id, 25) or a
    return {**nw.command_dict(a, nd), "request_status": status}


@router.get("/commands/{aid}", dependencies=USER)
async def command_result(aid: int, db: AsyncSession = Depends(get_db)):
    a = await db.get(DeviceAction, aid)
    if not a or not a.network_device_id:
        raise HTTPException(404, "Kommandoen findes ikke")
    nd = await db.get(NetworkDevice, a.network_device_id)
    return nw.command_dict(a, nd)


@router.get("/approvals", dependencies=USER)
async def approvals(db: AsyncSession = Depends(get_db)):
    await nw.expire_approvals(db)
    rows = (await db.scalars(select(DeviceAction).where(DeviceAction.approval.in_(("pending", "approved", "rejected")))
                             .order_by(DeviceAction.id.desc()).limit(40))).all()
    nds = {n.id: n for n in (await db.scalars(select(NetworkDevice).where(
        NetworkDevice.id.in_([a.network_device_id for a in rows if a.network_device_id] or [0])))).all()}
    return [nw.command_dict(a, nds.get(a.network_device_id)) for a in rows]


async def _decide(aid: int, approve: bool, db: AsyncSession):
    a = await db.get(DeviceAction, aid)
    if not a or not a.network_device_id:
        raise HTTPException(404, "Kommandoen findes ikke")
    try:
        await nw.decide(db, a, approve, actor="user")
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    return nw.command_dict(a, await db.get(NetworkDevice, a.network_device_id))


@router.post("/commands/{aid}/approve", dependencies=USER)
async def approve(aid: int, db: AsyncSession = Depends(get_db)):
    return await _decide(aid, True, db)


@router.post("/commands/{aid}/reject", dependencies=USER)
async def reject(aid: int, db: AsyncSession = Depends(get_db)):
    return await _decide(aid, False, db)


@router.get("/drivers", dependencies=USER)
async def drivers(db: AsyncSession = Depends(get_db)):
    """Driverne, broerne selv har meldt (hvad hver protokol kan, og hvilken godkendelse den kræver)."""
    seen: dict = {}
    for b in await _bridges(db):
        for x in (b.network or {}).get("drivers") or []:
            if isinstance(x, dict) and x.get("name"):
                seen.setdefault(x["name"], x)
    return list(seen.values())


# ------------------------------------------------------------------ broen
class SyncIn(BaseModel):
    devices: list[dict] = Field(default_factory=list, max_length=nw.MAX_DEVICES_PER_SYNC)
    full: bool = True
    network: dict = {}
    drivers: list[dict] = Field(default_factory=list, max_length=30)
    scanned_at: int | None = None
    error: str = Field(default="", max_length=300)


@bridge_router.post("/device/network/sync")
async def bridge_sync(body: SyncIn, x_device_token: str | None = Header(default=None)):
    """Broen melder en søgning. Svaret bærer appens indstillinger tilbage (fjernkonfiguration)."""
    from app.core.ratelimit import DEFAULT_WINDOW
    d = await _device(x_device_token)
    if DEFAULT_WINDOW.hit(f"netsync:{d.id}", ((6, 60.0), (200, 86400.0))) > 0:
        raise HTTPException(429, "For mange søgninger – broen venter lidt")
    async with user_session(SessionLocal, d.user_id) as s:
        b = await s.get(Device, d.id)
        net = {**(body.network or {}), **({"drivers": body.drivers} if body.drivers else {})}
        res = await nw.sync_registry(s, b, body.devices, full=body.full, network=net, error=body.error)
        if res["events"]:
            await audit(s, f"bridge:{b.id}", "network.sync", b.name, details={k: res[k] for k in ("new", "offline", "found")})
        return {**res, "scan_minutes": int((b.settings or {}).get("scan_minutes", 15)), "server_time": datetime.now(timezone.utc)}
