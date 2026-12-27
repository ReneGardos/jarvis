"""Jobagenten: find job, skriv personlige ansøgninger med tilpasset CV, planlæg og send (se services/jobagent.py)."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import User
from app.db.session import get_db
from app.services import jobagent as J

router = APIRouter(prefix="/api/jobagent", tags=["jobagent"], dependencies=[Depends(current_user)])


class RunIn(BaseModel):
    antal: int = Field(default=0, ge=0, le=30)
    q: str = Field(default="", max_length=80)
    settings: dict | None = None       # appens aktuelle indstillinger (ellers dem, der er synkroniseret)


class ApplyIn(BaseModel):
    url: str = Field(min_length=10, max_length=600)
    type: str = "job"
    settings: dict | None = None


class IdIn(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    confirm: bool = False


async def _ctx(db: AsyncSession, raw: dict | None):
    docs = await J.load(db, "jobsoeg", "ansog", "ansogfiler")
    s = J.settings_of(raw) if raw else J.settings_from_docs(docs)
    logl = [x for x in docs.get("ansog", []) if isinstance(x, dict) and x.get("id")]
    return s, logl, J.files_from_docs(docs)


BUSY = "Jobagenten arbejder allerede – vent et par minutter, så dukker resultatet op"


@router.post("/run")
async def run(body: RunIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Én tur: find, læs, analysér, skriv (+ tilpasset CV), tjek, planlæg/send. Højst ca. 4 minutter."""
    s, logl, files = await _ctx(db, body.settings)
    miss = J.missing({**s, "stillinger": [body.q] if body.q else s["stillinger"]})
    if miss:
        raise HTTPException(400, f"Udfyld først {', '.join(miss)} under Jobsøgning")
    if not s["aktiv"]:
        raise HTTPException(400, "Jobagenten er sat på pause under Jobsøgning")
    antal = max(1, min(body.antal or s["max"], s["max"]))
    meta: dict = {}
    token = await J.take_lease(db, user.id)
    if not token:
        raise HTTPException(409, BUSY)

    async def keep(e):                      # gemmes løbende: stopper serveren undervejs, er det færdige der stadig
        return (await J.save_entries(db, [e]))[0]
    try:
        out = await J.find_and_write(db, user.id, s, logl, antal=antal, q=body.q, budget_s=190, files=files, meta=meta, on_entry=keep)
    finally:
        await J.drop_lease(db, user.id, token)
    return {"entries": out, "forslag": meta.get("forslag", []), "hvorfor": meta.get("hvorfor", ""), "fundet": meta.get("fundet", 0),
            "laering": meta.get("laering", False)}


