"""Universal Engineering Intelligence – undersøgelser, komponenter, viden, CAD og fejlfinding. Se docs/ENGINEERING.md.

Lange undersøgelser: POST /investigations opretter, POST /investigations/{id}/run udfører (op til ca. 4 min), og GET /investigations/{id} viser
fremskridt på alle enheder imens. Afbrydes en kørsel, fortsætter den fra sidste færdige trin.
"""
from __future__ import annotations

import asyncio
import re

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import EngFile, EngInvestigation, EngLog, EngService, User
from app.db.session import get_db
from app.engineering import agents, cadread, care, domains, identify, knowledge, media, service, store
from app.services.audit import audit

router = APIRouter(prefix="/api/engineering", tags=["engineering"], dependencies=[Depends(current_user)])



class FileIn(BaseModel):
    name: str = Field(min_length=3, max_length=200)
    data: str = Field(min_length=8, max_length=4_600_000)


class Hints(BaseModel):
    question: str = Field(default="", max_length=2000)
    manufacturer: str = Field(default="", max_length=80)
    model: str = Field(default="", max_length=80)
    type: str = Field(default="", max_length=120)
    codes: list[str] = Field(default_factory=list, max_length=5)

    def user(self) -> dict:
        return {"manufacturer": self.manufacturer.strip(), "model": self.model.strip(), "type": self.type.strip()}


class InvestigationIn(Hints):
    images: list[str] = Field(default_factory=list, max_length=media.MAX_IMAGES)
    files: list[FileIn] = Field(default_factory=list, max_length=4)
    transcript: str = Field(default="", max_length=4000)
    mode: str = "full"
    object_id: int | None = None


class ImagesIn(Hints):
    images: list[str] = Field(min_length=1, max_length=media.MAX_IMAGES)


class VideoIn(Hints):
    frames: list[str] = Field(min_length=1, max_length=media.MAX_IMAGES)
    transcript: str = Field(default="", max_length=4000)


class CadIn(BaseModel):
    file: FileIn
    previous: FileIn | None = None


class ResearchIn(Hints):
    object_id: int | None = None


class DiagnoseIn(BaseModel):
    object_id: int
    symptom: str = Field(min_length=3, max_length=1500)


class PlanIn(BaseModel):
    diagnosis_id: int
    cause: int = Field(default=0, ge=0, le=20)


class OutcomeIn(BaseModel):
    cause: int = Field(ge=0, le=20)
    outcome: str = Field(pattern="^(confirmed|ruled_out|solved|not_solved)$")
    note: str = Field(default="", max_length=2000)


class VerifyIn(BaseModel):
    id: int
    correct: bool
    note: str = Field(default="", max_length=500)


class UpdateIn(BaseModel):
    object_id: int
    component_id: int | None = None
    kind: str
    name: str = Field(default="", max_length=100)
    text: str = Field(min_length=2, max_length=2000)


class AskIn(BaseModel):
    object_id: int
    component_id: int | None = None
    question: str = Field(min_length=2, max_length=1000)


def _bad(e: Exception) -> HTTPException:
    return HTTPException(404, str(e)) if isinstance(e, LookupError) else HTTPException(400, str(e)) if isinstance(e, ValueError) else HTTPException(502, str(e)[:300])


async def _quota(db: AsyncSession) -> None:
    if await service.runs_today(db) >= service.DAILY_LIMIT:
        raise HTTPException(429, f"Dagens loft for undersøgelser ({service.DAILY_LIMIT}) er nået. Prøv igen i morgen.")


async def _inv(db: AsyncSession, iid: int) -> EngInvestigation:
    inv = await db.get(EngInvestigation, iid)
    if not inv:
        raise HTTPException(404, "Undersøgelsen findes ikke")
    return inv


async def _out(db: AsyncSession, inv: EngInvestigation) -> dict:
    await db.refresh(inv)
    rows = (await db.execute(select(EngFile.id, EngFile.kind, EngFile.name, EngFile.size, EngFile.info).where(EngFile.investigation_id == inv.id).order_by(EngFile.id))).all()
    return service.investigation_out(inv, rows)


