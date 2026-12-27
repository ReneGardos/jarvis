"""JARVIS 4.0: Stabschefen. Anbefalinger, sammenhænge, økonomi, rapporter, færdigheder og autonomi (app/personal)."""
from __future__ import annotations

import re
from datetime import timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, require_feature
from app.db.models import AssistantSkill, User
from app.db.session import get_db
from app.personal import insights as I
from app.personal import service as P
from app.services.audit import audit

router = APIRouter(prefix="/api/personal", tags=["personal"], dependencies=[Depends(require_feature("agents"))])


async def _safe(coro):
    """Reglernes egne afvisninger bliver til svar, brugeren kan forstå."""
    try:
        return await coro
    except LookupError as e:
        raise HTTPException(404, str(e)) from None
    except P.NotAllowed as e:
        raise HTTPException(409, str(e)) from None
    except ValueError as e:
        raise HTTPException(400, str(e)) from None


@router.get("/overview", summary="Hvad er fundet, hvad arbejder Jarvis på, og hvad er klaret")
async def overview(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.overview(db, user.id)


@router.post("/refresh", summary="Gennemgå mail, kalender og data nu (højst hvert 3. minut)")
async def refresh(force: bool = False, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    at = I.when(P.settings_of(await P.prefs_of(db, user.id))["at"], timezone.utc)
    if not force and at and P._now() - at < P.REFRESH_MIN:
        return {"skipped": True, **await P.overview(db, user.id)}
    res = await P.refresh(db, user.id)
    return {"refreshed": res, **await P.overview(db, user.id)}


@router.get("/recommendations")
async def recommendations(status: Literal["open", "snoozed", "accepted", "rejected", "done", "resolved", "all"] = "open", db: AsyncSession = Depends(get_db)):
    return {"items": await P.listing(db, status)}


class DecideIn(BaseModel):
    what: Literal["accept", "reject", "snooze", "done", "open"]
    days: int = Field(1, ge=1, le=60)
    note: str = Field("", max_length=1000)
    agent: str = Field("", max_length=40)


@router.post("/recommendations/{rid}", summary="Svar på en anbefaling. Kun brugeren kan det, aldrig en agent")
async def decide(rid: int, body: DecideIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _safe(P.decide(db, user.id, rid, body.what, days=body.days, note=body.note, agent=body.agent))


@router.get("/context", summary="Hvad hænger sammen med det her, og hvor ved Jarvis det fra")
async def context(q: str = "", node: str = "", user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not q.strip() and not node:
        raise HTTPException(400, "Skriv et navn eller en ting")
    return await P.context(db, user.id, q[:120], node[:200])


class LinkIn(BaseModel):
    link: str = Field(min_length=3, max_length=400)
    undo: bool = False


@router.post("/context/unlink", summary="De to hører ikke sammen")
async def unlink(body: LinkIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if not re.fullmatch(r"[a-z]+:.+\|[a-z]+:.+", body.link):
        raise HTTPException(400, "Ukendt forbindelse")
    await P.unlink(db, user.id, body.link, body.undo)
    return {"ok": True}


@router.get("/finance")
async def finance(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.finances(db, user.id)


@router.get("/report")
async def report(kind: Literal["dag", "uge", "maaned"] = "dag", user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.report(db, user.id, kind)


class QuietIn(BaseModel):
    on: bool = True
    from_: str = Field("22:00", alias="from", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    to: str = Field("06:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class SettingsIn(BaseModel):
    level: Literal[0, 1, 2] | None = None
    quiet: QuietIn | None = None


@router.put("/settings", summary="Autonomi-niveau og stilletid. Niveau 3 og 4 er faste og kan ikke slås fra")
async def put_settings(body: SettingsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    kv = {}
    if body.level is not None:
        kv["level"] = body.level
    if body.quiet is not None:
        kv["quiet"] = {"on": body.quiet.on, "from": body.quiet.from_, "to": body.quiet.to}
    if not kv:
        raise HTTPException(400, "Intet at gemme")
    st = await P.patch_settings(db, user.id, **kv)
    await audit(db, "user", "personal.settings", details=kv)
    return {"level": st["level"], "quiet": st["quiet"]}


# ---------------- Færdigheder ----------------
class WishIn(BaseModel):
    text: str = Field(min_length=8, max_length=3000)


class SkillIn(BaseModel):
    navn: str = Field(min_length=1, max_length=80)
    beskrivelse: str = Field("", max_length=300)
    definition: dict
    note: str = Field("", max_length=300)


class SkillPatch(BaseModel):
    status: Literal["active", "paused"] | None = None
    auto: bool | None = None
    version: int | None = Field(None, ge=1)


class RunIn(BaseModel):
    test: bool = False
    data: dict | None = None


async def _out(db, user: User, sk: AssistantSkill) -> dict:
    return await P.skill_dict(db, sk, P.settings_of(await P.prefs_of(db, user.id))["level"], full=True)


@router.get("/skills")
async def skills(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    from sqlalchemy import select
    await P.settle_runs(db)
    level = P.settings_of(await P.prefs_of(db, user.id))["level"]
    rows = (await db.scalars(select(AssistantSkill).order_by(AssistantSkill.id.desc()))).all()
    return {"skills": [await P.skill_dict(db, s, level) for s in rows], "tools": P.skill_tools(), "events": {k: {"navn": v[0], "felter": v[1]} for k, v in P.K.EVENTS.items()}}


@router.post("/skills/draft", summary="Gør en beskrivelse til en færdighed. Gemmer ikke noget")
async def draft(body: WishIn, db: AsyncSession = Depends(get_db)):
    try:
        return await _safe(P.draft_skill(db, body.text))
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001 – ingen AI-model kunne svare
        raise HTTPException(503, f"AI'en kunne ikke svare lige nu ({type(e).__name__}). Prøv igen om lidt.") from None


@router.post("/skills")
async def create_skill(body: SkillIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _out(db, user, await _safe(P.save_skill(db, name=body.navn, description=body.beskrivelse, definition=body.definition, note=body.note)))


@router.get("/skills/{sid}")
async def get_skill(sid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await P.settle_runs(db)
    return await _out(db, user, await _safe(P._skill(db, sid)))


@router.put("/skills/{sid}", summary="Ret den. Ændres indholdet, bliver det en ny version, der skal prøves")
async def update_skill(sid: int, body: SkillIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _out(db, user, await _safe(P.save_skill(db, name=body.navn, description=body.beskrivelse, definition=body.definition, note=body.note, skill_id=sid)))


@router.patch("/skills/{sid}")
async def patch_skill(sid: int, body: SkillPatch, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await P.settle_runs(db)
    sk = await _safe(P.set_skill(db, user.id, sid, status=body.status, auto=body.auto, version=body.version))
    await audit(db, "user", "skill.settings", target=sk.name, details=body.model_dump(exclude_none=True))
    return await _out(db, user, sk)


@router.post("/skills/{sid}/run")
async def run_skill(sid: int, body: RunIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _safe(P.run_skill(db, user.id, sid, test=body.test, data=body.data))


@router.delete("/skills/{sid}")
async def delete_skill(sid: int, db: AsyncSession = Depends(get_db)):
    sk = await _safe(P._skill(db, sid))
    await db.delete(sk)
    await db.commit()
    return {"ok": True}
