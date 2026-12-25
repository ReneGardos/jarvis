"""Fjernsessioner: levende skærm og styring af brugerens egne computere fra telefon, tablet eller computer.

Vejen:  computer ──ud──▶ serveren ◀── app.  Ingen åbner porte. Begge bruger WebSocket, og begge kan falde tilbage på HTTPS.
To forbindelser kan havne på hver sin server-instans (Vercel). Derfor to veje mellem dem:
  · samme instans → direkte i hukommelsen (Hub)
  · forskellige   → databasen (remote_frames = kun seneste billede, remote_inputs = kø). UNLOGGED i Postgres: aldrig i backup eller historik.
Sikkerhed: sessionen tilhører én bruger (Owned), computeren skal være hans egen, kun ÉN enhed styrer ad gangen, rettigheder pr. computer
og nødstoppet gælder altid, og en session uden seere lukkes efter 45 sekunder.
"""
from __future__ import annotations

import asyncio
import json
import secrets
import struct
from datetime import datetime, timedelta, timezone

INSTANCE = secrets.token_hex(6)
VIEWER_TTL = timedelta(seconds=20)
IDLE_CLOSE = timedelta(seconds=45)
MAX_SESSION = timedelta(hours=8)
MAX_FRAME = 3_000_000
KINDS = {"move", "down", "up", "click", "wheel", "key", "text"}
# Rettigheder pr. computer (Device.settings["perm"]). Mangler de, er alt tilladt – som før.
PERMS = {"see": "Se skærmen", "control": "Styre mus og tastatur", "tasks": "Udføre hele opgaver selv", "files": "Filer", "terminal": "Terminal"}
ACTION_PERM = {"look": "see", "remote_start": "see", "click": "control", "scroll": "control", "type_text": "control", "hotkey": "control", "clipboard_read": "control",
               "clipboard_write": "control", "computer_task": "tasks", "browser_task": "tasks", "eboks_fetch": "tasks", "run_shortcut": "tasks", "list_dir": "files",
               "read_file": "files", "file_get": "files", "file_put": "files", "file_op": "files", "shell": "terminal"}


def now() -> datetime:
    return datetime.now(timezone.utc)


def perms(settings: dict | None) -> dict[str, bool]:
    p = (settings or {}).get("perm") or {}
    return {k: bool(p.get(k, True)) for k in PERMS}


def allowed(settings: dict | None, action: str) -> bool:
    k = ACTION_PERM.get(action)
    return k is None or perms(settings)[k]


def pack(meta: dict, jpeg: bytes = b"") -> bytes:
    h = json.dumps(meta, separators=(",", ":")).encode()
    return struct.pack(">I", len(h)) + h + jpeg


def unpack(b: bytes) -> tuple[dict, bytes]:
    """Kaster ValueError ved alt, der ikke er en gyldig ramme."""
    if len(b) < 6 or len(b) > MAX_FRAME:
        raise ValueError("ugyldig ramme")
    n = struct.unpack(">I", b[:4])[0]
    if n > 2000 or 4 + n > len(b):
        raise ValueError("ugyldig ramme")
    meta = json.loads(b[4:4 + n])
    jpg = b[4 + n:]
    if not isinstance(meta, dict) or (jpg and jpg[:3] != b"\xff\xd8\xff"):
        raise ValueError("ugyldig ramme")
    return meta, jpg


def clean_events(raw) -> list[dict]:
    """Kun kendte hændelser med tal i 0–1 og korte tekster. Ren funktion."""
    out = []
    for e in (raw if isinstance(raw, list) else [])[:200]:
        if not isinstance(e, dict) or e.get("k") not in KINDS:
            continue
        o: dict = {"k": e["k"]}
        try:
            if "x" in e and "y" in e:
                o["x"], o["y"] = (round(min(1.0, max(0.0, float(e[c]))), 5) for c in ("x", "y"))
            elif e["k"] in ("move", "down", "click"):
                continue
            if e.get("b") in ("left", "right", "middle"):
                o["b"] = e["b"]
            if e.get("d"):
                o["d"] = True
            for c in ("dx", "dy"):
                if e.get(c):
                    o[c] = max(-50, min(50, int(e[c])))
        except (TypeError, ValueError, OverflowError):
            continue
        if e["k"] in ("key", "text"):
            o["v"] = str(e.get("v") or "")[:40 if e["k"] == "key" else 4000]
            if not o["v"]:
                continue
        out.append(o)
    return out


