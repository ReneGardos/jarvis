"""Universel styring: overblik på alle enheder, fjernsessioner (WebSocket + HTTPS), pause/stop af opgaver og nødstop."""
from __future__ import annotations

import asyncio
import json
import time

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import _user_from_token, current_user, require_feature
from app.api.routes.devices import _dev, _device
from app.db.models import Approval, Device, DeviceAction, Job, RemoteFrame, RemoteInput, RemoteSession, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.services import devices as dv
from app.services import remote as R

router = APIRouter(prefix="/api", tags=["remote"])
USER = [Depends(require_feature("computer"))]
CLOSED = 4410                       # egen lukkekode: sessionen er slut (forbind ikke igen)


# ------------------------------------------------------------------ overblik (samme på alle enheder)
@router.get("/control/overview", dependencies=USER)
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from app.orchestration import service
    from app.orchestration import states as S
    await R.tidy(db)
    devs = (await db.scalars(select(Device).where(Device.status == "active", Device.platform.notin_((*dv.PHONE_PLATFORMS, "cloud"))).order_by(Device.id))).all()
    names = {d.id: d.name for d in devs}
    acts = (await db.scalars(select(DeviceAction).where(DeviceAction.device_id.in_(list(names) or [0]), DeviceAction.network_device_id.is_(None),
                                                        DeviceAction.action.notin_(("remote_start", "net_scan"))).order_by(DeviceAction.id.desc()).limit(40))).all()
    ses = (await db.scalars(select(RemoteSession).where(RemoteSession.status != "closed"))).all()
    jobs = (await db.scalars(select(Job).order_by(Job.id.desc()).limit(25))).all()
    appr = (await db.scalars(select(Approval).where(Approval.status == "pending").order_by(Approval.id.desc()).limit(20))).all()
    return {"stopped_at": await R.stopped(db, user.id),
            "devices": [{**_dev(d), "perm": R.perms(d.settings), "live": "remote_start" in (d.capabilities or []), "latest": dv.MAC_LATEST} for d in devs],
            "sessions": [R.session_dict(s, names.get(s.device_id, ""), [{"client": v.client, "name": v.name} for v in await R.viewers(db, s.id)]) for s in ses],
            "tasks": [{**dv.action_dict(a, with_image=False), "device": names.get(a.device_id, "")} for a in acts],
            "jobs": [{**service.job_dict(j, full=False), "open": j.status not in S.TERMINAL} for j in jobs],
            "approvals": [{"id": a.id, "agent": a.agent, "tool": a.tool, "summary": a.summary or a.tool, "risk": a.risk, "created_at": a.created_at} for a in appr],
            "perms": R.PERMS}


