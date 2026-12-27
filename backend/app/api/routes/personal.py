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
    keep: dict = {}
    res = await P.refresh(db, user.id, keep=keep)
    out = {"refreshed": res, **await P.overview(db, user.id)}
    return {**out, "now": await P._now_of(db, keep["s"], keep["st"], P._now())}          # samme data, så appen ikke henter kalenderen to gange


@router.get("/recommendations")
async def recommendations(status: Literal["open", "snoozed", "accepted", "rejected", "done", "resolved", "all"] = "open", db: AsyncSession = Depends(get_db)):
    return {"items": await P.listing(db, status)}


class BatchIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=8)


@router.post("/prepare", summary="Gør flere anbefalinger klar med ét ja. Laver kun udkast og undersøgelser")
async def prepare(body: BatchIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _safe(P.decide_many(db, user.id, body.ids))


@router.get("/plan", summary="Forslag til dagen eller ugen: opgaverne lagt i kalenderens huller. Gemmer ikke noget")
async def plan(days: int = 1, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.day_plan(db, user.id, max(1, min(days, 7)))


class PlanIn(BaseModel):
    days: int = Field(1, ge=1, le=7)
    minutes: dict[str, int] = Field(default_factory=dict, max_length=200)
    skip: list[str] = Field(default_factory=list, max_length=200)


@router.post("/plan", summary="Planen med dine egne tider, og uden det, der ikke skal med. Gemmer ikke noget")
async def plan_with(body: PlanIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.day_plan(db, user.id, body.days, {k: v for k, v in body.minutes.items() if 5 <= v <= 960}, set(body.skip))


@router.get("/now", summary="Hvad er det bedste at gøre lige nu, og går ugen op")
async def now(minutes: int | None = None, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.now_view(db, user.id, max(5, min(minutes, 600)) if minutes else None)


@router.get("/close", summary="Luk dagen: hvad blev klaret, og hvornår er der plads til resten")
async def close(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.close_day(db, user.id)


class CaseIn(BaseModel):
    ids: list[int] = Field(min_length=2, max_length=8)
    note: str = Field("", max_length=1000)


@router.post("/case", summary="Løs en hel sag med ét samlet udkast. Der bliver ikke sendt noget")
async def case(body: CaseIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _safe(P.solve_case(db, user.id, body.ids, body.note))


class BlockIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    start: str = Field(max_length=40)
    end: str = Field(max_length=40)


class CommitIn(BaseModel):
    blocks: list[BlockIn] = Field(min_length=1, max_length=20)


@router.post("/plan/commit", summary="Læg de valgte blokke i kalenderen. Flytter aldrig noget, der står der")
async def commit_plan(body: CommitIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _safe(P.commit_plan(db, user.id, [b.model_dump() for b in body.blocks]))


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


@router.get("/documents/changes", summary="Hvad er ændret mellem de to seneste udgaver af et dokument")
async def document_changes(q: str = "", db: AsyncSession = Depends(get_db)):
    return await P.changed(db, q[:120])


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


@router.get("/finance/afford", summary="Er der plads til et køb? Regnet på kendte regninger og saldo")
async def afford(amount: float, date: str = "", user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _safe(P.afford(db, user.id, amount, date[:10]))


@router.get("/report")
async def report(kind: Literal["dag", "uge", "maaned"] = "dag", user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await P.report(db, user.id, kind)


class QuietIn(BaseModel):
    on: bool = True
    from_: str = Field("22:00", alias="from", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    to: str = Field("06:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


CLOCK = r"^([01]\d|2[0-3]):[0-5]\d$"


class HoursIn(BaseModel):
    from_: str = Field("08:00", alias="from", pattern=CLOCK)
    to: str = Field("17:00", pattern=CLOCK)
    weekend: bool = False


class SettingsIn(BaseModel):
    hours: HoursIn | None = None
    budget: dict[str, float] | None = Field(None, max_length=30)
    learn_reset: bool = False
    base: str | None = Field(None, max_length=160)
    balance: float | None = Field(None, gt=-100_000_000, lt=100_000_000)
    level: Literal[0, 1, 2] | None = None
    quiet: QuietIn | None = None


@router.put("/settings", summary="Autonomi-niveau og stilletid. Niveau 3 og 4 er faste og kan ikke slås fra")
async def put_settings(body: SettingsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    kv = {}
    if body.level is not None:
        kv["level"] = body.level
    if body.quiet is not None:
        kv["quiet"] = {"on": body.quiet.on, "from": body.quiet.from_, "to": body.quiet.to}
    if body.hours is not None:
        if body.hours.from_ >= body.hours.to:
            raise HTTPException(400, "Dagen skal slutte, efter den begynder")
        kv["hours"] = {"from": body.hours.from_, "to": body.hours.to, "weekend": body.hours.weekend}
    if body.budget is not None:
        kv["budget"] = P.B.clean_limits(body.budget)
    if body.balance is not None:
        kv["balance"] = {"amount": round(body.balance, 2), "at": P._now().astimezone(P.tz()).date().isoformat()}
    if body.learn_reset:
        kv.update(learn_from=P._now().isoformat(), hidden=[])
    if not kv and body.base is None:
        raise HTTPException(400, "Intet at gemme")
    if body.base is not None:
        await _safe(P.set_base(db, user.id, body.base))
    st = await P.patch_settings(db, user.id, **kv)
    await audit(db, "user", "personal.settings", details={k: v for k, v in kv.items() if k != "balance"} or {"balance": "ændret"})
    return {"level": st["level"], "quiet": st["quiet"], "hours": st["hours"], "budget": st["budget"], "base": (st["base"] or {}).get("tekst") or ""}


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
