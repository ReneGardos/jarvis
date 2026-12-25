"""Infrastructure Center API: shared task runtime + the six engines. Every endpoint requires login (the existing JWT /
session auth) and works on the user's own data only (tenant-scoped session). The phone bridge has its own per-phone
token (never the user's password or JWT in a URL)."""
from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature, require_role
from app.db.models import Approval, Device, GoogleProperty, InfraTask, MediaProject, SocialPost, SocialPublication, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import system_session, user_session
from app.infra import runtime as R
from app.infra import service as S
from app.infra import zerocost
from app.infra.registry import all_specs
from app.services.audit import audit

router = APIRouter(prefix="/api/infra", tags=["infra"], dependencies=[Depends(current_user)])
bridge = APIRouter(prefix="/api/phone-bridge", tags=["phone-bridge"])      # called by the iPhone Shortcut with its own token
public = APIRouter(prefix="/api/infra", tags=["infra"])                     # signed media links for platforms that fetch media

ENGINES = {"computer": "Computer", "phone": "Telefoner", "google": "Google", "social": "Sociale medier", "media": "Medier", "cloud": "Mac-server og cloud"}


def _err(e: Exception) -> HTTPException:
    if isinstance(e, R.ZeroCostBlocked):
        return HTTPException(403, str(e))
    if isinstance(e, (R.TaskError, ValueError, R.InvalidTransition)):
        return HTTPException(400, getattr(e, "user_message", "") or str(e))
    return HTTPException(500, "Intern fejl")


async def _enqueue(db, user: User, kind: str, payload: dict, *, title: str = "", key: str = "", run_after=None, approved=False) -> dict:
    try:
        t, created = await S.enqueue(db, user.id, kind, payload, title=title, idempotency_key=key, run_after=run_after,
                                     approved=approved, user_policy=dict(user.preferences or {}))
    except (R.TaskError, R.InvalidTransition) as e:
        raise _err(e) from e
    return {**S.public(t), "created": created}