class Hub:
    """Det, der sker på denne instans: seneste billede pr. session, og hvem der venter på hvad."""

    def __init__(self):
        self.frames: dict[int, tuple[int, bytes]] = {}
        self.inputs: dict[int, list[dict]] = {}
        self.device: dict[int, object] = {}                 # sessioner, hvis computer hænger på denne instans
        self.wake: dict[tuple[str, int], asyncio.Event] = {}
        self.again: set[int] = set()

    def event(self, kind: str, sid: int) -> asyncio.Event:
        return self.wake.setdefault((kind, sid), asyncio.Event())

    def put_frame(self, sid: int, n: int, data: bytes) -> None:
        self.frames[sid] = (n, data)
        self.event("frame", sid).set()

    def put_input(self, sid: int, events: list[dict]) -> None:
        q = self.inputs.setdefault(sid, [])
        q.extend(events)
        del q[:-400]
        self.event("input", sid).set()

    def take_input(self, sid: int) -> list[dict]:
        return self.inputs.pop(sid, [])

    async def wait(self, kind: str, sid: int, seconds: float) -> bool:
        ev = self.event(kind, sid)
        try:
            await asyncio.wait_for(ev.wait(), seconds)
        except (asyncio.TimeoutError, TimeoutError):
            return False
        ev.clear()
        return True

    def drop(self, sid: int, conn: object = None) -> None:
        if conn is not None and self.device.get(sid) is not conn:
            return                                          # computeren har allerede forbundet igen
        for d in (self.frames, self.inputs):
            d.pop(sid, None)
        self.device.pop(sid, None)
        self.again.discard(sid)
        for k in [k for k in self.wake if k[1] == sid]:
            self.wake.pop(k).set()


hub = Hub()


# ------------------------------------------------------------------ nødstop
STOP_KEY = "control:stop:{}"


async def stopped(db, user_id: int) -> str:
    """Tidspunktet for nødstoppet, eller "" når alt er som normalt."""
    from app.db.models import Setting
    s = await db.get(Setting, STOP_KEY.format(user_id))
    return str((s.value or {}).get("at") or "") if s else ""


async def set_stopped(db, user_id: int, on: bool) -> str:
    from app.db.models import Setting
    key, at = STOP_KEY.format(user_id), now().isoformat() if on else ""
    s = await db.get(Setting, key)
    if s:
        s.value = {"at": at}
    else:
        db.add(Setting(key=key, value={"at": at}))
    return at


async def emergency_stop(db, user_id: int) -> dict:
    """Stop ALT: opgaver på computere, fjernsessioner, agent-opgaver og skycomputeren. Computerne tager imod intet, før du ophæver det."""
    from sqlalchemy import select, update

    from app.db.models import DeviceAction, Job, RemoteSession
    from app.orchestration import states as S
    t = now()
    await set_stopped(db, user_id, True)
    running = (await db.scalars(select(DeviceAction).where(DeviceAction.status == "running"))).all()
    for a in running:                                      # hjælperen får besked ved næste skridt (409) og stopper
        a.status, a.control, a.error, a.finished_at = "cancelled", "stop", "Nødstop", t
    waiting = await db.execute(update(DeviceAction).where(DeviceAction.status.in_(("queued", "awaiting")))
                               .values(status="cancelled", error="Nødstop", finished_at=t))
    ses = (await db.scalars(select(RemoteSession).where(RemoteSession.status != "closed"))).all()
    for s in ses:
        s.status, s.ended_at, s.reason = "closed", t, "Nødstop"
        hub.event("input", s.id).set()
        hub.event("frame", s.id).set()
    jobs = (await db.scalars(select(Job).where(Job.status.notin_(tuple(S.TERMINAL))))).all()
    for j in jobs:
        j.cancel_requested = True
    await db.commit()
    n_jobs = 0
    from app.orchestration import service
    for j in jobs:                                         # det, ingen arbejder på lige nu, afsluttes med det samme
        try:
            if j.agent != "plan" and j.status in (S.QUEUED, S.WAITING_APPROVAL, S.PAUSED):
                rec = service.to_record(j)
                rec.log.append({"from": rec.status, "to": S.CANCELLED, "note": "nødstop"})
                rec.status, rec.finished_at = S.CANCELLED, t
                service.apply(rec, j)
            elif j.agent == "plan":
                from app.orchestration import plans
                await plans.advance(user_id, j.id)
        except Exception:  # noqa: BLE001 – ét job må aldrig forhindre resten i at stoppe
            pass
        n_jobs += 1
    await db.commit()
    sky = False
    try:
        from app.services import cloudpc
        if (await cloudpc.status(db, user_id)).get("koerer"):
            await cloudpc.stop(db, user_id)
            sky = True
    except Exception:  # noqa: BLE001
        pass
    return {"stopped": True, "actions": len(running) + (waiting.rowcount or 0), "sessions": len(ses), "jobs": n_jobs, "cloud": sky}