class DevicePatch(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    perm: dict[str, bool] | None = None


@router.patch("/devices/{did}", dependencies=USER)
async def update_device(did: int, body: DevicePatch, db: AsyncSession = Depends(get_db)):
    d = await db.get(Device, did)
    if not d or d.status != "active":
        raise HTTPException(404, "Computeren findes ikke")
    if body.name and body.name.strip():
        d.name = body.name.strip()
    if body.perm is not None:
        p = {**R.perms(d.settings), **{k: bool(v) for k, v in body.perm.items() if k in R.PERMS}}
        d.settings = {**(d.settings or {}), "perm": p}
        if not p["see"] or not p["control"]:                # en åben session må ikke fortsætte med gamle rettigheder
            for s in (await db.scalars(select(RemoteSession).where(RemoteSession.device_id == did, RemoteSession.status != "closed"))).all():
                await _close(db, s, "Rettighederne blev ændret")
    await db.commit()
    return {**_dev(d), "perm": R.perms(d.settings)}


# ------------------------------------------------------------------ opgaver: pause, fortsæt, stop
@router.post("/device-actions/{aid}/{what}", dependencies=USER)
async def steer_action(aid: int, what: str, db: AsyncSession = Depends(get_db)):
    if what not in ("pause", "resume", "stop"):
        raise HTTPException(404, "Ukendt handling")
    a = await db.get(DeviceAction, aid)
    if not a:
        raise HTTPException(404, "Opgaven findes ikke")
    if a.status not in ("queued", "running", "awaiting"):
        raise HTTPException(409, "Opgaven er allerede afsluttet")
    if what == "stop":                                      # hjælperen ser det ved næste skridt og slipper opgaven
        a.status, a.error, a.finished_at = "cancelled", "Stoppet af dig", R.now()
    a.control = {"pause": "pause", "resume": "", "stop": "stop"}[what]
    await db.commit()
    return dv.action_dict(a, with_image=False)


class ProgressIn(BaseModel):
    line: str = Field(default="", max_length=300)


@router.post("/device/actions/{aid}/progress")
async def progress(aid: int, body: ProgressIn, x_device_token: str | None = Header(default=None)):
    """Hjælperen melder et skridt og får at vide, om du har trykket pause eller stop."""
    d = await _device(x_device_token)
    async with user_session(SessionLocal, d.user_id) as s:
        a = await s.get(DeviceAction, aid)
        if not a or a.device_id != d.id:
            raise HTTPException(404, "Handlingen findes ikke")
        if a.status not in ("running", "queued"):
            raise HTTPException(409, f"Handlingen er allerede {a.status}")
        if body.line:
            a.progress = [*(a.progress or []), {"at": R.now().isoformat(), "text": body.line}][-60:]
            await s.commit()
        return {"control": a.control or ""}


# ------------------------------------------------------------------ nødstop
@router.post("/control/stop", dependencies=USER)
async def stop_everything(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await R.emergency_stop(db, user.id)


@router.post("/control/release", dependencies=USER)
async def release(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await R.set_stopped(db, user.id, False)
    await db.commit()
    return {"stopped": False}


# ------------------------------------------------------------------ fjernsession: app-siden
class ClientIn(BaseModel):
    client: str = Field(min_length=4, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(default="", max_length=60)


async def started(db: AsyncSession, did: int, a: DeviceAction, ok: bool, error: str) -> None:
    """Computeren har svaret på remote_start: fejl lukker sessionen med forklaringen, en bemærkning vises under skærmen."""
    try:
        s = await db.get(RemoteSession, int(float((a.args or {}).get("session") or 0)))
    except (TypeError, ValueError):
        return
    if not s or s.device_id != did or s.status == "closed":
        return
    if not ok:
        await _close(db, s, (error or "Computeren kunne ikke vise skærmen")[:200])
    else:
        s.reason = str((a.result or {}).get("note") or "")[:200]


async def _session(db: AsyncSession, sid: int) -> RemoteSession:
    s = await db.get(RemoteSession, sid)
    if not s:
        raise HTTPException(404, "Sessionen findes ikke")
    return s


async def _close(db: AsyncSession, s: RemoteSession, why: str) -> None:
    s.status, s.ended_at, s.reason = "closed", R.now(), why
    await db.commit()
    R.hub.event("input", s.id).set()
    R.hub.event("frame", s.id).set()


@router.post("/devices/{did}/remote", dependencies=USER)
async def start_session(did: int, body: ClientIn, db: AsyncSession = Depends(get_db)):
    d = await db.get(Device, did)
    if not d or d.status != "active":
        raise HTTPException(404, "Computeren findes ikke eller er ikke parret")
    if not dv.is_online(d.last_seen_at):
        raise HTTPException(409, f"{d.name} er offline – tænd den, og tjek at Jarvis-hjælperen kører")
    try:
        s = await R.open_session(db, d, body.client, body.name)
    except ValueError as e:
        raise HTTPException(409, str(e)) from None
    return R.session_dict(s, d.name)


@router.get("/remote/{sid}", dependencies=USER)
async def get_session(sid: int, db: AsyncSession = Depends(get_db)):
    s = await _session(db, sid)
    return R.session_dict(s, "", [{"client": v.client, "name": v.name} for v in await R.viewers(db, sid)])


@router.post("/remote/{sid}/take", dependencies=USER)
async def take_control(sid: int, body: ClientIn, db: AsyncSession = Depends(get_db)):
    """Tag styringen på denne enhed. Den, der styrede før, kan stadig se med."""
    s = await _session(db, sid)
    if s.status == "closed":
        raise HTTPException(410, s.reason or "Sessionen er lukket")
    s.controller, s.controller_name = body.client, body.name
    await db.commit()
    R.hub.event("frame", sid).set()
    return R.session_dict(s)


@router.post("/remote/{sid}/state/{what}", dependencies=USER)
async def set_state(sid: int, what: str, db: AsyncSession = Depends(get_db)):
    s = await _session(db, sid)
    if what == "close":
        await _close(db, s, "Lukket af dig")
    elif what in ("pause", "resume") and s.status != "closed":
        s.status = "paused" if what == "pause" else "open"
        await db.commit()
        R.hub.event("input", sid).set()
        R.hub.event("frame", sid).set()
    else:
        raise HTTPException(409, "Sessionen er lukket" if s.status == "closed" else "Ukendt tilstand")
    return R.session_dict(s)


async def _push_input(db: AsyncSession, s: RemoteSession, client: str, raw) -> None:
    ev = R.clean_events(raw)
    if not ev or s.status != "open" or s.controller != client:
        return
    if s.id in R.hub.device:
        R.hub.put_input(s.id, ev)
    else:
        db.add(RemoteInput(session_id=s.id, events=ev, at=R.now()))
        await db.commit()


async def _latest(db: AsyncSession, sid: int, after: int) -> tuple[int, bytes] | None:
    f = R.hub.frames.get(sid) if sid in R.hub.device else None
    if f is None:
        n = await db.scalar(select(RemoteFrame.n).where(RemoteFrame.session_id == sid))
        if n is None or n == after:
            return None
        row = await db.scalar(select(RemoteFrame).where(RemoteFrame.session_id == sid).execution_options(populate_existing=True))
        return (row.n, bytes(row.data)) if row else None
    return f if f[0] != after else None


class InputIn(ClientIn):
    events: list[dict] = Field(default=[], max_length=200)


@router.post("/remote/{sid}/input", dependencies=USER)
async def http_input(sid: int, body: InputIn, db: AsyncSession = Depends(get_db)):
    s = await _session(db, sid)
    if s.status == "closed":
        raise HTTPException(410, s.reason or "Sessionen er lukket")
    if s.controller != body.client:
        raise HTTPException(409, f"{s.controller_name or 'En anden enhed'} styrer lige nu – tryk “Tag styringen”")
    await _push_input(db, s, body.client, body.events)
    return {"ok": True}


@router.get("/remote/{sid}/frame", dependencies=USER)
async def http_frame(sid: int, client: str, name: str = "", after: int = 0, w: int = 1280, fps: float = 4, seen: str = "",
                     user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Reservevej uden WebSocket: næste billede (venter højst 6 sek.) eller 204."""
    ClientIn(client=client, name=name[:60])
    s = await _session(db, sid)
    if s.status == "closed":
        raise HTTPException(410, s.reason or "Sessionen er lukket")
    await _quality(db, s, w, fps)
    if await R.see(db, s, client, name[:60], "http"):
        after = -1
    end = time.monotonic() + 6
    while time.monotonic() < end:
        async with user_session(SessionLocal, user.id) as q:
            f = await _latest(q, sid, after)
            s = await q.get(RemoteSession, sid)
        if s is None or s.status == "closed":
            raise HTTPException(410, (s.reason if s else "") or "Sessionen er lukket")
        st = _viewer_state(s, client)
        if not f and seen and seen != f"{st['state']}|{int(st['mine'])}|{st['who']}":
            return Response(R.pack(st), media_type="application/octet-stream")          # pause/styring er skiftet, skærmen er den samme
        if f:
            meta, jpg = R.unpack(f[1])
            return Response(R.pack({**meta, **st}, jpg), media_type="application/octet-stream",
                            headers={"X-Frame": str(f[0]), "Access-Control-Expose-Headers": "X-Frame", "Cache-Control": "no-store"})
        await R.hub.wait("frame", sid, 0.25)
    return Response(status_code=204)


async def _quality(db, s: RemoteSession, w: int, fps: float) -> None:
    q = {"w": max(320, min(2560, int(w))), "fps": max(0.5, min(15.0, float(fps)))}
    if (s.quality or {}) != q:
        s.quality = q
        await db.commit()


def _viewer_state(s: RemoteSession, client: str) -> dict:
    return {"state": s.status, "mine": s.controller == client, "who": s.controller_name, "note": s.reason or ""}


@router.websocket("/remote/view")
async def ws_view(ws: WebSocket, session: int):
    """App-siden live. Første besked skal være {"token","client","name"} – nøglen står aldrig i adressen (den ville havne i logge)."""
    await ws.accept()
    try:
        hello = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
        me = ClientIn(client=str(hello.get("client") or ""), name=str(hello.get("name") or "")[:60])
        async with SessionLocal() as db:
            user = await _user_from_token(str(hello.get("token") or ""), db)
            from app.services.accounts import has_feature
            if not has_feature(user.role or "user", getattr(user, "features", None), "computer"):
                raise HTTPException(403, "Ingen adgang")
            uid = user.id
    except WebSocketDisconnect:
        return
    except Exception:  # noqa: BLE001 – udløbet login, ugyldig besked …
        return await ws.close(4401, "Log ind igen")
    sent, last_state, stop = -1, None, asyncio.Event()

    async def reader():
        try:
            while True:
                m = json.loads(await ws.receive_text())
                async with user_session(SessionLocal, uid) as db:
                    s = await db.get(RemoteSession, session)
                    if not s or s.status == "closed":
                        return
                    if m.get("in"):
                        await _push_input(db, s, me.client, m["in"])
                    if isinstance(m.get("q"), dict):
                        await _quality(db, s, m["q"].get("w") or 1280, m["q"].get("fps") or 6)
        except (WebSocketDisconnect, RuntimeError, ValueError, TypeError):
            pass
        finally:
            stop.set()
    task = asyncio.create_task(reader())
    seen = 0.0
    try:
        while not stop.is_set():
            async with user_session(SessionLocal, uid) as db:
                s = await db.get(RemoteSession, session)
                if not s:
                    return await ws.close(CLOSED, "Sessionen findes ikke")
                if s.status == "closed":
                    await ws.send_text(json.dumps({"state": "closed", "why": s.reason}))
                    return await ws.close(CLOSED, "Lukket")
                if time.monotonic() - seen > 5:
                    if await R.see(db, s, me.client, me.name):
                        sent = -1
                        R.hub.again.add(session)
                    seen = time.monotonic()
                st = {**_viewer_state(s, me.client), "live": R.session_dict(s)["live"]}
                f = await _latest(db, session, sent)
            if st != last_state:
                last_state = st
                await ws.send_text(json.dumps(st))
            if f:
                sent = f[0]
                await ws.send_bytes(f[1])
            # samme instans: vågn med det samme ved nyt billede (tjek tilstanden hvert sekund). Ellers spørg databasen 5 gange i sekundet
            local = session in R.hub.device
            t_end = time.monotonic() + 1
            while local and not stop.is_set() and time.monotonic() < t_end:
                if await R.hub.wait("frame", session, 0.5):
                    g = R.hub.frames.get(session)
                    if g and g[0] != sent:
                        sent = g[0]
                        await ws.send_bytes(g[1])
                    else:
                        break                                # noget andet er ændret (styring, pause, luk)
            if not local:
                await R.hub.wait("frame", session, 0.2)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        task.cancel()


# ------------------------------------------------------------------ fjernsession: computer-siden
async def _device_tick(db: AsyncSession, sid: int, did: int) -> tuple[RemoteSession | None, bool]:
    """(sessionen, om nogen seere sidder på en anden instans)."""
    s = await db.get(RemoteSession, sid)
    if not s or s.device_id != did:
        return None, False
    vs = await R.viewers(db, sid)
    if s.status != "closed" and not vs and s.created_at < R.now() - R.IDLE_CLOSE:
        await _close(db, s, "Ingen kiggede med")
    s.device_seen_at = R.now()
    await db.commit()
    return s, any(v.instance != R.INSTANCE for v in vs)


@router.websocket("/remote/device")
async def ws_device(ws: WebSocket, session: int):
    try:
        d = await _device(ws.headers.get("x-device-token"))
        async with user_session(SessionLocal, d.user_id) as db:
            s, remote = await _device_tick(db, session, d.id)
    except HTTPException:
        s = None
    if s is None:
        return await ws.close(4401)
    await ws.accept()
    hub, stop, shared = R.hub, asyncio.Event(), {"remote": remote, "stored": 0.0, "pending": None}
    conn = object()
    hub.device[session] = conn
    hub.again.add(session)

    async def store():
        """Seere på andre instanser får billedet gennem databasen – højst 3 gange i sekundet, altid det nyeste."""
        while not stop.is_set():
            await asyncio.sleep(0.33)
            f = shared["pending"]
            if f and shared["remote"]:
                shared["pending"] = None
                async with user_session(SessionLocal, d.user_id) as db:
                    await R.store_frame(db, session, *f)

    async def reader():
        try:
            while True:
                m = await ws.receive()
                if m.get("type") == "websocket.disconnect":
                    return
                b = m.get("bytes")
                if not b:
                    continue
                try:
                    meta, jpg = R.unpack(b)
                except ValueError:
                    continue
                if jpg:
                    n = time.time_ns() // 1_000_000            # stiger altid, også efter en ny forbindelse
                    hub.put_frame(session, n, b)
                    shared["pending"] = (n, b)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            stop.set()
            hub.event("input", session).set()
    tasks = [asyncio.create_task(reader()), asyncio.create_task(store())]
    last = None
    try:
        while not stop.is_set():
            out: dict = {}
            async with user_session(SessionLocal, d.user_id) as db:
                s, shared["remote"] = await _device_tick(db, session, d.id)
                ev = await R.pop_inputs(db, session) if shared["remote"] else []
            st = {"state": s.status if s else "closed", "q": (s.quality if s else None) or {}, "why": s.reason if s else ""}
            if st != last:
                last = st
                out.update(st)
            ev += hub.take_input(session)
            if ev and st["state"] == "open":
                out["in"] = ev
            if session in hub.again:
                hub.again.discard(session)
                out["again"] = True
            if out:
                await ws.send_text(json.dumps(out))
            if last and last["state"] == "closed":
                return await ws.close(1000)
            t_end = time.monotonic() + (0.2 if shared["remote"] else 1.0)
            while time.monotonic() < t_end and not stop.is_set():
                if await hub.wait("input", session, max(0.01, t_end - time.monotonic())):
                    mine = hub.take_input(session)
                    if not mine:
                        break
                    if last and last["state"] == "open":
                        await ws.send_text(json.dumps({"in": mine}))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        stop.set()
        for t in tasks:
            t.cancel()
        hub.drop(session, conn)


@router.post("/remote/device/{sid}")
async def http_device(sid: int, request: Request, x_device_token: str | None = Header(default=None)):
    """Reservevej for computeren: send et billede (eller et tomt), få mus/tastatur og tilstand tilbage. Venter højst 1 sek., når skærmen er uændret."""
    d = await _device(x_device_token)
    body = await request.body()
    try:
        meta, jpg = R.unpack(body)
    except ValueError:
        raise HTTPException(400, "Ugyldigt billede") from None
    end = time.monotonic() + (0 if jpg else 1.0)
    while True:
        async with user_session(SessionLocal, d.user_id) as db:
            s, _ = await _device_tick(db, sid, d.id)
            if s is None:
                raise HTTPException(404, "Sessionen findes ikke")
            if meta.get("err"):
                s.reason = str(meta["err"])[:200]
                await db.commit()
            if jpg:
                await R.store_frame(db, sid, time.time_ns() // 1_000_000, body)
                jpg = b""
            ev = await R.pop_inputs(db, sid)
            again = await db.scalar(select(RemoteFrame.session_id).where(RemoteFrame.session_id == sid)) is None
        if ev or again or s.status != "open" or time.monotonic() >= end:
            return {"state": s.status, "why": s.reason, "q": s.quality or {}, "in": ev if s.status == "open" else [], "again": again}
        await asyncio.sleep(0.15)

