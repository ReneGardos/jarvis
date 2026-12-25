"""Telefon: stemmer til opkald (klon din egen), dit eget nummer, og opkald med dit ja. Se app/services/phone.py."""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from app.api.deps import current_user
from app.db.models import User
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session
from app.services import phone as P
from app.services.audit import audit

router = APIRouter(prefix="/api/phone", tags=["phone"], dependencies=[Depends(current_user)])
public_router = APIRouter(prefix="/api/phone", tags=["phone"])      # kun Blands besked om, at en samtale er slut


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
            "max_per_day": P.MAX_PER_DAY, "error": err, "twilio": bool(s.get("twilio_key")), "answer": s.get("answer") or {}}


class SettingsIn(BaseModel):
    from_number: str | None = Field(None, max_length=30)
    call_voice: str | None = Field(None, max_length=80)
    call_voice_name: str | None = Field(None, max_length=80)
    twilio_key: str | None = Field(None, max_length=400)        # Blands "encrypted_key" til dit eget Twilio-nummer; sendes aldrig retur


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
    return {"from_number": s.get("from_number", ""), "call_voice": s.get("call_voice", ""), "call_voice_name": s.get("call_voice_name", ""),
            "twilio": bool(s.get("twilio_key"))}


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
    purpose: str = Field("", max_length=20)               # "salg" kræver samtykke
    consent: str = Field("", max_length=300)              # hvornår og hvordan modtageren sagde ja
    confirmed: bool = False


@router.post("/call")
async def call(body: CallIn, user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        s = await P.settings(db, user.id)
        owner = (body.owner or user.display_name or (user.email or "").split("@")[0]).strip()
        try:
            P.check_purpose(body.task, body.purpose, body.consent)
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
            r = await P.bland(t, "POST", "/v1/calls", s.get("twilio_key", "") if req.get("from") else "", json=req)
        except RuntimeError as e:
            raise HTTPException(502, str(e)) from None
        now = time.time()
        await P.save_settings(db, user.id, {"calls": [x for x in (s.get("calls") or []) if now - float(x) < 86400] + [now]})
        await audit(db, "user", "phone.call", req["phone_number"] + (f" · salg, samtykke: {body.consent}" if body.purpose == "salg" else ""), user_id=user.id)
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


@router.get("/calls")
async def list_calls(user: User = Depends(current_user)):
    """De seneste opkald begge veje – hentet hos Bland, så de også er der, hvis appen blev lukket under opkaldet."""
    async with system_session(SessionLocal) as db:
        t = await _token(db, user)
    try:
        ud = P.call_rows(await P.bland(t, "GET", "/v1/calls", params={"limit": 25, "inbound": "false"}), False)
        ind = P.call_rows(await P.bland(t, "GET", "/v1/calls", params={"limit": 25, "inbound": "true"}), True)
    except RuntimeError as e:
        raise HTTPException(502, str(e)) from None
    return {"ud": ud, "ind": ind}


@router.get("/numbers")
async def numbers(user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        t = await _token(db, user)
    try:
        return {"numbers": P.number_list(await P.bland(t, "GET", "/v1/inbound"))}
    except RuntimeError as e:
        raise HTTPException(502, str(e)) from None


class AnswerIn(BaseModel):
    number: str = Field(..., max_length=30)
    about: str = Field("", max_length=1200)
    owner: str | None = Field(None, max_length=60)


@router.put("/answer")
async def answer(body: AnswerIn, request: Request, user: User = Depends(current_user)):
    """Sæt et nummer op, så Jarvis tager telefonen og tager imod besked."""
    from app.api.routes.connect import _redirect
    owner = (body.owner or user.display_name or (user.email or "").split("@")[0]).strip()
    async with system_session(SessionLocal) as db:
        t = await _token(db, user)
        s = await P.settings(db, user.id)
        try:
            number = P.e164(body.number)
            known = P.number_list(await P.bland(t, "GET", "/v1/inbound"))
            if P.digits(number) not in {P.digits(n) for n in known}:
                raise HTTPException(400, "Nummeret findes ikke på din Bland-konto. Køb eller importér det hos Bland først")
            hook = _redirect(request).replace("/api/connect/callback", f"/api/phone/hook/{await P.hook_secret(db, user.id)}")
            req = P.build_inbound(owner, about=body.about, voice=s.get("call_voice", ""), webhook=hook)
            await P.bland(t, "POST", P.number_path(number), s.get("twilio_key", ""), json=req)
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        except RuntimeError as e:
            raise HTTPException(502, str(e)) from None
        ans = {"number": number, "about": body.about.strip(), "first_sentence": req["first_sentence"]}
        await P.save_settings(db, user.id, {"answer": ans})
        await audit(db, "user", "phone.answer", number, user_id=user.id)
    return ans


@public_router.post("/hook/{secret}")
async def hook(secret: str, request: Request):
    """Bland siger, at en samtale er slut. Kun opkaldets id læses; resten hentes hos Bland med brugerens egen nøgle."""
    from app.core.ratelimit import DEFAULT_WINDOW
    from app.services.notify import notify
    ip = request.client.host if request.client else "?"
    if DEFAULT_WINDOW.hit(f"phonehook:{ip}", ((60, 60.0),)) > 0:
        raise HTTPException(429, "For mange kald – vent lidt")
    async with system_session(SessionLocal) as db:
        uid = await P.hook_user(db, secret) if len(secret) <= 100 else None
        if not uid:
            raise HTTPException(404, "Findes ikke")
        try:
            data = await request.json()
        except ValueError:
            data = {}
        cid = str((data if isinstance(data, dict) else {}).get("call_id") or "")
        s = await P.settings(db, uid)
        if not cid or len(cid) > 80 or not cid.replace("-", "").isalnum() or cid in (s.get("seen") or []):
            return {"ok": True}
        t = await P.bland_token(db, uid)
        try:
            v = P.call_view(await P.bland(t, "GET", f"/v1/calls/{cid}"))
        except RuntimeError as e:
            raise HTTPException(502, str(e)) from None
        if not v["inbound"] or P.digits(v["to"]) != P.digits((s.get("answer") or {}).get("number")):
            return {"ok": True}
        await P.save_settings(db, uid, {"seen": [*(s.get("seen") or []), cid][-60:]})
    async with user_session(SessionLocal, uid) as db:
        await notify(db, f"Jarvis tog telefonen: {v['from'] or 'skjult nummer'}", (v["summary"] or "Der blev ikke lagt en besked.")[:600], link="/#telefon")
    return {"ok": True}