# ------------------------------------------------------------------ global status
@router.get("/status")
async def status(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.core.config import get_settings
    from app.infra import monitor
    s = get_settings()
    st = await S.stats(db, user.id)
    recent = (await db.scalars(select(InfraTask).order_by(InfraTask.updated_at.desc()).limit(60))).all()
    approvals = (await db.scalars(select(Approval).where(Approval.status == "pending", Approval.agent.like("infra:%")))).all()
    phones = (await db.scalars(select(Device).where(Device.platform.in_(("ios", "android")), Device.status == "active"))).all()
    props = (await db.scalars(select(GoogleProperty))).all()
    snap = None if s.serverless else monitor.snapshot().as_dict()
    workers = await S.workers_status()
    engines = {}
    for w, name in ENGINES.items():
        rows = [t for t in recent if t.worker == w]
        engines[w] = {"name": name, "counts": st["per_worker"].get(w, {}),
                      "current": [S.public(t) for t in rows if t.status in (R.RUNNING, R.QUEUED, R.RETRYING)][:5],
                      "pending_approvals": sum(1 for a in approvals if a.agent == f"infra:{w}"),
                      "recent": [{"id": t.id, "title": t.title, "status": t.status, "at": t.updated_at.isoformat() if t.updated_at else None}
                                 for t in rows[:6]],
                      "errors": [{"id": t.id, "title": t.title, "error": t.error} for t in rows if t.status == R.FAILED][:5],
                      "capabilities": [sp.public() for sp in all_specs() if sp.worker == w],
                      "online_workers": sum(1 for x in workers if x["online"] and (w in x["workers"]))}
    return {"zero_cost_mode": s.zero_cost_mode, "serverless": s.serverless, "resources": snap, "workers": workers, "queue": st,
            "engines": engines, "phones": len(phones), "google_properties": len(props),
            "browser_sessions": _count_sessions(user.id), "time": datetime.now(timezone.utc).isoformat()}


def _count_sessions(user_id: int) -> int:
    from app.infra.paths import data_root
    d = data_root() / "computer" / str(user_id) / "sessions"
    return len(list(d.glob("*.json"))) if d.exists() else 0


@router.get("/health")
async def health():
    """Service health (database, Ollama, Qdrant) + resources. Same checks as the cloud.health task, run now."""
    from app.infra import monitor
    from app.infra.engines.cloud import model_table, service_checks
    snap = monitor.snapshot().as_dict()
    svc = await service_checks()
    return {"resources": snap, "services": svc, "models": model_table(svc.get("ollama", {}).get("models", []), snap)}


@router.get("/zero-cost")
async def zero_cost():
    from app.core.config import get_settings
    return {"zero_cost_mode": get_settings().zero_cost_mode, "services": zerocost.report(get_settings().zero_cost_mode)}


@router.get("/kinds")
async def kinds():
    return [s.public() for s in all_specs()]


# ------------------------------------------------------------------ tasks
class TaskIn(BaseModel):
    kind: str = Field(max_length=60)
    payload: dict = {}
    title: str = Field(default="", max_length=200)
    idempotency_key: str = Field(default="", max_length=64)


@router.get("/tasks")
async def list_tasks(worker: str = "", status: str = "", limit: int = 50, db: AsyncSession = Depends(get_db)):
    q = select(InfraTask).order_by(InfraTask.id.desc()).limit(max(1, min(200, limit)))
    if worker:
        q = q.where(InfraTask.worker == worker)
    if status:
        q = q.where(InfraTask.status == status)
    return [S.public(t) for t in (await db.scalars(q)).all()]


@router.get("/tasks/{tid}")
async def get_task(tid: int, db: AsyncSession = Depends(get_db)):
    t = await db.get(InfraTask, tid)
    if not t:
        raise HTTPException(404, "Opgaven findes ikke")
    return S.public(t)


GENERIC_KINDS_BLOCKED = {"cloud.backup"}          # admin only (below)


@router.post("/tasks")
async def create_task(body: TaskIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if body.kind in GENERIC_KINDS_BLOCKED and user.role != "super_admin":
        raise HTTPException(403, "Kun ejeren kan starte backup")
    if body.kind.startswith(("computer.", "phone.android")):
        from app.services.accounts import has_feature
        if not has_feature(user.role or "user", user.features, "computer"):
            raise HTTPException(403, "Du har ikke adgang til computerstyring. Spørg ejeren.")
    return await _enqueue(db, user, body.kind, body.payload, title=body.title, key=body.idempotency_key)


@router.post("/tasks/{tid}/{action}")
async def task_action(tid: int, action: str, db: AsyncSession = Depends(get_db)):
    if action not in ("cancel", "pause", "resume", "retry"):
        raise HTTPException(404, "Ukendt handling")
    t = await db.get(InfraTask, tid)
    if not t:
        raise HTTPException(404, "Opgaven findes ikke")
    try:
        t = await S.control(db, t, action)
    except (R.InvalidTransition, ValueError) as e:
        raise HTTPException(409, str(e)) from e
    return S.public(t)


@router.post("/drain", dependencies=[Depends(require_role("super_admin"))])
async def drain_now(budget_s: float = 20.0):
    """Run the queue once now (the scheduler/worker does this automatically)."""
    return await S.drain(budget_s=max(1.0, min(55.0, budget_s)))


# ------------------------------------------------------------------ Computer engine
class BrowseIn(BaseModel):
    url: str = Field(max_length=2000)
    mode: str = "headless"
    fields: dict = {}
    many: bool = False
    steps: list[dict] = []
    session: str = Field(default="", max_length=40)


@router.post("/computer/{op}")
async def computer(op: str, body: BrowseIn, user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    if op not in ("read", "screenshot", "extract", "workflow"):
        raise HTTPException(404, "Ukendt handling")
    payload = body.model_dump(exclude_defaults=True)
    payload["url"] = body.url
    return await _enqueue(db, user, f"computer.{op}", payload, title=f"{op}: {body.url[:120]}")


def _file_for(user_id: int, path: str) -> Path:
    from app.infra.paths import data_root, inside
    p = Path(path)
    if not p.is_file() or not inside(p, data_root()) or f"/{user_id}/" not in str(p.resolve()):
        raise HTTPException(404, "Filen findes ikke")
    return p


@router.get("/tasks/{tid}/file")
async def task_file(tid: int, key: str = "path", user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Download a file a task produced (screenshot, phone file, audio). Only the owner's own files."""
    t = await db.get(InfraTask, tid)
    if not t or not t.result or not isinstance(t.result.get(key), str):
        raise HTTPException(404, "Filen findes ikke")
    return FileResponse(_file_for(user.id, t.result[key]))


# ------------------------------------------------------------------ Phone bridge (dashboard side)
class IOSIn(BaseModel):
    name: str = Field(default="iPhone", max_length=60)


class AndroidPairIn(BaseModel):
    bridge_id: int
    pair: str = Field(max_length=80)
    connect: str = Field(max_length=80)
    code: str = Field(max_length=10)
    name: str = Field(default="Android", max_length=60)


class PhonePatch(BaseModel):
    name: str | None = Field(default=None, max_length=60)
    permissions: list[str] | None = None
    workflows: list[int] | None = None


@router.get("/phones")
async def phones(db: AsyncSession = Depends(get_db)):
    from app.infra.engines import phone as P
    from app.services import devices as dv
    rows = (await db.scalars(select(Device).where(Device.platform.in_(P.PHONE_PLATFORMS), Device.status == "active").order_by(Device.id))).all()
    tasks = (await db.scalars(select(InfraTask).where(InfraTask.worker == "phone", InfraTask.status == R.WAITING_APPROVAL))).all()
    bridges = (await db.scalars(select(Device).where(Device.status == "active", Device.platform.notin_((*P.PHONE_PLATFORMS, "cloud"))))).all()
    out = []
    for d in rows:
        online = dv.is_online(d.last_seen_at)
        if d.platform == "android":
            b = next((x for x in bridges if x.id == (d.settings or {}).get("bridge_id")), None)
            online = bool(b and dv.is_online(b.last_seen_at))
        pend = sum(1 for t in tasks if (t.payload or {}).get("phone_id") == d.id)
        out.append(P.phone_public(d, online, pend))
    last = await db.scalar(select(InfraTask).where(InfraTask.kind == "phone.android.discover").order_by(InfraTask.id.desc()).limit(1))
    known = {(x.settings or {}).get("serial") for x in rows}
    found = [f for f in ((last.result or {}).get("phones") or []) if f.get("id") not in known] if last and last.status == R.COMPLETED else []
    return {"phones": out, "latest": dv.MAC_LATEST, "bridges": [{"id": b.id, "name": b.name, "online": dv.is_online(b.last_seen_at),
                                        "version": b.version, "outdated": dv.version_tuple(b.version) < dv.version_tuple(dv.MAC_LATEST),
                                        "can_update": any(c in (b.capabilities or []) for c in ("self_update", "shell")),
                                        "android": "android_discover" in (b.capabilities or []) or "android_pair" in (b.capabilities or [])}
                                       for b in bridges],
            "found": found, "searching": bool(last and last.status in (R.QUEUED, R.RUNNING, R.RETRYING)),
            "last_search": last.updated_at.isoformat() if last and last.updated_at else None,
            "search_error": last.error if last and last.status == R.FAILED else "",
            "capabilities": P.CAPABILITIES}


# Interactive Android flow: talks to the computers directly (no worker/cron needed, works with the Vercel server too).
async def _bridges_or_409(user: User) -> list:
    from app.infra.engines import phone as P
    bridges = await P.android_bridges(user.id)
    if not bridges:
        raise HTTPException(409, "Ingen computer med Jarvis til Mac 1.5+ er online. Tænd Mac'en – står den som forældet under "
                                 "Telefoner, så tryk Opdatér.")
    return bridges


@router.post("/phones/android/discover")
async def discover_android(user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    """Jarvis finds the phones itself: every computer with Jarvis looks on the home network (mDNS) and on USB.
    Phones approved earlier are reconnected and registered; new ones are returned so the app can offer the QR code."""
    import asyncio

    from app.infra.engines import phone as P
    from app.services import devices as dv
    bridges = await _bridges_or_409(user)
    acts = []
    for b in bridges:
        acts.append((b, (await dv.enqueue(db, b, "android_discover", {}, requested_by="user")).id))
    results = await asyncio.gather(*(dv.wait_for(user.id, aid, timeout_s=25) for _, aid in acts))
    found, added, errors = [], [], []
    for (b, _), a in zip(acts, results):
        if a is None or a.status != "done":
            errors.append(f"{b.name}: {(a.error if a is not None else '') or 'svarede ikke i tide'}")
            continue
        for f in (a.result or {}).get("phones") or []:
            f = {**f, "bridge_id": b.id, "bridge": b.name}
            if f.get("approved"):
                pid, created = await P.register_phone(user.id, b, f)
                if created:
                    added.append(f.get("model") or f["id"])
            else:
                found.append(f)
    return {"found": found, "added": added, "errors": errors, "bridges": [b.name for b in bridges]}


@router.post("/phones/android/qr")
async def qr_android(user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    """One QR code for the phone to scan – no addresses, ports or codes to type. Valid for ~2.5 minutes."""
    from app.infra.engines import phone as P
    from app.services import devices as dv
    b = (await _bridges_or_409(user))[0]
    p = P.new_pairing()
    a = await dv.enqueue(db, b, "android_qr_pair", {"name": p["name"], "password": p["password"], "wait": 150}, requested_by="user")
    await audit(db, "user", "phone.android.qr", b.name)
    return {"qr": p["qr"], "pairing_id": a.id, "bridge": b.name, "seconds": 150}


@router.get("/phones/android/qr/{aid}")
async def qr_status(aid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Poll: waiting → done (the phone is registered) / failed (honest reason)."""
    from app.db.models import DeviceAction
    from app.infra.engines import phone as P
    a = await db.get(DeviceAction, aid)
    if not a or a.action != "android_qr_pair":
        raise HTTPException(404, "Findes ikke")
    if a.status in ("queued", "running"):
        return {"status": "waiting"}
    if a.status != "done":
        return {"status": "failed", "error": a.error or "Parringen lykkedes ikke"}
    b = await db.get(Device, a.device_id)
    pid, _ = await P.register_phone(user.id, b, {**(a.result or {}), "transport": "wifi"}, explicit=True)
    return {"status": "done", "phone_id": pid, "name": (a.result or {}).get("model") or "Android"}


class AdoptIn(BaseModel):
    bridge_id: int
    id: str = Field(max_length=64)


@router.post("/phones/android/adopt")
async def adopt_android(body: AdoptIn, user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    """USB: the owner already tapped 'Allow' on the phone; one tap here approves it."""
    from app.infra.engines import phone as P
    from app.services import devices as dv
    b = next((x for x in await _bridges_or_409(user) if x.id == body.bridge_id), None)
    if not b:
        raise HTTPException(409, "Computeren med telefonen er ikke online")
    a = await dv.wait_for(user.id, (await dv.enqueue(db, b, "android_adopt", {"id": body.id}, requested_by="user")).id, timeout_s=25)
    if a is None or a.status != "done":
        raise HTTPException(400, (a.error if a is not None else "") or "Computeren svarede ikke i tide")
    pid, _ = await P.register_phone(user.id, b, a.result or {}, explicit=True)
    return {"phone_id": pid, "name": (a.result or {}).get("model") or "Android"}


@router.post("/phones/ios")
async def add_ios(body: IOSIn, request: Request, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Creates the iPhone and shows its Shortcut token ONCE (only its SHA-256 is stored)."""
    from app.infra.engines import phone as P
    n = len((await db.scalars(select(Device.id).where(Device.platform.in_(P.PHONE_PLATFORMS), Device.status == "active"))).all())
    if n >= 10:
        raise HTTPException(429, "Højst 10 telefoner")
    token = P.new_token()
    d = Device(name=body.name.strip() or "iPhone", platform="ios", status="active", token_hash=P.sha(token), capabilities=[],
               settings={"permissions": P.default_permissions("ios"), "workflows": []})
    db.add(d)
    await db.commit()
    await audit(db, "user", "phone.add", f"ios:{d.id}")
    base = str(request.base_url).rstrip("/")
    if base.startswith("http://") and "localhost" not in base and "127.0.0.1" not in base and "testserver" not in base:
        base = "https://" + base[len("http://"):]
    shortcut_job = None
    mac = await _shortcut_mac(db)                     # en Mac bygger og signerer genvejene → iPhonen trykker kun "Tilføj"
    if mac and base.startswith("https://"):
        from app.services import devices as dv
        shortcut_job = (await dv.enqueue(db, mac, "iphone_shortcuts", {"base_url": base, "token": token}, requested_by="user")).id
    return {"phone_id": d.id, "token": token, "shortcut_job": shortcut_job, "endpoints": {"ask": f"{base}/api/phone-bridge/ask", "share": f"{base}/api/phone-bridge/share",
                                                           "inbox": f"{base}/api/phone-bridge/inbox", "workflow": f"{base}/api/phone-bridge/workflow"},
            "header": "Authorization: Bearer <token>", "guide": "docs/PHONE_BRIDGE.md#iphone"}


async def _shortcut_mac(db):
    from app.services import devices as dv
    rows = (await db.scalars(select(Device).where(Device.status == "active", Device.platform.notin_(("ios", "android", "cloud")))
                             .order_by(Device.last_seen_at.desc().nulls_last()))).all()
    return next((d for d in rows if "iphone_shortcuts" in (d.capabilities or []) and dv.is_online(d.last_seen_at)), None)


SHORTCUT_TTL = 30 * 60
SHORTCUT_FILES = {"spoerg": "Spørg Jarvis.shortcut", "send": "Send til Jarvis.shortcut"}


def _shortcut_sig(aid: int, which: str, exp: int) -> str:
    import hashlib
    import hmac

    from app.core.config import get_settings
    return hmac.new(get_settings().jwt_secret.encode(), f"shortcut|{aid}|{which}|{exp}".encode(), hashlib.sha256).hexdigest()[:40]


@router.get("/phones/ios/shortcuts/{aid}")
async def ios_shortcuts(aid: int, request: Request, db: AsyncSession = Depends(get_db)):
    """Poll after "Tilføj iPhone": waiting → done with two short-lived links to open on the iPhone."""
    import time as _t

    from app.db.models import DeviceAction
    a = await db.get(DeviceAction, aid)
    if not a or a.action != "iphone_shortcuts":
        raise HTTPException(404, "Findes ikke")
    if a.status in ("queued", "running"):
        return {"status": "waiting"}
    if a.status != "done" or not (a.result or {}).get("files"):
        return {"status": "failed", "error": a.error or "Mac'en kunne ikke bygge genvejene"}
    if (a.args or {}).get("token"):
        a.args = {**a.args, "token": "[brugt]"}          # nøglen behøves ikke længere i handlingen
        await db.commit()
    age = _t.time() - (a.finished_at or a.created_at).timestamp()
    if age > SHORTCUT_TTL:
        return {"status": "expired", "error": "Linkene er udløbet – fjern iPhonen og tilføj den igen"}
    exp = int((a.finished_at or a.created_at).timestamp()) + SHORTCUT_TTL
    base = str(request.base_url).rstrip("/")
    if base.startswith("http://") and "localhost" not in base and "127.0.0.1" not in base and "testserver" not in base:
        base = "https://" + base[len("http://"):]
    return {"status": "done", "links": {k: f"{base}/api/phone-bridge/shortcut/{aid}/{k}?e={exp}&s={_shortcut_sig(aid, k, exp)}"
                                        for k in SHORTCUT_FILES}}


@bridge.get("/shortcut/{aid}/{which}")
async def shortcut_file(aid: int, which: str, e: int = 0, s: str = ""):
    """Opened in Safari on the iPhone (no login there): signed, expires after 30 minutes, then the file is wiped."""
    import hmac
    import time as _t
    from base64 import b64decode
    from urllib.parse import quote

    from fastapi.responses import Response

    from app.db.models import DeviceAction
    if which not in SHORTCUT_FILES or not hmac.compare_digest(_shortcut_sig(aid, which, e), s or ""):
        raise HTTPException(403, "Ugyldigt link")
    async with system_session(SessionLocal) as db:
        a = await db.get(DeviceAction, aid)
        files = ((a.result or {}).get("files") or {}) if a and a.action == "iphone_shortcuts" else {}
        if e < _t.time():
            if a and files:
                a.result = {"files": {}, "expired": True}     # nøglen ligger i filen – slet den, når linket er udløbet
                await db.commit()
            raise HTTPException(410, "Linket er udløbet")
        if not files.get(which):
            raise HTTPException(404, "Findes ikke")
        raw = b64decode(files[which])
    name = SHORTCUT_FILES[which]
    return Response(raw, media_type="application/octet-stream",
                    headers={"Content-Disposition": f"attachment; filename=\"jarvis.shortcut\"; filename*=UTF-8''{quote(name)}",
                             "Cache-Control": "no-store"})


@router.post("/computers/{did}/update")
async def update_computer(did: int, user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    """Opdatér Jarvis til Mac til nyeste version. Nyere hjælpere gør det selv; ældre via deres Terminal-handling."""
    from app.services import devices as dv
    d = await db.get(Device, did)
    if not d or d.status != "active" or d.platform in ("ios", "android", "cloud"):
        raise HTTPException(404, "Computeren findes ikke")
    caps = d.capabilities or []
    if "self_update" in caps:
        a = await dv.enqueue(db, d, "self_update", {}, requested_by="user")
    elif "shell" in caps:
        a = await dv.enqueue(db, d, "shell", {"command": dv.LEGACY_UPDATE_CMD}, requested_by="user")
    else:
        raise HTTPException(409, "Denne Mac kan ikke opdateres herfra. Kør installationslinjen fra Mere → Computer én gang til.")
    await audit(db, "user", "computer.update", d.name)
    return {"ok": True, "action_id": a.id, "via": "self_update" if "self_update" in caps else "shell",
            "note": "Mac'en henter den nye version og genstarter. Spørger den på skærmen, så tryk OK."}


@router.post("/phones/android/pair")
async def pair_android(body: AndroidPairIn, user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    return await _enqueue(db, user, "phone.android.pair", body.model_dump(), title=f"Forbind {body.name}", approved=True)


@router.patch("/phones/{pid}")
async def update_phone(pid: int, body: PhonePatch, db: AsyncSession = Depends(get_db)):
    from app.infra.engines import phone as P
    d = await db.get(Device, pid)
    if not d or d.platform not in P.PHONE_PLATFORMS or d.status != "active":
        raise HTTPException(404, "Telefonen findes ikke")
    st = dict(d.settings or {})
    try:
        if body.permissions is not None:
            st["permissions"] = P.clean_permissions(d.platform, body.permissions)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    if body.workflows is not None:
        st["workflows"] = sorted({int(x) for x in body.workflows})[:20]
    if body.name:
        d.name = body.name.strip()[:60]
    d.settings = st
    await db.commit()
    await audit(db, "user", "phone.update", f"{d.platform}:{d.id}", details={"permissions": st.get("permissions")})
    return P.phone_public(d, False)


@router.delete("/phones/{pid}")
async def revoke_phone(pid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Revocation takes effect immediately: token cleared, status revoked, queued phone tasks cancelled."""
    from app.infra.engines import phone as P
    d = await db.get(Device, pid)
    if not d or d.platform not in P.PHONE_PLATFORMS:
        raise HTTPException(404, "Telefonen findes ikke")
    d.status, d.token_hash = "revoked", ""
    for t in (await db.scalars(select(InfraTask).where(InfraTask.worker == "phone", InfraTask.status.in_(tuple(R.OPEN - {R.RUNNING}))))).all():
        if (t.payload or {}).get("phone_id") == pid and R.can_transition(t.status, R.CANCELLED):
            t.status, t.error, t.finished_at = R.CANCELLED, "Telefonen blev fjernet", datetime.now(timezone.utc)
    await db.commit()
    await audit(db, "user", "phone.revoke", f"{d.platform}:{d.id}")
    if d.platform == "android" and (d.settings or {}).get("bridge_id"):
        from app.services import devices as dv
        b = await db.get(Device, int(d.settings["bridge_id"]))
        if b and b.status == "active" and "android_forget" in (b.capabilities or []):
            try:
                await dv.enqueue(db, b, "android_forget", {"serial": d.settings.get("serial", "")}, requested_by="infra:phone")
            except ValueError:
                pass
    return {"ok": True}


@router.post("/phones/{pid}/android/{op}")
async def android_op(pid: int, op: str, body: dict, user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    from app.infra.engines import phone as P
    if op in P.ANDROID_READ_OPS:
        kind = "phone.android.read"
    elif op in P.ANDROID_CONTROL_OPS:
        kind = "phone.android.control"
    else:
        raise HTTPException(404, "Ukendt handling")
    return await _enqueue(db, user, kind, {"phone_id": pid, "op": op, "args": body or {}}, title=f"Android: {op}")


# ------------------------------------------------------------------ Phone bridge (called BY the iPhone Shortcut)
async def _phone(authorization: str | None, perm: str) -> tuple[int, int, str, dict]:
    from app.infra.engines import phone as P
    tok = (authorization or "").removeprefix("Bearer ").strip()
    if not tok.startswith(P.TOKEN_PREFIX):
        raise HTTPException(401, "Mangler telefon-nøgle")
    async with system_session(SessionLocal) as s:
        d = await s.scalar(select(Device).where(Device.token_hash == P.sha(tok), Device.status == "active", Device.platform == "ios"))
        if not d:
            raise HTTPException(401, "Nøglen er ugyldig eller telefonen er fjernet")
        if not P.has_permission(d.settings, perm):
            raise HTTPException(403, f"Telefonen har ikke tilladelsen '{perm}' – slå den til under Infrastruktur → Telefoner")
        d.last_seen_at = datetime.now(timezone.utc)
        out = (d.id, d.user_id, d.name, dict(d.settings or {}))
        await s.commit()
        return out


def _rate(key: str) -> None:
    from app.core.ratelimit import DEFAULT_WINDOW
    if DEFAULT_WINDOW.hit(key, ((30, 60.0), (300, 3600.0))) > 0:
        raise HTTPException(429, "For mange kald – vent lidt")


class AskIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


@bridge.post("/ask")
async def phone_ask(body: AskIn, authorization: str | None = Header(default=None)):
    pid, uid, name, _ = await _phone(authorization, "ask")
    _rate(f"phone:{pid}")
    from app.services.assistant import make_llm
    msgs = [{"role": "system", "content": "Du er Jarvis. Svaret vises/læses op i en iPhone-genvej: svar kort på dansk, højst tre sætninger, ingen markdown."},
            {"role": "user", "content": body.text}]
    async with user_session(SessionLocal, uid) as s:
        try:
            text = await make_llm(s, None, "personal")[0](msgs, None, False)
        except Exception as e:  # noqa: BLE001
            raise HTTPException(503, f"AI'en er ikke klar: {str(e)[:200]}") from None
        await audit(s, f"phone:{pid}", "phone.ask", name, user_id=uid)
    return {"text": text}


class ShareIn(BaseModel):
    text: str = Field(default="", max_length=20000)
    url: str = Field(default="", max_length=2000)
    filename: str = Field(default="", max_length=120)
    data_base64: str = Field(default="", max_length=14_000_000)


@bridge.post("/share")
async def phone_share(body: ShareIn, authorization: str | None = Header(default=None)):
    """Share sheet → Jarvis: text/links become a to-do in Opgaver; a file is stored in data/phone/<user>/inbox."""
    import base64

    from app.db.models import Task
    from app.infra.paths import user_dir
    pid, uid, name, _ = await _phone(authorization, "share")
    _rate(f"phone:{pid}")
    if not (body.text.strip() or body.url.strip() or body.data_base64):
        raise HTTPException(400, "Intet at dele")
    saved = ""
    if body.data_base64:
        try:
            raw = base64.b64decode(body.data_base64, validate=True)
        except ValueError:
            raise HTTPException(400, "Filen kunne ikke læses") from None
        if len(raw) > 10 * 1024 * 1024:
            raise HTTPException(413, "Højst 10 MB")
        fname = re.sub(r"[^A-Za-z0-9._-]", "_", body.filename or "fil")[:100]
        dest = user_dir("phone", uid, "inbox") / f"{int(datetime.now().timestamp())}-{fname}"
        dest.write_bytes(raw)
        saved = str(dest)
    title = (body.text.strip().split("\n")[0] or body.url or body.filename or "Delt fra telefonen")[:200]
    notes = "\n".join(x for x in (body.text, body.url, f"Fil: {saved}" if saved else "") if x)
    async with user_session(SessionLocal, uid) as s:
        t = Task(title=f"📱 {title}", notes=notes[:20000], status="todo", priority=2)
        s.add(t)
        await s.commit()
        await audit(s, f"phone:{pid}", "phone.share", name, user_id=uid)
        return {"ok": True, "task_id": t.id, "file": bool(saved), "text": "Gemt i Jarvis"}


@bridge.get("/inbox")
async def phone_inbox(authorization: str | None = Header(default=None)):
    """Notifications + (with the 'approvals' permission) pending approvals – for a Shortcut that checks in."""
    from app.db.models import Notification
    pid, uid, _, settings = await _phone(authorization, "notify")
    async with user_session(SessionLocal, uid) as s:
        notes = (await s.scalars(select(Notification).where(Notification.read.is_(False)).order_by(Notification.id.desc()).limit(10))).all()
        out = {"notifications": [{"id": n.id, "title": n.title, "body": n.body[:300], "level": n.level} for n in notes]}
        if "approvals" in (settings.get("permissions") or []):
            aps = (await s.scalars(select(Approval).where(Approval.status == "pending").order_by(Approval.id.desc()).limit(10))).all()
            out["approvals"] = [{"id": a.id, "summary": a.summary[:300], "risk": a.risk} for a in aps]
    lines = [n["title"] for n in out["notifications"]] + [f"Godkend: {a['summary']}" for a in out.get("approvals", [])]
    out["text"] = "\n".join(lines) if lines else "Intet nyt."
    return out


class WorkflowIn(BaseModel):
    automation_id: int


@bridge.post("/workflow")
async def phone_workflow(body: WorkflowIn, authorization: str | None = Header(default=None)):
    """Start a routine the user has approved for THIS phone (Device.settings.workflows)."""
    pid, uid, name, settings = await _phone(authorization, "workflows")
    _rate(f"phone:{pid}")
    if body.automation_id not in (settings.get("workflows") or []):
        raise HTTPException(403, "Rutinen er ikke godkendt til denne telefon")
    from app.services.automation import run_automation
    await run_automation(body.automation_id)
    async with user_session(SessionLocal, uid) as s:
        await audit(s, f"phone:{pid}", "phone.workflow", str(body.automation_id), user_id=uid)
    return {"ok": True, "text": "Rutinen er startet"}


@bridge.post("/approvals/{aid}/{decision}")
async def phone_approve(aid: int, decision: str, authorization: str | None = Header(default=None)):
    if decision not in ("approve", "reject"):
        raise HTTPException(404, "Ukendt")
    pid, uid, name, _ = await _phone(authorization, "approvals")
    async with user_session(SessionLocal, uid) as s:
        a = await s.get(Approval, aid)
        if not a or a.status != "pending":
            raise HTTPException(400, "Godkendelsen findes ikke eller er allerede behandlet")
        await audit(s, f"phone:{pid}", f"approval.{decision}", f"#{aid} {a.tool}", user_id=uid, commit=False)
        if decision == "reject":
            a.status, a.decided_at = "rejected", datetime.now(timezone.utc)
            if a.agent.startswith("infra:"):
                await S.reject_from_approval(s, a)
            await s.commit()
            return {"ok": True, "text": "Afvist"}
        a.status = "approved"
        from app.services.assistant import execute_approval
        res = await execute_approval(s, a)
        return {"ok": bool(res.get("ok")), "text": "Godkendt" if res.get("ok") else f"Fejlede: {res.get('error')}"}


# ------------------------------------------------------------------ Google engine
class PropIn(BaseModel):
    name: str = Field(max_length=120)
    site_url: str = Field(default="", max_length=300)
    ga4_property: str = Field(default="", max_length=40)
    gsc_conn_id: str = Field(default="", max_length=40)
    ga4_conn_id: str = Field(default="", max_length=40)
    active: bool = True


def _prop(gp: GoogleProperty, conns: dict) -> dict:
    return {"id": gp.id, "name": gp.name, "site_url": gp.site_url, "ga4_property": gp.ga4_property, "gsc_conn_id": gp.gsc_conn_id,
            "ga4_conn_id": gp.ga4_conn_id, "active": gp.active, "last_sync_at": gp.last_sync_at.isoformat() if gp.last_sync_at else None,
            "gsc_connected": gp.gsc_conn_id in conns, "ga4_connected": gp.ga4_conn_id in conns,
            "recommendations": [r for r in (gp.recommendations or []) if r.get("status") != "dismissed"][:30],
            "summary": {k: (gp.snapshot or {}).get(k) for k in ("period", "fetched_at")} |
                       {"search": ((gp.snapshot or {}).get("search") or {}).get("compare"),
                        "analytics": {k: ((gp.snapshot or {}).get("analytics") or {}).get(k) for k in ("totals", "change_pct", "trend")}}}


async def _conns(user_id: int, kinds: tuple[str, ...]) -> dict:
    from app.services import connect as C
    async with system_session(SessionLocal) as s:
        return {c["id"]: c for c in await C.load(s, user_id) if c.get("kind") in kinds}


@router.get("/google/properties")
async def google_props(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    conns = await _conns(user.id, ("gsc", "ga4"))
    rows = (await db.scalars(select(GoogleProperty).order_by(GoogleProperty.id))).all()
    return {"properties": [_prop(g, conns) for g in rows],
            "connections": [{"id": c["id"], "kind": c["kind"], "account": c.get("account", ""), "status": c.get("status", "ok")} for c in conns.values()],
            "setup": "docs/GOOGLE_ENGINE.md"}


def _check_prop(body: PropIn, conns: dict) -> None:
    if body.gsc_conn_id and conns.get(body.gsc_conn_id, {}).get("kind") != "gsc":
        raise HTTPException(400, "Search Console-forbindelsen findes ikke")
    if body.ga4_conn_id and conns.get(body.ga4_conn_id, {}).get("kind") != "ga4":
        raise HTTPException(400, "Analytics-forbindelsen findes ikke")
    if body.ga4_property and not re.fullmatch(r"(properties/)?\d{3,20}", body.ga4_property):
        raise HTTPException(400, "GA4-egenskaben er et tal, fx 123456789")
    if body.site_url and not (body.site_url.startswith("sc-domain:") or body.site_url.startswith("https://") or body.site_url.startswith("http://")):
        raise HTTPException(400, "Search Console-egenskaben er fx sc-domain:eksempel.dk eller https://eksempel.dk/")


@router.post("/google/properties")
async def add_prop(body: PropIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    conns = await _conns(user.id, ("gsc", "ga4"))
    _check_prop(body, conns)
    gp = GoogleProperty(**body.model_dump())
    db.add(gp)
    await db.commit()
    return _prop(gp, conns)


@router.patch("/google/properties/{pid}")
async def edit_prop(pid: int, body: PropIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    gp = await db.get(GoogleProperty, pid)
    if not gp:
        raise HTTPException(404, "Websitet findes ikke")
    conns = await _conns(user.id, ("gsc", "ga4"))
    _check_prop(body, conns)
    for k, v in body.model_dump().items():
        setattr(gp, k, v)
    await db.commit()
    return _prop(gp, conns)


@router.delete("/google/properties/{pid}")
async def del_prop(pid: int, db: AsyncSession = Depends(get_db)):
    gp = await db.get(GoogleProperty, pid)
    if not gp:
        raise HTTPException(404, "Websitet findes ikke")
    await db.delete(gp)
    await db.commit()
    return {"ok": True}


@router.get("/google/discover")
async def google_discover(user: User = Depends(current_user)):
    """List the Search Console sites and GA4 properties the connected Google accounts can see (real API calls)."""
    from app.infra.engines import google as G
    out = {"sites": [], "properties": [], "errors": []}
    for cid, c in (await _conns(user.id, ("gsc", "ga4"))).items():
        try:
            tok = await G._token(user.id, cid)
            if c["kind"] == "gsc":
                out["sites"] += [{"conn_id": cid, "site_url": s.get("siteUrl"), "permission": s.get("permissionLevel")} for s in await G.gsc_sites(tok)]
            else:
                out["properties"] += [{"conn_id": cid, **p} for p in await G.ga4_properties(tok)]
        except R.TaskError as e:
            out["errors"].append({"conn_id": cid, "error": str(e)})
    return out


@router.post("/google/properties/{pid}/sync")
async def sync_prop(pid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not await db.get(GoogleProperty, pid):
        raise HTTPException(404, "Websitet findes ikke")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M")
    return await _enqueue(db, user, "google.sync", {"property_id": pid, "notify": True}, key=f"gsync-manual-{pid}-{stamp}",
                          title="Hent Google-data")


@router.get("/google/properties/{pid}/report")
async def prop_report(pid: int, db: AsyncSession = Depends(get_db)):
    from app.infra.engines.google import weekly_report
    gp = await db.get(GoogleProperty, pid)
    if not gp:
        raise HTTPException(404, "Websitet findes ikke")
    if not gp.snapshot:
        raise HTTPException(409, "Ingen data endnu – tryk 'Hent data' først")
    return {"report": weekly_report(gp.name, gp.snapshot), "snapshot": gp.snapshot}


async def _setup_props(user_id: int, db, conns: dict) -> list[str]:
    """First visit after login: find the user's websites and GA4 properties and create them – nothing to type."""
    from app.infra.engines import google as G
    sites, props, errors = [], [], []
    for cid, c in conns.items():
        try:
            tok = await G._token(user_id, cid)
            if c["kind"] == "gsc":
                sites += [{"conn_id": cid, "site_url": x.get("siteUrl"), "permission": x.get("permissionLevel")} for x in await G.gsc_sites(tok)]
            else:
                props += [{"conn_id": cid, **p} for p in await G.ga4_properties(tok)]
        except R.TaskError as e:
            errors.append(str(e))
    for m in G.match_properties(sites, props):
        db.add(GoogleProperty(**m))
    await db.commit()
    return errors


@router.get("/google/overview")
async def google_overview(refresh: bool = False, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Everything the Google card needs in one call. Connected → websites are found, data is fetched (at most every
    12 hours unless refresh=1) directly in this request – no worker or Mac – and summarised."""
    from app.infra.engines import google as G
    from app.services.appbuilder import secret
    conns = await _conns(user.id, ("gsc", "ga4"))
    if not conns:
        async with system_session(SessionLocal) as s:
            ready = bool(await secret(s, "google_oauth_client_id")) and bool(await secret(s, "google_oauth_client_secret"))
        return {"connected": False, "can_connect": ready, "sites": [], "errors": []}
    errors: list[str] = []
    rows = (await db.scalars(select(GoogleProperty).where(GoogleProperty.active.is_(True)).order_by(GoogleProperty.id))).all()
    if not rows:
        errors += await _setup_props(user.id, db, conns)
        rows = (await db.scalars(select(GoogleProperty).where(GoogleProperty.active.is_(True)).order_by(GoogleProperty.id))).all()
    now = datetime.now(timezone.utc)
    stale = [g.id for g in rows if refresh or not g.last_sync_at or (now - g.last_sync_at).total_seconds() > 12 * 3600][:4]
    for pid in stale:
        t = await S.run_now(user.id, "google.sync", {"property_id": pid}, title="Hent Google-data")
        if t["status"] != R.COMPLETED and t.get("error"):
            errors.append(t["error"])
    out = []
    for g in rows:
        await db.refresh(g)
        out.append({"id": g.id, "name": g.name, "site_url": g.site_url, "has_search": bool(g.site_url and g.gsc_conn_id),
                    "has_analytics": bool(g.ga4_property and g.ga4_conn_id), **G.overview(g.snapshot or {})})
    accounts = sorted({c.get("account", "") for c in conns.values() if c.get("account")})
    return {"connected": True, "accounts": accounts, "sites": out, "errors": list(dict.fromkeys(errors))[:3]}


class RecIn(BaseModel):
    status: str


@router.post("/google/properties/{pid}/recommendations")
async def set_rec(pid: int, rid: str, body: RecIn, db: AsyncSession = Depends(get_db)):
    """Track implemented recommendations: marking one 'implemented' freezes today's value as the baseline."""
    if body.status not in ("open", "implemented", "dismissed"):
        raise HTTPException(400, "status: open, implemented eller dismissed")
    gp = await db.get(GoogleProperty, pid)
    if not gp:
        raise HTTPException(404, "Websitet findes ikke")
    recs = [dict(r) for r in (gp.recommendations or [])]
    hit = next((r for r in recs if r["id"] == rid), None)
    if not hit:
        raise HTTPException(404, "Anbefalingen findes ikke")
    hit["status"] = body.status
    if body.status == "implemented":
        hit["implemented_at"] = datetime.now(timezone.utc).isoformat()
    gp.recommendations = recs
    await db.commit()
    return hit


# ------------------------------------------------------------------ Social engine
class AccountIn(BaseModel):
    platform: str
    token: str = Field(default="", max_length=4000)
    fields: dict = {}


class PostIn(BaseModel):
    title: str = Field(default="", max_length=200)
    body: str = Field(default="", max_length=20000)
    platforms: list[str] = []
    variants: dict = {}
    media: list[dict] = []
    profile: str = Field(default="", max_length=120)
    scheduled_at: datetime | None = None


class ApproveIn(BaseModel):
    scheduled_at: datetime | None = None


def _post(p: SocialPost, pubs: list[SocialPublication]) -> dict:
    return {"id": p.id, "title": p.title, "body": p.body, "platforms": p.platforms, "variants": p.variants, "media": p.media,
            "status": p.status, "profile": p.profile, "scheduled_at": p.scheduled_at.isoformat() if p.scheduled_at else None,
            "approved_at": p.approved_at.isoformat() if p.approved_at else None,
            "publications": [{"platform": x.platform, "status": x.status, "url": x.url, "error": x.error, "metrics": x.metrics,
                              "published_at": x.published_at.isoformat() if x.published_at else None} for x in pubs if x.post_id == p.id]}


@router.get("/social/platforms")
async def social_platforms(user: User = Depends(current_user)):
    from app.infra.engines import social as SO
    conns = await _conns(user.id, tuple(f"social_{k}" for k in SO.PLATFORMS))
    have = {c["kind"].removeprefix("social_"): c for c in conns.values()}
    trusted = set((user.preferences or {}).get("social_trusted") or [])
    return [{"key": k, "name": p.name, "text": p.text, "image": p.image, "video": p.video, "limits": p.limits, "auth": p.auth,
             "fields": list(p.fields), "connected": k in have, "account": (have.get(k) or {}).get("account", ""),
             "trusted": k in trusted, "free": True} for k, p in SO.PLATFORMS.items()]


@router.post("/social/accounts")
async def social_account(body: AccountIn, user: User = Depends(current_user)):
    """Store a platform token (encrypted, never sent back) + the account fields the adapter needs."""
    import time as _t

    from app.infra.engines import social as SO
    from app.services import connect as C
    p = SO.PLATFORMS.get(body.platform)
    if not p:
        raise HTTPException(400, "Ukendt platform")
    fields = {k: str(body.fields.get(k, "")).strip()[:200] for k in p.fields}
    missing = [k for k, v in fields.items() if not v]
    if missing:
        raise HTTPException(400, f"Mangler: {', '.join(missing)}")
    async with system_session(SessionLocal) as s:
        conns = await C.load(s, user.id)
        old = next((c for c in conns if c.get("kind") == f"social_{body.platform}"), None)
        if p.auth == "google":
            if not old:
                raise HTTPException(409, f"Log ind med Google for {p.name} under Forbindelser først")
            old["fields"] = fields
            await C.upsert(s, user.id, old)
            return {"ok": True, "platform": body.platform}
        if len(body.token.strip()) < 20:
            raise HTTPException(400, "Indsæt adgangstokenet fra platformens udviklerværktøj")
        conn = {"id": (old or {}).get("id") or C.new_id(f"social_{body.platform}"), "kind": f"social_{body.platform}", "name": p.name,
                "url": "", "auth": {"type": "token", "token": body.token.strip()}, "fields": fields, "tools": [], "since": int(_t.time()), "status": "ok"}
        await C.upsert(s, user.id, conn)
        await audit(s, "user", "social.connect", body.platform, user_id=user.id)
    return {"ok": True, "platform": body.platform}


@router.delete("/social/accounts/{platform}")
async def social_disconnect(platform: str, user: User = Depends(current_user)):
    from app.services import connect as C
    async with system_session(SessionLocal) as s:
        conns = await C.load(s, user.id)
        left = [c for c in conns if c.get("kind") != f"social_{platform}"]
        await C.save(s, user.id, left)
        await audit(s, "user", "social.disconnect", platform, user_id=user.id)
    return {"ok": True}


class TrustIn(BaseModel):
    platform: str
    trusted: bool


@router.put("/social/trust")
async def social_trust(body: TrustIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Per-platform trusted automatic publishing – off by default, the user turns it on explicitly."""
    from app.infra.engines import social as SO
    if body.platform not in SO.PLATFORMS:
        raise HTTPException(400, "Ukendt platform")
    u = await db.get(User, user.id)
    prefs = dict(u.preferences or {})
    cur = set(prefs.get("social_trusted") or [])
    cur = cur | {body.platform} if body.trusted else cur - {body.platform}
    prefs["social_trusted"] = sorted(cur)
    u.preferences = prefs
    await db.commit()
    await audit(db, "user", "social.trust", body.platform, "on" if body.trusted else "off")
    return {"trusted": prefs["social_trusted"]}


@router.get("/social/posts")
async def social_posts(db: AsyncSession = Depends(get_db)):
    posts = (await db.scalars(select(SocialPost).order_by(SocialPost.id.desc()).limit(200))).all()
    pubs = (await db.scalars(select(SocialPublication).where(SocialPublication.post_id.in_([p.id for p in posts] or [0])))).all()
    items = [_post(p, pubs) for p in posts]
    cal = {s: [i for i in items if i["status"] == s] for s in ("draft", "awaiting_approval", "scheduled", "published", "failed")}
    cal["published"] += [i for i in items if i["status"] == "partially_published"]
    return {"posts": items, "calendar": cal}


@router.post("/social/posts")
async def new_post(body: PostIn, db: AsyncSession = Depends(get_db)):
    from app.infra.engines import social as SO
    try:
        plats = SO.clean_platforms(body.platforms)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    p = SocialPost(title=body.title, body=body.body, platforms=plats, variants=body.variants, media=body.media[:10], profile=body.profile,
                   status="draft", scheduled_at=body.scheduled_at)
    db.add(p)
    await db.commit()
    return _post(p, [])


@router.patch("/social/posts/{pid}")
async def edit_post(pid: int, body: PostIn, db: AsyncSession = Depends(get_db)):
    from app.infra.engines import social as SO
    p = await db.get(SocialPost, pid)
    if not p:
        raise HTTPException(404, "Opslaget findes ikke")
    if p.status in ("scheduled", "published", "partially_published"):
        raise HTTPException(409, "Opslaget er planlagt eller udgivet – lav en kopi for at ændre det")
    try:
        p.platforms = SO.clean_platforms(body.platforms or p.platforms)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    p.title, p.body, p.variants, p.media, p.profile = body.title, body.body, body.variants or p.variants, body.media[:10], body.profile
    p.scheduled_at = body.scheduled_at
    if p.status == "awaiting_approval":
        p.status = "draft"                      # an edit after asking for approval needs a new approval
    await db.commit()
    return _post(p, [])


@router.post("/social/posts/{pid}/request-approval")
async def request_approval(pid: int, db: AsyncSession = Depends(get_db)):
    p = await db.get(SocialPost, pid)
    if not p or p.status not in ("draft", "failed"):
        raise HTTPException(409, "Kun kladder kan sendes til godkendelse")
    p.status = "awaiting_approval"
    await db.commit()
    return _post(p, [])


@router.post("/social/posts/{pid}/approve")
async def approve_post(pid: int, body: ApproveIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """The user's explicit yes: one publish task per platform, run at the scheduled time. Idempotent per (post, platform)."""
    p = await db.get(SocialPost, pid)
    if not p:
        raise HTTPException(404, "Opslaget findes ikke")
    if p.status in ("published",):
        raise HTTPException(409, "Opslaget er allerede udgivet")
    when = body.scheduled_at or p.scheduled_at
    if when and when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    pubs = {x.platform: x for x in (await db.scalars(select(SocialPublication).where(SocialPublication.post_id == pid))).all()}
    tasks = []
    for plat in p.platforms:
        if pubs.get(plat) and pubs[plat].status in ("published", "uncertain", "publishing"):
            continue                            # never send twice; uncertain ones need the user to check first
        tasks.append(await _enqueue(db, user, "social.publish", {"post_id": pid, "platform": plat}, key=f"pub-{pid}-{plat}",
                                    run_after=when, approved=True, title=f"Udgiv \"{(p.title or p.body)[:60]}\" på {plat}"))
    p.status, p.approved_at, p.scheduled_at = "scheduled", datetime.now(timezone.utc), when
    await db.commit()
    await audit(db, "user", "social.approve", f"post:{pid}", details={"platforms": p.platforms})
    return {"post": _post(p, []), "tasks": tasks}


class GenIn(BaseModel):
    topic: str = Field(max_length=1000)
    platforms: list[str] = []
    profile: str = Field(default="", max_length=120)
    tone: str = Field(default="", max_length=80)
    count: int = 1


@router.post("/social/generate")
async def generate_posts(body: GenIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    return await _enqueue(db, user, "social.generate", body.model_dump(exclude_defaults=True) | {"topic": body.topic},
                          key=f"gen-{stamp}", title=f"Udkast: {body.topic[:80]}")


class WriteIn(BaseModel):
    topic: str = Field(min_length=3, max_length=1000)
    platforms: list[str] = ["instagram", "facebook"]
    tone: str = Field(default="", max_length=80)


@router.post("/social/write")
async def write_posts(body: WriteIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Write the post now (free AI) and return the texts per platform, ready to share from the phone. No accounts,
    no developer apps: the phone's own share sheet sends it to Instagram, Facebook, LinkedIn or TikTok."""
    try:
        t = await S.run_now(user.id, "social.generate", {"topic": body.topic, "platforms": body.platforms, "tone": body.tone, "count": 1},
                            title=f"Opslag: {body.topic[:80]}")
    except R.TaskError as e:
        raise _err(e) from e
    if t["status"] != R.COMPLETED:
        raise HTTPException(502, t.get("error") or "Jarvis kunne ikke skrive opslaget lige nu – prøv igen")
    ids = (t.get("result") or {}).get("drafts") or []
    posts = (await db.scalars(select(SocialPost).where(SocialPost.id.in_(ids)))).all() if ids else []
    return {"posts": [{"id": p.id, "title": p.title, "body": p.body,
                       "variants": {k: v for k, v in (p.variants or {}).items() if not k.startswith("_")},
                       "image_idea": ((p.variants or {}).get("_meta") or {}).get("image_concept", "")} for p in posts]}


@router.delete("/social/posts/{pid}")
async def delete_post(pid: int, db: AsyncSession = Depends(get_db)):
    p = await db.get(SocialPost, pid)
    if not p:
        raise HTTPException(404, "Opslaget findes ikke")
    if p.status in ("scheduled", "published", "partially_published"):
        raise HTTPException(409, "Planlagte/udgivne opslag kan ikke slettes her – annullér opgaven først")
    await db.delete(p)
    await db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ Media engine
class ProjectIn(BaseModel):
    title: str = Field(default="", max_length=200)
    kind: str = "video"
    aspect: str = "9:16"
    spec: dict = {}


def _proj(p: MediaProject) -> dict:
    return {"id": p.id, "title": p.title, "kind": p.kind, "aspect": p.aspect, "status": p.status, "spec": p.spec, "output": p.output,
            "assets": [{k: v for k, v in a.items() if k != "path"} for a in (p.assets or [])],
            "updated_at": p.updated_at.isoformat() if p.updated_at else None}


@router.get("/media/projects")
async def media_projects(db: AsyncSession = Depends(get_db)):
    return [_proj(p) for p in (await db.scalars(select(MediaProject).order_by(MediaProject.id.desc()).limit(100))).all()]


@router.post("/media/projects")
async def new_project(body: ProjectIn, db: AsyncSession = Depends(get_db)):
    from app.infra.engines import media as M
    if body.kind not in ("video", "image", "audio"):
        raise HTTPException(400, "kind: video, image eller audio")
    if body.kind == "video":
        try:
            M.validate_spec({**body.spec, "aspect": body.aspect})
            M.frame_size(body.aspect, 1080)
        except R.TaskError as e:
            raise HTTPException(400, str(e)) from e
    p = MediaProject(title=body.title or "Nyt projekt", kind=body.kind, aspect=body.aspect, spec=body.spec, status="draft")
    db.add(p)
    await db.commit()
    await db.refresh(p)
    return _proj(p)


@router.post("/media/projects/{pid}/render")
async def render_project(pid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    p = await db.get(MediaProject, pid)
    if not p:
        raise HTTPException(404, "Projektet findes ikke")
    stamp = (p.updated_at or datetime.now(timezone.utc)).strftime("%Y%m%d%H%M%S")
    return await _enqueue(db, user, "media.render_video", {"project_id": pid, "notify": True}, key=f"render-{pid}-{stamp}",
                          title=f"Render \"{p.title[:60]}\"")


class ExportIn(BaseModel):
    aspects: list[str]


@router.post("/media/projects/{pid}/export")
async def export_project(pid: int, body: ExportIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not await db.get(MediaProject, pid):
        raise HTTPException(404, "Projektet findes ikke")
    return await _enqueue(db, user, "media.export", {"project_id": pid, "aspects": body.aspects}, title="Eksportér til sociale formater",
                          key=f"export-{pid}-{'-'.join(sorted(body.aspects))}-{datetime.now(timezone.utc):%Y%m%d%H%M}")


@router.get("/media/projects/{pid}/file")
async def project_file(pid: int, which: str = "output", user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    p = await db.get(MediaProject, pid)
    if not p:
        raise HTTPException(404, "Projektet findes ikke")
    if which == "output":
        path = (p.output or {}).get("path", "")
    else:
        path = next((a.get("path", "") for a in (p.assets or []) if a.get("kind") == "export" and a.get("aspect") == which), "")
    if not path:
        raise HTTPException(404, "Filen findes ikke endnu")
    return FileResponse(_file_for(user.id, path))


@public.get("/media/public")
async def media_public(p: str, e: int, s: str):
    """Signed, expiring link so Instagram/Facebook/Pinterest/Google can fetch a rendered file. No login, no listing."""
    from app.infra.engines.media import check_signature
    from app.infra.paths import data_root, inside
    if not check_signature(p, e, s):
        raise HTTPException(403, "Linket er udløbet eller ugyldigt")
    path = Path(p)
    if not path.is_file() or not inside(path, data_root() / "media"):
        raise HTTPException(404, "Findes ikke")
    return FileResponse(path)
