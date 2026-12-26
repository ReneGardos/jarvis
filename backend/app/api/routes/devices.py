"""Computerstyring over HTTP.

Bruger (app):   parring, liste, handlinger, log.
Computer (hjælperen på Mac'en): indløs parringskode, hent næste handling (long-poll), meld resultat.
Computeren logger ind med sin egen nøgle (X-Device-Token) – aldrig med brugerens adgangskode."""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.db.models import Device, DeviceAction, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import system_session, user_session
from app.services import devices as dv

router = APIRouter(prefix="/api", tags=["devices"])
USER = [Depends(require_feature("computer"))]


def _dev(d: Device) -> dict:
    return {"id": d.id, "name": d.name, "platform": d.platform, "status": d.status, "online": dv.is_online(d.last_seen_at),
            "last_seen_at": d.last_seen_at, "capabilities": d.capabilities or [], "version": d.version,
            "created_at": d.created_at}


# ------------------------------------------------------------------ bruger
@router.get("/device-actions/catalog", dependencies=USER)
async def catalog():
    return {k: {"risk": s.risk, "label": s.label, "args": list(s.args), "required": list(s.required)}
            for k, s in dv.ACTIONS.items()}


@router.get("/devices", dependencies=USER)
async def list_devices(db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Device).where(Device.status != "revoked", Device.platform.notin_((*dv.PHONE_PLATFORMS, "cloud")))
                             .order_by(Device.id))).all()
    now = datetime.now(timezone.utc)
    return [_dev(d) for d in rows if d.status == "active" or (d.pair_expires_at and d.pair_expires_at > now)]


@router.post("/devices/pair", dependencies=USER)
async def start_pairing(db: AsyncSession = Depends(get_db)):
    """Laver en engangskode (10 min). Koden vises kun her; serveren gemmer den hashet."""
    now = datetime.now(timezone.utc)
    await db.execute(delete(Device).where(Device.status == "pairing", Device.pair_expires_at < now))
    if len((await db.scalars(select(Device.id).where(Device.status == "active", Device.platform.notin_(dv.PHONE_PLATFORMS)))).all()) >= 10:
        raise HTTPException(429, "Højst 10 computere")
    code = dv.new_pair_code()
    d = Device(status="pairing", pair_code_hash=dv.sha(code), pair_expires_at=now + dv.PAIR_TTL, capabilities=[])
    db.add(d)
    await db.commit()
    return {"code": code, "expires_at": d.pair_expires_at, "device_id": d.id}


@router.delete("/devices/{did}", dependencies=USER)
async def revoke(did: int, db: AsyncSession = Depends(get_db)):
    d = await db.get(Device, did)
    if not d:
        raise HTTPException(404, "Computeren findes ikke")
    d.status, d.token_hash = "revoked", ""
    if d.platform == "cloud":                    # en skyforbindelse: slet også nøglen til producentens sky
        from app.services import device_cloud as DC
        await DC.save_cred(db, d.user_id, str((d.settings or {}).get("cloud", "")), None)
    await db.execute(update(DeviceAction).where(DeviceAction.device_id == did, DeviceAction.status.in_(("queued", "awaiting")))
                     .values(status="cancelled", error="Computeren blev fjernet"))
    await db.commit()
    return {"ok": True}


class ActionIn(BaseModel):
    action: str
    args: dict = {}
    wait: bool = True


@router.post("/devices/{did}/actions", dependencies=USER)
async def run_action(did: int, body: ActionIn, user: User = Depends(require_feature("computer")), db: AsyncSession = Depends(get_db)):
    """Du trykker selv på knappen i appen = du har godkendt. Shell bekræftes stadig på computeren."""
    d = await db.get(Device, did)
    if not d or d.status != "active":
        raise HTTPException(404, "Computeren findes ikke eller er ikke parret")
    try:
        a = await dv.enqueue(db, d, body.action, body.args, requested_by="user")
    except dv.Blocked:
        raise                                    # nødstop/rettigheder → 409 (app/main.py)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    if not body.wait:
        return dv.action_dict(a)
    done = await dv.wait_for(user.id, a.id, 25)
    out = dv.action_dict(done or a)
    if done is not None and done.action == "speak_audio" and (done.result or {}).get("audio"):
        await forget_audio(user.id, done.id)     # lyden er afleveret – den skal ikke ligge i databasen
    return out


async def forget_audio(user_id: int, aid: int) -> None:
    async with user_session(SessionLocal, user_id) as s:
        x = await s.get(DeviceAction, aid)
        if x is not None and (x.result or {}).get("audio"):
            x.result = {k: v for k, v in x.result.items() if k != "audio"} | {"audio_sent": True}
            await s.commit()


@router.get("/devices/{did}/actions", dependencies=USER)
async def action_log(did: int, db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(DeviceAction).where(DeviceAction.device_id == did)
                             .order_by(DeviceAction.id.desc()).limit(50))).all()
    return [dv.action_dict(a, with_image=False) for a in rows]