# ---------------------------------------------------------------- undersøgelser
@router.get("/overview")
async def overview(db: AsyncSession = Depends(get_db)):
    rows, _ = await service.care_rows(db)
    return {**await store.stats(db), "due": [r for r in rows if r["due"] != "ok"][:12], "objects_list": await store.find_objects(db, limit=30), "domains": domains.public(), "today": await service.runs_today(db), "daily_limit": service.DAILY_LIMIT,
            "agents": [{"key": k, "name": n, "description": d} for k, (n, d) in agents.AGENTS.items()], "kinds": knowledge.KINDS, "statuses": {k: v[0] for k, v in knowledge.STATUS.items()}}


@router.post("/investigations", summary="Start en undersøgelse af en ting (billeder, video-stillbilleder, filer og spørgsmål)")
async def create(body: InvestigationIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if not (body.images or body.files or body.model or body.type or body.object_id or len(body.question.strip()) >= 3):
        raise HTTPException(400, "Send mindst et billede, en fil, et mærke og en model eller et spørgsmål")
    await _quota(db)
    hints = body.user()
    if not (body.images or body.files or body.object_id or hints["model"] or hints["type"]):
        hints["type"] = body.question.strip()[:120]          # kun tekst: det, der spørges om, er tingen
    try:
        inv = await service.create(db, question=body.question.strip(), images=body.images, files=[f.model_dump() for f in body.files], codes=body.codes, user=hints, mode=body.mode,
                                   transcript=body.transcript, object_id=body.object_id)
    except (ValueError, LookupError) as e:
        raise _bad(e) from e
    await audit(db, "user", "engineering.create", inv.title, "ok", {"images": len(body.images), "files": len(body.files)}, user_id=user.id)
    return await _out(db, inv)


@router.get("/research-history", summary="Tidligere undersøgelser")
@router.get("/investigations", include_in_schema=False)
async def history(db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(EngInvestigation).order_by(EngInvestigation.id.desc()).limit(80))).all()
    return {"investigations": [store.investigation_row(i) for i in rows]}


@router.get("/investigations/{iid}")
async def get_investigation(iid: int, db: AsyncSession = Depends(get_db)):
    return await _out(db, await _inv(db, iid))


@router.post("/investigations/{iid}/run", summary="Kør (eller fortsæt) undersøgelsen. Svarer, når den er færdig, sat på pause eller mangler noget")
async def run(iid: int, db: AsyncSession = Depends(get_db)):
    inv = await _inv(db, iid)
    if inv.status == "done":
        return await _out(db, inv)
    await _quota(db)
    if not await service.claim(db, iid):
        raise HTTPException(409, "Undersøgelsen er allerede i gang")
    await db.refresh(inv)
    await service.run(db, inv)
    return await _out(db, inv)


@router.post("/investigations/{iid}/input", summary="Tilføj billeder, filer eller oplysninger")
async def more(iid: int, body: InvestigationIn, db: AsyncSession = Depends(get_db)):
    inv = await _inv(db, iid)
    if inv.status == "running" and inv.locked_until and inv.locked_until > service._now():
        raise HTTPException(409, "Vent, til undersøgelsen er færdig")
    try:
        await service.add_input(db, inv, images=body.images, files=[f.model_dump() for f in body.files], codes=body.codes, user=body.user(), question=body.question.strip())
    except ValueError as e:
        raise _bad(e) from e
    return await _out(db, inv)


@router.post("/investigations/{iid}/cancel")
async def cancel(iid: int, db: AsyncSession = Depends(get_db)):
    inv = await _inv(db, iid)
    if inv.status not in ("done", "failed"):
        inv.status, inv.locked_until = "cancelled", None
        await db.commit()
    return await _out(db, inv)