# ------------------------------------------------------------------ sessioner
def session_dict(s, device_name: str = "", viewers: list | None = None) -> dict:
    return {"id": s.id, "device_id": s.device_id, "device": device_name, "status": s.status, "controller": s.controller, "controller_name": s.controller_name,
            "created_at": s.created_at, "ended_at": s.ended_at, "reason": s.reason, "live": bool(s.device_seen_at and now() - s.device_seen_at < timedelta(seconds=15)),
            "viewers": viewers or []}


async def viewers(db, sid: int) -> list:
    from sqlalchemy import select

    from app.db.models import RemoteViewer
    return list((await db.scalars(select(RemoteViewer).where(RemoteViewer.session_id == sid, RemoteViewer.seen_at > now() - VIEWER_TTL))).all())


async def see(db, s, client: str, name: str, instance: str = INSTANCE) -> bool:
    """Meld en seer. True = ny (mangler et billede). Den første, der åbner en session, får styringen."""
    from sqlalchemy import select

    from app.db.models import RemoteViewer
    v = await db.scalar(select(RemoteViewer).where(RemoteViewer.session_id == s.id, RemoteViewer.client == client))
    fresh = v is None or v.seen_at < now() - VIEWER_TTL
    if v is None:
        v = RemoteViewer(session_id=s.id, client=client, name=name, instance=instance, seen_at=now())
        db.add(v)
    v.name, v.instance, v.seen_at = name or v.name, instance, now()
    if not s.controller:
        s.controller, s.controller_name = client, name
    await db.commit()
    return fresh


async def open_session(db, device, client: str, name: str):
    """Åbn (eller gå med i) sessionen til en computer. Kaster ValueError med dansk forklaring."""
    from sqlalchemy import select

    from app.db.models import RemoteSession
    from app.services import devices as dv
    if "remote_start" not in (device.capabilities or []):
        raise ValueError(f"{device.name} skal opdateres (eller mangler en skærm), før den kan vises live. Se vejledningen under Enheder.")
    s = await db.scalar(select(RemoteSession).where(RemoteSession.device_id == device.id, RemoteSession.status != "closed").order_by(RemoteSession.id.desc()).limit(1))
    if s and s.created_at < now() - MAX_SESSION:
        s.status, s.ended_at, s.reason = "closed", now(), "Udløbet"
        s = None
    new = s is None
    if new:
        s = RemoteSession(device_id=device.id, status="open", controller=client, controller_name=name, reason="", quality={}, created_at=now())
        db.add(s)
        await db.flush()
    alive = s.device_seen_at and now() - s.device_seen_at < timedelta(seconds=15)
    if new or not alive:
        await dv.enqueue(db, device, "remote_start", {"session": s.id, "control": perms(device.settings)["control"], "who": name}, requested_by="user")
    await see(db, s, client, name, "http")                  # rigtig instans sættes, når skærmen forbinder
    return s


async def tidy(db) -> None:
    """Luk sessioner, ingen kigger på, og ryd gamle billeder og hændelser."""
    from sqlalchemy import delete, select

    from app.db.models import RemoteFrame, RemoteInput, RemoteSession, RemoteViewer
    for s in (await db.scalars(select(RemoteSession).where(RemoteSession.status != "closed", RemoteSession.created_at < now() - IDLE_CLOSE))).all():
        last = await db.scalar(select(RemoteViewer.seen_at).where(RemoteViewer.session_id == s.id).order_by(RemoteViewer.seen_at.desc()).limit(1))
        if not last or last < now() - IDLE_CLOSE:
            s.status, s.ended_at, s.reason = "closed", now(), "Ingen kiggede med"
    await db.execute(delete(RemoteInput).where(RemoteInput.at < now() - timedelta(minutes=2)))
    await db.execute(delete(RemoteFrame).where(RemoteFrame.at < now() - timedelta(minutes=10)))
    await db.execute(delete(RemoteSession).where(RemoteSession.status == "closed", RemoteSession.created_at < now() - timedelta(days=30)))
    await db.commit()


async def store_frame(db, sid: int, n: int, data: bytes) -> None:
    from app.db.models import RemoteFrame
    f = await db.get(RemoteFrame, sid)
    if f:
        f.n, f.data, f.at = n, data, now()
    else:
        db.add(RemoteFrame(session_id=sid, n=n, data=data, at=now()))
    await db.commit()


async def pop_inputs(db, sid: int) -> list[dict]:
    from sqlalchemy import delete, select

    from app.db.models import RemoteInput
    rows = (await db.scalars(select(RemoteInput).where(RemoteInput.session_id == sid).order_by(RemoteInput.id))).all()
    if not rows:
        return []
    await db.execute(delete(RemoteInput).where(RemoteInput.id.in_([r.id for r in rows])))
    await db.commit()
    return [e for r in rows for e in (r.events or [])]
