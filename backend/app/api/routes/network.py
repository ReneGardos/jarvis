"""Universal Device Manager over HTTP.

Bruger (app):  /api/network/… – overblik, broer, søgning, enhedsregister, kommandoer og godkendelser.
Bro:           /api/device/network/sync – broen melder en søgning (logger ind med sin egen nøgle, X-Device-Token).

Parring og fjernelse af broer genbruger computerstyringen: POST /api/devices/pair og DELETE /api/devices/{id}.
Resultatet af en kommando: GET /api/network/commands/{id}.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request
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
    return {"id": d.id, "name": d.name, "platform": d.platform, "version": d.version, "online": nw.bridge_online(d),
            "cloud": nw.cloud_provider(d) if nw.is_cloud(d) else "",
            "last_seen_at": d.last_seen_at, "last_scan_at": d.last_scan_at, "last_scan_error": d.last_scan_error,
            "network": {k: v for k, v in (d.network or {}).items() if k in ("ip", "cidr")},
            "scan_minutes": int((d.settings or {}).get("scan_minutes", 15)), "devices": c.get("total", 0),
            "online_devices": c.get("online", 0), "capabilities": d.capabilities or [],
            "health": "offline" if not nw.bridge_online(d) else ("warning" if d.last_scan_error else "ok")}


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
    online_bridges = sum(1 for b in bridges if nw.bridge_online(b))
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
        if nw.is_cloud(b):                               # producentens sky: hent listen nu
            from app.services import device_cloud as DC
            try:
                r = await nw.refresh_cloud(db, b)
                out.append({"bridge_id": b.id, "bridge": b.name, "status": "done", "devices": r["found"], "cloud": True})
            except DC.CloudError as e:
                out.append({"bridge_id": b.id, "bridge": b.name, "status": "failed", "error": str(e), "cloud": True})
            continue
        if not nw.bridge_online(b):
            out.append({"bridge_id": b.id, "bridge": b.name, "status": "offline"})
            continue
        a = await dv.enqueue(db, b, "net_scan", {"seconds": 4}, requested_by="user")
        a.level = 1
        await db.commit()
        out.append({"bridge_id": b.id, "bridge": b.name, "status": "queued", "action_id": a.id})
    await audit(db, "user", "network.scan", ",".join(str(x["bridge_id"]) for x in out))
    if body.wait:
        for x in out:
            if x["status"] != "queued" or x.get("cloud"):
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
    d["bridge_online"] = nw.bridge_online(b)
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
    if not nw.bridge_online(b):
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


# ------------------------------------------------------------------ producenternes skyer (ingen computer derhjemme)
class CloudIn(BaseModel):
    token: str = Field(default="", max_length=4000)
    country: str = Field(default="DK", min_length=2, max_length=2)


def _cloud_redirect(request) -> str:
    base = str(request.base_url).rstrip("/")
    if base.startswith("http://") and not any(h in base for h in ("localhost", "127.0.0.1", "testserver")):
        base = "https://" + base[len("http://"):]
    return base + "/api/network/clouds/callback"


async def _attach_cloud(db: AsyncSession, user_id: int, provider: str, cred: dict) -> dict:
    """Gem nøglen, opret (eller genbrug) skybroen og hent enhederne."""
    from app.services import device_cloud as DC
    try:
        return await nw.attach_cloud(db, user_id, provider, cred)
    except DC.CloudError as e:
        raise HTTPException(429 if "Højst" in str(e) else 400, str(e)) from None


@router.get("/clouds", dependencies=USER)
async def clouds(request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Producenternes skyer: hvad de dækker, om ejeren har slået dem til, og om du er forbundet."""
    from app.services import device_cloud as DC
    ready = await DC.ready(db)
    mac = await dv.online_device(db)
    auto = bool(mac and dv.is_online(mac.last_seen_at) and "computer_task" in (mac.capabilities or []))
    from app.services import cloud_setup as _CS
    sky = await _CS.sky_ready(db, user)
    via = _CS.pick_via(None, mac_online=auto, sky_ready=sky)
    auto = via is not None
    mine = {nw.cloud_provider(b): b for b in (await db.scalars(select(Device).where(Device.status == "active",
                                                                                      Device.platform == "cloud"))).all()}
    return [{"id": p, "label": m["label"], "auth": m["auth"], "covers": m["covers"], "how": m["how"], "url": m["url"],
             "ready": ready[p], "token_fallback": p == "smartthings", "connected": p in mine,
             "bridge_id": mine[p].id if p in mine else None, "error": mine[p].last_scan_error if p in mine else "",
             "auto": auto and (ready[p] or m["auth"] == "token" or p == "smartthings" or (p in ("homeconnect", "sonos") and (user.role or "") == "super_admin")),
             "auto_via": via,
             # ejeren får trinene til at slå udbyderen til (nøglenavne + redirect-adresse) – ingen hemmeligheder
             **({"owner_keys": m["owner_keys"], "setup": m.get("setup", []), "redirect": _cloud_redirect(request)}
                if (user.role or "") == "super_admin" and m["owner_keys"] else {})}
            for p, m in DC.PROVIDERS.items()]