@router.delete("/investigations/{iid}", summary="Slet undersøgelsen med billeder og filer. Den lærte viden bliver")
async def delete_investigation(iid: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    inv = await _inv(db, iid)
    await db.delete(inv)
    await db.commit()
    await audit(db, "user", "engineering.delete", str(iid), "ok", user_id=user.id)
    return {"ok": True}


@router.get("/files/{fid}")
async def get_file(fid: int, thumb: bool = False, db: AsyncSession = Depends(get_db)):
    f = await db.get(EngFile, fid)
    if not f:
        raise HTTPException(404, "Filen findes ikke")
    image = f.kind == "image"
    safe = re.sub(r"[^A-Za-z0-9._ -]", "_", f.name) or "fil"
    # Alt andet end vores egne JPEG-filer hentes ned og vises aldrig direkte (nosniff sættes i main.py)
    return Response(f.thumb if thumb and f.thumb else f.data, media_type="image/jpeg" if image else "application/octet-stream",
                    headers={"Cache-Control": "private, max-age=86400", "Content-Disposition": f'{"inline" if image else "attachment"}; filename="{safe}"'})


# ---------------------------------------------------------------- enkelte analyser (gemmer intet)
async def _identify(db: AsyncSession, images: list[str], h: Hints, transcript: str = "") -> dict:
    try:
        jpegs = [await asyncio.to_thread(media.clean_image, media.decode(u, media.MAX_IMAGE)) for u in images]
        raw = await service.look(db, jpegs, h.question, transcript)
    except (ValueError, RuntimeError) as e:
        raise _bad(e) from e
    obs = [o for o in map(identify.parse_observation, raw) if o]
    if not obs:
        raise HTTPException(502, "Billedet kunne ikke aflæses. Prøv igen, eller tag et skarpere billede.")
    return {"identity": identify.combine(obs, {**h.user(), "question": h.question}, h.codes), "observations": obs}


@router.post("/analyze-image")
async def analyze_image(body: ImagesIn, db: AsyncSession = Depends(get_db)):
    return await _identify(db, body.images, body)


@router.post("/analyze-video", summary="Video som stillbilleder (appen klipper dem ud) og evt. udskrevet tale")
async def analyze_video(body: VideoIn, db: AsyncSession = Depends(get_db)):
    return {**await _identify(db, body.frames, body, body.transcript), "note": "Kun stillbillederne og talen er analyseret, ikke bevægelse eller lyde fra maskinen."}


@router.post("/identify-object", summary="Genkend ud fra billeder og/eller oplysninger, og sig, om den er kendt i forvejen")
async def identify_object(body: InvestigationIn, db: AsyncSession = Depends(get_db)):
    r = await _identify(db, body.images, body) if body.images else {"identity": identify.combine([], {**body.user(), "question": body.question}, body.codes), "observations": []}
    k = await store.recall(db, r["identity"])
    return {**r, "known": {"object_id": k["object_id"], "documented": k["documented"], "age_days": k["age_days"]} if k else None}


@router.post("/analyze-document", summary="Læs en teknisk fil (PDF, Word, tekst)")
async def analyze_document(body: CadIn):
    try:
        f = await service.read_file(0, body.file.name, media.decode(body.file.data, cadread.MAX_BYTES))
    except ValueError as e:
        raise _bad(e) from e
    if f.kind == "cad":
        return {"cad": f.info}
    s = service.file_source(f)
    return {"name": f.name, "doc_type": s["doc_type"], "doc_version": s["doc_version"], "chars": f.info["chars"], "text": f.info["text"][:20000]}


@router.post("/analyze-cad", summary="Læs STEP, STL, OBJ, DXF, IFC eller FreeCAD – og sammenlign evt. med en tidligere udgave")
async def analyze_cad(body: CadIn):
    try:
        cad = await asyncio.to_thread(cadread.read, media.decode(body.file.data, cadread.MAX_BYTES), body.file.name)
        diff = None
        if body.previous:
            old = await asyncio.to_thread(cadread.read, media.decode(body.previous.data, cadread.MAX_BYTES), body.previous.name)
            diff = cadread.compare(old, cad)
    except ValueError as e:
        raise _bad(e) from e
    return {"cad": cad, "changes": diff}


@router.post("/research", summary="Find dokumentation. Med object_id oprettes en ny undersøgelse af en ting, Jarvis kender")
async def research(body: ResearchIn, db: AsyncSession = Depends(get_db)):
    await _quota(db)
    if body.object_id is not None:
        try:
            inv = await service.create(db, question=body.question, images=[], files=[], codes=body.codes, user=body.user(), mode="full", transcript="", object_id=body.object_id)
        except LookupError as e:
            raise _bad(e) from e
        return await _out(db, inv)
    from app.engineering import sourcing
    ident = identify.combine([], {**body.user(), "question": body.question}, body.codes)
    qs = sourcing.queries(ident, body.question)
    if not qs:
        raise HTTPException(400, "Skriv mindst en type eller et mærke og en model")
    r = await service.research(db, qs, ident, 60)
    return {"identity": identify.confirm_with_docs(ident, r["sources"]), **r, "sources": [{k: v for k, v in s.items() if k != "content"} for s in r["sources"]]}


# ---------------------------------------------------------------- viden
@router.get("/objects")
async def objects(q: str = "", db: AsyncSession = Depends(get_db)):
    return {"objects": await store.find_objects(db, q.strip()[:200])}


@router.get("/objects/{oid}")
async def get_object(oid: int, history: bool = False, db: AsyncSession = Depends(get_db)):
    o = await store.get_object(db, oid, history=history)
    if not o:
        raise HTTPException(404, "Tingen findes ikke")
    return o


@router.delete("/objects/{oid}", summary="Slet en ting og alt, Jarvis har lært om den")
async def delete_object(oid: int, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if not await store.delete_object(db, oid):
        raise HTTPException(404, "Tingen findes ikke")
    await audit(db, "user", "engineering.delete_object", str(oid), "ok", user_id=user.id)
    return {"ok": True}


@router.get("/components/{cid}")
async def get_component(cid: int, db: AsyncSession = Depends(get_db)):
    c = await store.get_component(db, cid)
    if not c:
        raise HTTPException(404, "Delen findes ikke")
    return c


@router.get("/knowledge", summary="Søg i alt, Jarvis har lært om teknik")
async def knowledge_search(q: str = "", object_id: int | None = None, db: AsyncSession = Depends(get_db)):
    if len(q.strip()) < 2:
        return {"results": [], "objects": []}
    return {"results": await store.search(db, q.strip()[:300], object_id=object_id), "objects": await store.find_objects(db, q.strip()[:200], 10)}


@router.get("/knowledge/{kid}", summary="Én oplysning med beviser og tidligere udgaver")
async def knowledge_one(kid: int, db: AsyncSession = Depends(get_db)):
    from app.db.models import EngKnowledge
    k = await db.get(EngKnowledge, kid)
    if not k:
        raise HTTPException(404, "Oplysningen findes ikke")
    prev, at = [], kid
    for _ in range(20):
        p = await db.scalar(select(EngKnowledge).where(EngKnowledge.superseded_by == at).limit(1))
        if not p:
            break
        prev.append(store.fact_out(p))
        at = p.id
    return {**store.fact_out(k), "previous": prev}


@router.post("/knowledge/verify", summary="Brugeren har selv kontrolleret oplysningen")
async def verify(body: VerifyIn, db: AsyncSession = Depends(get_db)):
    k = await store.review(db, body.id, body.correct, body.note)
    if not k:
        raise HTTPException(404, "Oplysningen findes ikke")
    return k


@router.post("/knowledge/update", summary="Tilføj eller ret viden. Bedre dokumenteret viden overskrives ikke, men uenigheden gemmes")
async def update(body: UpdateIn, db: AsyncSession = Depends(get_db)):
    if body.kind not in knowledge.KINDS:
        raise HTTPException(400, "Ukendt slags oplysning")
    try:
        return await store.add_user_fact(db, body.object_id, body.component_id, body.kind, body.name.strip(), body.text.strip())
    except LookupError as e:
        raise _bad(e) from e


# ---------------------------------------------------------------- fejlfinding og spørgsmål
@router.post("/diagnose")
async def diagnose(body: DiagnoseIn, db: AsyncSession = Depends(get_db)):
    try:
        return store.diagnosis_out(await service.diagnose_object(db, body.object_id, body.symptom.strip()))
    except Exception as e:  # noqa: BLE001
        raise _bad(e) from e


@router.post("/repair-plan")
async def repair_plan(body: PlanIn, db: AsyncSession = Depends(get_db)):
    try:
        return store.diagnosis_out(await service.repair_plan(db, body.diagnosis_id, body.cause))
    except Exception as e:  # noqa: BLE001
        raise _bad(e) from e


@router.post("/diagnoses/{did}/outcome", summary="Hvad viste kontrollen eller reparationen?")
async def outcome(did: int, body: OutcomeIn, db: AsyncSession = Depends(get_db)):
    try:
        return store.diagnosis_out(await service.set_outcome(db, did, body.cause, body.outcome, body.note.strip()))
    except (LookupError, IndexError) as e:
        raise HTTPException(404, str(e)) from e


@router.post("/ask", summary="Spørg om en ting eller en del, Jarvis kender")
async def ask(body: AskIn, db: AsyncSession = Depends(get_db)):
    try:
        return await service.answer(db, body.object_id, body.component_id, body.question.strip())
    except Exception as e:  # noqa: BLE001
        raise _bad(e) from e




# ---------------------------------------------------------------- vedligehold, logbog og ejeroplysninger
class OwnedIn(BaseModel):
    nickname: str = Field(default="", max_length=80)
    place: str = Field(default="", max_length=80)
    serial: str = Field(default="", max_length=60)
    bought: str = Field(default="", max_length=10)
    warranty_until: str = Field(default="", max_length=10)
    price: str = Field(default="", max_length=20)
    shop: str = Field(default="", max_length=80)


class ServiceIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    interval_days: int = Field(ge=1, le=3650)
    last_done: str = Field(default="", max_length=10)


class DoneIn(BaseModel):
    day: str = Field(default="", max_length=10)
    note: str = Field(default="", max_length=1000)
    cost: float | None = Field(default=None, ge=0, le=10_000_000)


class LogIn(BaseModel):
    kind: str = "note"
    day: str = Field(default="", max_length=10)
    text: str = Field(default="", max_length=4000)
    cost: float | None = Field(default=None, ge=0, le=10_000_000)
    sound: dict | None = None


@router.get("/objects/{oid}/care", summary="Vedligehold, logbog og ejeroplysninger")
async def care_get(oid: int, db: AsyncSession = Depends(get_db)):
    try:
        return await service.care_out(db, oid)
    except LookupError as e:
        raise _bad(e) from e


@router.put("/objects/{oid}/owned")
async def owned_put(oid: int, body: OwnedIn, db: AsyncSession = Depends(get_db)):
    try:
        return await service.set_owned(db, oid, body.model_dump())
    except (LookupError, ValueError) as e:
        raise _bad(e) from e


class DimsIn(BaseModel):
    width: float | None = None
    height: float | None = None
    depth: float | None = None
    diameter: float | None = None
    length: float | None = None


@router.put("/objects/{oid}/dimensions", summary="Dine egne mål i mm, når dokumentationen ikke har dem")
async def dims_put(oid: int, body: DimsIn, db: AsyncSession = Depends(get_db)):
    try:
        return await service.set_dimensions(db, oid, body.model_dump())
    except (LookupError, ValueError) as e:
        raise _bad(e) from e


@router.post("/objects/{oid}/service")
async def service_add(oid: int, body: ServiceIn, db: AsyncSession = Depends(get_db)):
    try:
        await service.add_service(db, oid, body.title.strip(), body.interval_days, body.last_done, status="user")
        return await service.care_out(db, oid)
    except (LookupError, ValueError) as e:
        raise _bad(e) from e


@router.post("/objects/{oid}/service/suggest", summary="Vedligeholdelsesplan ud fra manualen")
async def service_suggest(oid: int, db: AsyncSession = Depends(get_db)):
    try:
        n = await service.suggest_service(db, oid)
    except Exception as e:  # noqa: BLE001
        raise _bad(e) from e
    return {**await service.care_out(db, oid), "added": n}


@router.post("/service/{sid}/done")
async def service_done(sid: int, body: DoneIn, db: AsyncSession = Depends(get_db)):
    try:
        return await service.care_out(db, await service.service_done(db, sid, body.day, body.note.strip(), body.cost))
    except (LookupError, ValueError) as e:
        raise _bad(e) from e


@router.post("/objects/{oid}/log")
async def log_add(oid: int, body: LogIn, db: AsyncSession = Depends(get_db)):
    if body.kind not in care.LOG_KINDS:
        raise HTTPException(400, "Ukendt slags post")
    try:
        lid = await service.add_log(db, oid, body.kind, body.day, body.text.strip(), body.cost, body.sound)
    except (LookupError, ValueError) as e:
        raise _bad(e) from e
    return {**await service.care_out(db, oid), "log_id": lid}


async def _remove(db: AsyncSession, M, rid: int) -> dict:
    row = await db.get(M, rid)
    if not row:
        raise HTTPException(404, "Findes ikke længere")
    oid = row.object_id
    await db.delete(row)
    await db.commit()
    return await service.care_out(db, oid)


@router.delete("/service/{sid}")
async def service_delete(sid: int, db: AsyncSession = Depends(get_db)):
    return await _remove(db, EngService, sid)


@router.delete("/log/{lid}")
async def log_delete(lid: int, db: AsyncSession = Depends(get_db)):
    return await _remove(db, EngLog, lid)