@router.get("/device-actions/{aid}", dependencies=USER)
async def get_action(aid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    a = await db.get(DeviceAction, aid)
    if not a:
        raise HTTPException(404, "Handlingen findes ikke")
    out = dv.action_dict(a)
    if a.action == "speak_audio" and (a.result or {}).get("audio"):
        await forget_audio(user.id, a.id)
    return out


# ------------------------------------------------------------------ computeren
class ClaimIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)
    name: str = Field(default="Min Mac", max_length=80)
    platform: str = Field(default="mac", max_length=20)
    capabilities: list[str] = []
    version: str = Field(default="", max_length=20)


@router.post("/device/claim")
async def claim(body: ClaimIn, request: Request):
    """Computeren indløser parringskoden og får sin egen nøgle (vises kun denne ene gang)."""
    from app.core.ratelimit import DEFAULT_WINDOW
    ip = request.client.host if request.client else "?"
    if DEFAULT_WINDOW.hit(f"claim:{ip}", ((10, 600.0),)) > 0:
        raise HTTPException(429, "For mange forsøg – vent 10 minutter")
    h = dv.sha(dv.normalize_code(body.code))
    now = datetime.now(timezone.utc)
    async with system_session(SessionLocal) as s:
        d = await s.scalar(select(Device).where(Device.pair_code_hash == h, Device.status == "pairing"))
        if not d or not d.pair_expires_at or d.pair_expires_at < now:
            raise HTTPException(400, "Koden er forkert eller udløbet – lav en ny i appen")
        token = dv.new_token()
        d.status, d.token_hash, d.pair_code_hash = "active", dv.sha(token), ""
        d.name, d.platform, d.version = body.name.strip() or "Min Mac", body.platform, body.version
        d.capabilities = [c for c in body.capabilities if c in dv.ACTIONS][:80]
        d.last_seen_at = now
        await s.commit()
        return {"token": token, "device_id": d.id, "name": d.name}


class _Dev:
    def __init__(self, id: int, user_id: int, name: str, platform: str = "mac"):
        self.id, self.user_id, self.name, self.platform = id, user_id, name, platform


async def _device(token: str | None) -> _Dev:
    if not token or not token.startswith("jdv_"):
        raise HTTPException(401, "Mangler computer-nøgle")
    async with system_session(SessionLocal) as s:
        d = await s.scalar(select(Device).where(Device.token_hash == dv.sha(token), Device.status == "active"))
        if not d:
            raise HTTPException(401, "Nøglen er ugyldig eller computeren er fjernet – par igen")
        out = _Dev(d.id, d.user_id, d.name, d.platform)
        d.last_seen_at = datetime.now(timezone.utc)
        await s.commit()
        return out


@router.get("/device/next")
async def next_actions(wait: int = 20, x_device_token: str | None = Header(default=None)):
    """Long-poll: returnerer ventende handlinger, eller [] efter `wait` sekunder. Udløber gamle handlinger."""
    d = await _device(x_device_token)
    end = time.monotonic() + max(0, min(wait, 25))
    while True:
        async with user_session(SessionLocal, d.user_id) as s:
            now = datetime.now(timezone.utc)
            await s.execute(update(DeviceAction).where(DeviceAction.device_id == d.id, DeviceAction.status == "queued",
                                                       DeviceAction.created_at < now - dv.EXPIRE_AFTER)
                            .values(status="expired", error="Computeren hentede ikke handlingen i tide", finished_at=now))
            rows = (await s.scalars(select(DeviceAction).where(DeviceAction.device_id == d.id,
                                                               DeviceAction.status == "queued")
                                    .order_by(DeviceAction.id).limit(5))).all()
            for a in rows:
                a.status, a.started_at = "running", now
            await s.commit()
            if rows:
                return [{"id": a.id, "action": a.action, "args": a.args, "risk": a.risk} for a in rows]
        if time.monotonic() >= end:
            return []
        await asyncio.sleep(1.0)


class ResultIn(BaseModel):
    ok: bool
    result: dict = {}
    error: str = Field(default="", max_length=4000)


@router.post("/device/actions/{aid}/result")
async def report(aid: int, body: ResultIn, x_device_token: str | None = Header(default=None)):
    d = await _device(x_device_token)
    async with user_session(SessionLocal, d.user_id) as s:
        a = await s.get(DeviceAction, aid)
        if not a or a.device_id != d.id:
            raise HTTPException(404, "Handlingen findes ikke")
        if a.status not in ("running", "queued"):
            raise HTTPException(409, f"Handlingen er allerede {a.status}")
        a.status = "done" if body.ok else "failed"
        a.result, a.error = dv.trim_result(body.result), body.error
        a.finished_at = datetime.now(timezone.utc)
        if (a.requested_by or "").startswith("cloudsetup:"):
            from app.services import cloud_setup as CS     # Jarvis satte en producent-sky op: forbind og fjern nøglen fra loggen
            try:
                await CS.finish(s, a)
            except Exception as e:  # noqa: BLE001
                a.result = {"setup": {"ok": False, "message": f"{type(e).__name__}: {e}"[:300]}}
        if a.action == "net_scan" and body.ok and isinstance(body.result.get("devices"), list):
            from app.services import network as nw          # en søgning fra appen opdaterer også enhedsregistret
            b = await s.get(Device, d.id)
            await nw.sync_registry(s, b, body.result["devices"], full=True, network=body.result.get("network"))
        if a.action == "remote_start":                       # kunne skærmen ikke vises, skal appen sige hvorfor – ikke vente for evigt
            from app.api.routes.remote import started
            await started(s, d.id, a, body.ok, body.error)
        if a.action == "file_put":                           # filen er lagt – indholdet skal ikke ligge i databasen
            a.args = {k: v for k, v in (a.args or {}).items() if k != "data"}
        old = datetime.now(timezone.utc) - timedelta(days=dv.KEEP_DAYS)
        await s.execute(delete(DeviceAction).where(DeviceAction.device_id == d.id, DeviceAction.created_at < old))
        await s.commit()
        return {"ok": True}