@router.post("/clouds/{provider}/token", dependencies=USER)
async def cloud_token(provider: str, body: CloudIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Forbind med en personlig nøgle: LG ThinQ (varig) eller SmartThings (Samsung lader den kun virke 24 timer)."""
    import uuid as _uuid

    from app.services import device_cloud as DC
    tok = body.token.strip()
    if provider not in ("lg", "smartthings") or len(tok) < 16 or not all(ch.isprintable() and not ch.isspace() for ch in tok):
        raise HTTPException(400, "Indsæt hele nøglen (uden mellemrum)")
    country = body.country.upper()
    if not country.isalpha():
        raise HTTPException(400, "Landekode som DK")
    if provider == "lg":
        cid = f"jarvis-{_uuid.uuid4()}"
        try:
            await DC.verify_lg(tok, country, cid)
        except DC.CloudError as e:
            raise HTTPException(400, str(e)) from None
        cred = {"access_token": tok, "country": country, "client_id": cid}
    else:
        import time as _t
        cred = {"access_token": tok, "expires_at": _t.time() + 86000, "pat": True}
    return await _attach_cloud(db, user.id, provider, cred)


@router.post("/clouds/homeconnect/start", dependencies=USER)
async def hc_start(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Home Connect: få en kode, som du taster ind på Home Connects side (ingen adgangskode gennem Jarvis)."""
    from app.services import connect as C
    from app.services import device_cloud as DC
    try:
        j = await DC.hc_start(db)
    except DC.CloudError as e:
        raise HTTPException(409, str(e)) from None
    import secrets as _secrets
    flow = _secrets.token_urlsafe(24)
    await C.put_state(db, flow, {"user_id": user.id, "kind": "homeconnect", "device_code": j["device_code"]})
    return {"flow": flow, "user_code": j.get("user_code"), "verification_uri": j.get("verification_uri"),
            "verification_uri_complete": j.get("verification_uri_complete"), "interval": int(j.get("interval") or 5),
            "expires_in": int(j.get("expires_in") or 300)}


class FlowIn(BaseModel):
    flow: str = Field(min_length=20, max_length=80)


@router.post("/clouds/homeconnect/poll", dependencies=USER)
async def hc_poll(body: FlowIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.services import connect as C
    from app.services import device_cloud as DC
    st = await C._read(db, f"cstate:{body.flow}")
    if not st or st.get("user_id") != user.id or st.get("kind") != "homeconnect":
        raise HTTPException(400, "Login-forløbet er udløbet – tryk Forbind igen")
    try:
        cred = await DC.hc_poll(db, st["device_code"])
    except DC.CloudError as e:
        await C.take_state(db, body.flow)
        raise HTTPException(400, str(e)) from None
    if cred is None:
        return {"pending": True}
    await C.take_state(db, body.flow)
    return await _attach_cloud(db, user.id, "homeconnect", cred)


@router.post("/clouds/{provider}/oauth", dependencies=USER)
async def cloud_oauth(provider: str, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    import secrets as _secrets

    from app.services import connect as C
    from app.services import device_cloud as DC
    if provider not in ("smartthings", "sonos"):
        raise HTTPException(404, "Ukendt udbyder")
    keys = await DC.owner_keys(db, provider)
    redirect = _cloud_redirect(request)
    if not all(keys.values()):
        raise HTTPException(409, f"{DC.PROVIDERS[provider]['label']}-login er ikke slået til endnu: ejeren registrerer Jarvis én gang "
                                 f"({DC.PROVIDERS[provider]['url']}) og lægger {' og '.join(DC.PROVIDERS[provider]['owner_keys'])} ind "
                                 f"under Konto → Nøgler. Omdirigerings-adresse: {redirect}")
    state = _secrets.token_urlsafe(24)
    await C.put_state(db, state, {"user_id": user.id, "kind": f"cloud:{provider}", "redirect": redirect})
    return {"auth_url": DC.oauth_url(provider, keys[DC.PROVIDERS[provider]["owner_keys"][0]], redirect, state)}


class AutoIn(BaseModel):
    country: str = Field(default="DK", min_length=2, max_length=2)
    via: str | None = Field(default=None, pattern="^(mac|sky)$")


class AutoNextIn(BaseModel):
    godkend: bool | None = None


@router.post("/clouds/{provider}/auto", dependencies=USER)
async def cloud_auto(provider: str, body: AutoIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Lad Jarvis sætte forbindelsen op selv – på din Mac (din egen browser) eller, uden computer, på skycomputeren.
    Du logger kun ind, hvis siden beder om det."""
    import secrets as _secrets

    from app.services import cloud_setup as CS
    from app.services import connect as C
    from app.services import device_cloud as DC
    if provider not in DC.PROVIDERS:
        raise HTTPException(404, "Ukendt udbyder")
    mac = await dv.online_device(db)
    mac_ok = bool(mac and dv.is_online(mac.last_seen_at) and "computer_task" in (mac.capabilities or []))
    via = CS.pick_via(body.via, mac_online=mac_ok, sky_ready=await CS.sky_ready(db, user))
    if via is None:
        raise HTTPException(409, "Jarvis kan gøre det på din Mac (tænd Jarvis til Mac) eller på skycomputeren uden nogen computer "
                                 "(ejeren slår den til med en E2B-nøgle under Konto → Nøgler). Ellers: indsæt nøglen selv her på siden.")
    ready = (await DC.ready(db))[provider]
    owner = (user.role or "") == "super_admin"
    redirect = _cloud_redirect(request)
    extra, url = {}, ""
    if provider == "lg":
        kind, extra = "lg_token", {"country": body.country.upper()}
    elif provider == "homeconnect":
        if not ready and not owner:
            raise HTTPException(409, "Ejeren af Jarvis skal slå Home Connect til først")
        if ready:
            try:
                j = await DC.hc_start(db)
            except DC.CloudError as e:
                raise HTTPException(409, str(e)) from None
            kind, url, extra = "hc_approve", j.get("verification_uri_complete") or j.get("verification_uri"), {"device_code": j["device_code"]}
        else:
            kind = "hc_app"
    elif provider == "sonos":
        if not ready and not owner:
            raise HTTPException(409, "Ejeren af Jarvis skal slå Sonos til først")
        kind = "oauth_approve" if ready else "sonos_app"
    else:                                                     # SmartThings: login hvis slået til, ellers personlig nøgle (24 t)
        kind = "oauth_approve" if ready else "st_pat"
    if kind == "oauth_approve":
        keys = await DC.owner_keys(db, provider)
        state = _secrets.token_urlsafe(24)
        await C.put_state(db, state, {"user_id": user.id, "kind": f"cloud:{provider}", "redirect": redirect})
        url = DC.oauth_url(provider, keys[DC.PROVIDERS[provider]["owner_keys"][0]], redirect, state)
    if via == "sky":
        await audit(db, "user", "network.cloud.auto", f"{provider}:{kind}", details={"via": "sky"})
        return await _sky_call(CS.sky_start(db, user, provider, kind, url=url, redirect=redirect, extra=extra))
    try:
        a = await CS.enqueue(db, mac, user, provider, kind, url=url, redirect=redirect, extra=extra)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    await audit(db, "user", "network.cloud.auto", f"{provider}:{kind}", details={"mac": mac.id})
    return {"via": "mac", "action_id": a.id, "kind": kind, "device": mac.name,
            "message": f"Jarvis arbejder på {mac.name}. Log ind i browseren, hvis den beder om det – resten klarer den selv."}


async def _sky_call(coro):
    from app.services import cloudpc as CP
    from app.services import device_cloud as DC
    try:
        return await coro
    except CP.SetupNeeded as e:
        raise HTTPException(409, str(e)) from None
    except DC.CloudError as e:
        raise HTTPException(409, str(e)) from None
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001 – E2B/netværk
        raise HTTPException(502, f"Skycomputeren fejlede: {e}"[:300]) from None


@router.post("/clouds/auto/next", dependencies=USER)
async def cloud_auto_next(body: AutoNextIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Skycomputeren: du har logget ind på skærmen (eller svaret ja/nej) → Jarvis arbejder videre."""
    from app.services import cloud_setup as CS
    if not await CS.sky_ready(db, user):
        raise HTTPException(409, "Skycomputeren er ikke slået til")
    return await _sky_call(CS.sky_continue(db, user, godkend=body.godkend))


public_router = APIRouter(prefix="/api/network", tags=["network"])


@public_router.get("/clouds/callback")
async def cloud_callback(code: str = "", state: str = "", error: str = ""):
    """Brugeren kommer tilbage fra Samsung/Sonos. Uden token – identiteten ligger i den engangs state."""
    from urllib.parse import quote

    from fastapi.responses import RedirectResponse

    from app.core.config import get_settings
    from app.db.tenant import system_session
    from app.services import connect as C
    from app.services import device_cloud as DC
    app_url = get_settings().public_app_url.rstrip("/") + "/"
    back = lambda err="", ok="": RedirectResponse(app_url + (f"?enhed_fejl={quote(err[:160])}" if err else f"?enhed_forbundet={quote(ok)}") + "#enheder", 302)  # noqa: E731
    async with system_session(SessionLocal) as s:
        st = await C.take_state(s, state)
    if not st or not str(st.get("kind", "")).startswith("cloud:"):
        return back("Login-forløbet er udløbet – prøv igen")
    if error or not code:
        return back(f"Login blev afbrudt ({error or 'ingen kode'})")
    provider = st["kind"].split(":", 1)[1]
    async with user_session(SessionLocal, st["user_id"]) as s:
        try:
            cred = await DC.oauth_exchange(s, provider, code, st["redirect"])
            await _attach_cloud(s, st["user_id"], provider, cred)
        except (DC.CloudError, HTTPException) as e:
            return back(getattr(e, "detail", None) or str(e))
    return back(ok=provider)