@router.post("/apply")
async def apply(body: ApplyIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    url = body.url.strip()
    if not url.lower().startswith("https://"):
        raise HTTPException(400, "Linket skal starte med https://")
    s, logl, files = await _ctx(db, body.settings)
    miss = [m for m in J.missing(s) if m != "stillinger"]
    if miss:
        raise HTTPException(400, f"Udfyld først {', '.join(miss)} under Jobsøgning")
    token = await J.take_lease(db, user.id)
    if not token:
        raise HTTPException(409, BUSY)
    try:
        e = await J.apply_url(db, user.id, s, logl, url, "uopfordret" if body.type == "uopfordret" else "job", files=files)
        if e:
            e = (await J.save_entries(db, [e]))[0]
    finally:
        await J.drop_lease(db, user.id, token)
    return {"entry": e}


@router.post("/tick")
async def tick(user: User = Depends(current_user)):
    """Appen er åben: send det, der er planlagt nu, tjek svar og følg op – uden at vente på hjerteslaget."""
    r = await J.run_for_user(user.id, datetime.now(timezone.utc), budget_s=20)
    return {"changed": r.get("changed", []), "sendt": r["sendt"], "svar": r["svar"], "opf": r["opf"], "nye": r["nye"]}


@router.post("/send")
async def send_now(body: IdIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Brugeren trykker "Send nu" på en planlagt/klar ansøgning (bekræftet i appen)."""
    if not body.confirm:
        raise HTTPException(400, "Afsendelse skal bekræftes")
    s, logl, files = await _ctx(db, None)
    e = next((x for x in logl if str(x.get("id")) == body.id), None)
    if not e or not e.get("email"):
        raise HTTPException(404, "Ansøgningen findes ikke eller har ingen mailadresse")
    mine = await J.claim(db, body.id, {"planlagt", "klar", "kraever"})
    if not mine:
        raise HTTPException(409, "Den er allerede sendt eller ved at blive sendt")
    return {"entry": await J.deliver_claimed(db, user.id, s, mine, files, basis="user")}


@router.post("/stop")
async def stop(body: IdIn, db: AsyncSession = Depends(get_db)):
    """Stop en planlagt ansøgning. Sker under lås: svaret siger, om den nåede at blive stoppet."""
    e = await J.mutate(db, body.id, lambda x: {**x, "status": "klar", "sendAt": "", "grund": "Stoppet af dig – tryk Send, når du vil"}
                       if x.get("status") == "planlagt" else None)
    if e:
        return {"stoppet": True, "entry": e}
    _, logl, _ = await _ctx(db, None)
    return {"stoppet": False, "entry": next((x for x in logl if str(x.get("id")) == body.id), None)}


@router.post("/prep")
async def prep(body: IdIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    """Forbered en samtale for en ansøgning (gemmes på ansøgningen)."""
    s, logl, _ = await _ctx(db, None)
    e = next((x for x in logl if str(x.get("id")) == body.id), None)
    if not e:
        raise HTTPException(404, "Ansøgningen findes ikke")
    try:
        text = await J.prepare_interview(J._tools_for(db), s, e)
    except Exception as ex:  # noqa: BLE001
        raise HTTPException(502, f"AI'en svarede ikke: {str(ex)[:160]}") from None
    return {"entry": (await J.save_entries(db, [{**e, "forberedelse": text}]))[0]}


@router.get("/indsigt")
async def insight(db: AsyncSession = Depends(get_db)):
    """Hvad virker? Svarprocent, samtaler og den læring, jobagenten bruger i nye ansøgninger."""
    _, logl, _ = await _ctx(db, None)
    sent = [x for x in logl if x.get("status") in J.SENT_LIKE]
    return {"sendt": len(sent), "samtaler": sum(1 for x in sent if x.get("status") == "samtale"),
            "afslag": sum(1 for x in sent if x.get("status") == "afslag"), "svar": sum(1 for x in sent if x.get("status") != "sendt"),
            "laering": J.lessons_text(logl)}


class CvIn(BaseModel):
    filename: str = Field(default="cv.pdf", max_length=200)
    content_b64: str = Field(min_length=20, max_length=4_000_000)


@router.post("/cv")
async def read_cv(body: CvIn, db: AsyncSession = Depends(get_db)):
    """Læs et CV (PDF/Word): ryddet tekst, kontaktoplysninger der står i filen, og forslag til stillinger."""
    import base64
    try:
        data = base64.b64decode(body.content_b64, validate=True)
        text = J.cv_text_from_file(body.filename, data)
    except ValueError as ex:
        raise HTTPException(400, str(ex)) from None
    except Exception:  # noqa: BLE001
        raise HTTPException(400, "Filen kunne ikke læses") from None
    try:
        raw = await J.ask(J._tools_for(db), J.cv_messages(text))
    except Exception:  # noqa: BLE001 – uden AI får man stadig teksten
        raw = {}
    return J.normalize_cv(raw, text)


@router.get("/status")
async def status(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    s, logl, _ = await _ctx(db, None)
    plan = sorted((x for x in logl if x.get("status") == "planlagt"), key=lambda x: x.get("sendAt") or "")
    return {"auto_ok": await J._auto_ok(db, user.id), "mail_ok": await J._mail_ok(db, user.id), "selvKoer": s["selvKoer"],
            "naeste": [{"id": x["id"], "titel": x.get("titel"), "virksomhed": x.get("virksomhed"), "sendAt": x.get("sendAt"),
                        "tid": J.human_time(x.get("sendAt") or "")} for x in plan[:10]]}
