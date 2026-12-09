"""Telefon: stemmer til opkald (klon din egen), dit eget nummer, og opkald med dit ja. Se app/services/phone.py."""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.api.deps import current_user
from app.db.models import User
from app.db.session import SessionLocal
from app.db.tenant import system_session
from app.services import phone as P
from app.services.audit import audit

router = APIRouter(prefix="/api/phone", tags=["phone"], dependencies=[Depends(current_user)])


async def _token(db, user: User) -> str:
    t = await P.bland_token(db, user.id)
    if not t:
        raise HTTPException(409, "Forbind Bland først (Indstillinger → Forbindelser → Bland)")
    return t


@router.get("/status")
async def status(user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        s = await P.settings(db, user.id)
        t = await P.bland_token(db, user.id)
        voices, err = [], ""
        if t:
            try:
                voices = P.voice_list(await P.bland(t, "GET", "/v1/voices"))
            except Exception as e:  # noqa: BLE001
                err = str(e)[:200]
    return {"bland": bool(t), "from_number": s.get("from_number", ""), "call_voice": s.get("call_voice", ""),
            "call_voice_name": s.get("call_voice_name", ""), "voices": voices, "calls_today": P.count_today(s.get("calls")),
            "max_per_day": P.MAX_PER_DAY, "error": err}


class SettingsIn(BaseModel):
    from_number: str | None = Field(None, max_length=30)
    call_voice: str | None = Field(None, max_length=80)
    call_voice_name: str | None = Field(None, max_length=80)


@router.put("/settings")
async def put_settings(body: SettingsIn, user: User = Depends(current_user)):
    data = {k: v for k, v in body.model_dump().items() if v is not None}
    if data.get("from_number"):
        try:
            data["from_number"] = P.e164(data["from_number"])
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
    async with system_session(SessionLocal) as db:
        s = await P.save_settings(db, user.id, data)
    return {"from_number": s.get("from_number", ""), "call_voice": s.get("call_voice", ""), "call_voice_name": s.get("call_voice_name", "")}


@router.post("/clone")
async def clone(name: str = Form("Min stemme", max_length=60), file: UploadFile = File(...), user: User = Depends(current_user)):
    data = await file.read()
    if len(data) < 20_000:
        raise HTTPException(400, "Optagelsen er for kort – læs hele teksten op")
    if len(data) > 12 * 1024 * 1024:
        raise HTTPException(413, "Optagelsen er for stor (højst 12 MB)")
    async with system_session(SessionLocal) as db:
        t = await _token(db, user)
        try:
            r = await P.bland(t, "POST", "/v1/voices/clone", data={"name": name},
                              files=[("audio_samples", (file.filename or "stemme.wav", data, file.content_type or "audio/wav"))])
        except RuntimeError as e:
            raise HTTPException(502, str(e)) from None
        vid = str(r.get("voice_id") or r.get("id") or "")
        if not vid:
            raise HTTPException(502, "Bland lavede ingen stemme")
        await P.save_settings(db, user.id, {"call_voice": vid, "call_voice_name": name})
        await audit(db, "user", "phone.clone", name, user_id=user.id)
    return {"voice_id": vid, "name": name}


class CallIn(BaseModel):
    to: str = Field(..., max_length=30)
    task: str = Field(..., max_length=2000)
    voice: str | None = Field(None, max_length=80)
    owner: str | None = Field(None, max_length=60)      # navnet assistenten ringer på vegne af (fra appens profil)
    confirmed: bool = False


@router.post("/call")
async def call(body: CallIn, user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        s = await P.settings(db, user.id)
        owner = (body.owner or user.display_name or (user.email or "").split("@")[0]).strip()
        try:
            req = P.build_call(body.to, body.task, owner=owner, voice=body.voice or s.get("call_voice", ""), from_number=s.get("from_number", ""))
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        preview = {"to": req["phone_number"], "first_sentence": req["first_sentence"], "voice": s.get("call_voice_name") or req.get("voice") or "Blands standardstemme",
                   "from": req.get("from") or "Blands nummer", "max_minutes": P.MAX_MINUTES}
        if not body.confirmed:
            return {"needs_confirm": True, "preview": preview}
        if P.count_today(s.get("calls")) >= P.MAX_PER_DAY:
            raise HTTPException(429, f"Højst {P.MAX_PER_DAY} opkald om dagen")
        t = await _token(db, user)
        try:
            r = await P.bland(t, "POST", "/v1/calls", json=req)
        except RuntimeError as e:
            raise HTTPException(502, str(e)) from None
        now = time.time()
        await P.save_settings(db, user.id, {"calls": [x for x in (s.get("calls") or []) if now - float(x) < 86400] + [now]})
        await audit(db, "user", "phone.call", req["phone_number"], user_id=user.id)
    return {"call_id": r.get("call_id", ""), "preview": preview}


@router.get("/calls/{call_id}")
async def get_call(call_id: str, user: User = Depends(current_user)):
    if not call_id.replace("-", "").isalnum() or len(call_id) > 80:
        raise HTTPException(400, "Ugyldigt opkalds-id")
    async with system_session(SessionLocal) as db:
        t = await _token(db, user)
        try:
            return P.call_view(await P.bland(t, "GET", f"/v1/calls/{call_id}"))
        except RuntimeError as e:
            raise HTTPException(502, str(e)) from None