class HeartbeatIn(BaseModel):
    capabilities: list[str] | None = None
    version: str = Field(default="", max_length=20)


@router.post("/device/heartbeat")
async def heartbeat(body: HeartbeatIn | None = None, x_device_token: str | None = Header(default=None)):
    d = await _device(x_device_token)
    if body and body.capabilities is not None:     # hjælperen melder sine evner ved start (ny version = nye handlinger)
        async with system_session(SessionLocal) as s:
            row = await s.get(Device, d.id)
            row.capabilities = [c for c in body.capabilities if c in dv.ACTIONS][:80]
            if body.version:
                row.version = body.version
            await s.commit()
    return {"ok": True, "device_id": d.id, "name": d.name, "latest": dv.MAC_LATEST}


class AskIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    history: list[dict] = []


@router.post("/device/ask")
async def device_ask(body: AskIn, x_device_token: str | None = Header(default=None)):
    """Stemmespørgsmål fra Mac'en, besvaret af serverens AI som den bruger der ejer Mac'en (kræver en AI-nøgle)."""
    d = await _device(x_device_token)
    from app.services.assistant import make_llm
    hist = [{"role": m.get("role"), "content": str(m.get("content", ""))[:2000]} for m in body.history[-8:]
            if m.get("role") in ("user", "assistant")]
    msgs = [{"role": "system", "content": "Du er Jarvis, en dansk stemmeassistent på brugerens Mac. Svar kort og "
                                          "naturligt på dansk – højst tre sætninger, ingen markdown."},
            *hist, {"role": "user", "content": body.text}]
    async with user_session(SessionLocal, d.user_id) as s:
        llm = make_llm(s, None, "personal")[0]
        try:
            text = await llm(msgs, None, False)
        except Exception as e:  # noqa: BLE001 – fx ingen AI-nøgle sat
            raise HTTPException(503, f"AI'en er ikke klar: {str(e)[:200]}") from None
    return {"text": text}


class StepIn(BaseModel):
    goal: str = Field(min_length=3, max_length=2000)
    app: str = Field(default="", max_length=200)
    elements: list[dict] = []
    history: list[str] = []
    step: int = 1
    max_steps: int = 30


@router.post("/device/step")
async def device_step(body: StepIn, x_device_token: str | None = Header(default=None)):
    """Autopiloten på Mac'en spørger: hvad er næste skridt? Svarer med AI'ens rå JSON-linje (Mac'en tjekker den selv)."""
    d = await _device(x_device_token)
    from app.services.assistant import make_llm
    msgs = dv.step_messages(body.goal, body.app, body.elements, body.history, body.step, body.max_steps, d.platform)
    async with user_session(SessionLocal, d.user_id) as s:
        llm = make_llm(s, None, "personal")[0]
        try:
            text = await llm(msgs, None, True)
        except Exception as e:  # noqa: BLE001
            raise HTTPException(503, f"AI'en er ikke klar: {str(e)[:200]}") from None
    return {"text": text}


class TellIn(BaseModel):
    title: str = Field(default="Jarvis", max_length=80)
    text: str = Field(min_length=1, max_length=400)


@router.post("/device/tell")
async def device_tell(body: TellIn, x_device_token: str | None = Header(default=None)):
    """Mac'en giver dig besked på telefonen (fx "Godkend i MitID-appen" eller "Opgaven er færdig")."""
    d = await _device(x_device_token)
    from app.services import webpush
    async with user_session(SessionLocal, d.user_id) as s:
        try:
            import re as _re          # nøgler, som autopiloten har læst under en opsætning, sendes aldrig som push
            text = _re.sub(r"(N[ØO]GLE|CLIENT_ID|CLIENT_SECRET)\s*:\s*\S+", r"\1: [skjult]", body.text)
            r = await webpush.send_to_user(s, body.title, text, "/jarvis/#computer", tag="mac")
        except Exception as e:  # noqa: BLE001 – push er en bonus; Mac'en viser også beskeden selv
            return {"ok": False, "error": str(e)[:200]}
    return {"ok": True, **r}
