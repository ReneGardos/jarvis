"""Health & Performance: forskning, overvågning, modtagelse af målinger og sletning. Kost og træning regnes i appen."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import IntelReport, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.intel import store as S
from app.sundhed import intelligence as I
from app.sundhed import research as R
from app.sundhed import service as H

router = APIRouter(prefix="/api/sundhed", tags=["sundhed"], dependencies=[Depends(current_user)])
public_router = APIRouter(prefix="/api/sundhed", tags=["sundhed"])


class PrefsIn(BaseModel):
    overvaag: bool | None = None
    emner: list[str] | None = Field(default=None, max_length=H.MAX_TOPICS)
    paamind: bool | None = None
    detaljer: bool | None = None


class AskIn(BaseModel):
    q: str = Field(min_length=2, max_length=300)
    dage: int | None = Field(default=None, ge=1, le=3650)
    gem: bool = False


def _limit(uid: int, key: str, n: int, per: float) -> None:
    from app.core.ratelimit import DEFAULT_WINDOW
    if DEFAULT_WINDOW.hit(f"sundhed-{key}:{uid}", ((n, per),)) > 0:
        raise HTTPException(429, "Det er mange søgninger på kort tid. Vent lidt.")


@router.get("/analyse")
async def analyze(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Forklarligt ugeoverblik over brugerens egne, krypterede registreringer."""
    return I.analyze(await H.items(db), H.today())


@router.get("/status")
async def status(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return {**H.public(await H.prefs(db, user.id)), "alle_emner": R.topics_out()}


@router.put("/status")
async def set_status(body: PrefsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    patch = {k: v for k, v in body.model_dump().items() if v is not None}
    if "emner" in patch:
        patch["emner"] = [e for e in dict.fromkeys(patch["emner"]) if e in R.TOPICS] or H.DEFAULT_TOPICS
    return H.public(await H.save_prefs(db, user.id, patch))


@router.post("/forskning")
async def ask(body: AskIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    _limit(user.id, "forskning", 12, 60.0)
    try:
        r = await H.ask(db, body.q, days=body.dage)
    except Exception as e:  # noqa: BLE001 – kilden er nede eller afviser
        raise HTTPException(502, "PubMed svarer ikke lige nu. Prøv igen om lidt.") from e
    rows = r.pop("rows")
    if body.gem and rows:
        md, src = R.report(f"Forskning: {r['soegt']}", [(r["soegt"], rows)], today=H.today())
        r["rapport_id"] = await H._store(db, body.q[:120], md, src)
    return r


@router.get("/feed")
async def feed(emne: str = "", db: AsyncSession = Depends(get_db)):
    return {"studier": [H.study_out(d) for d in await H.feed(db, topic=emne if emne in R.TOPICS else "", limit=60)]}


@router.get("/rapporter")
async def reports(db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(IntelReport).where(IntelReport.query.like(H.PREFIX + "%")).order_by(IntelReport.id.desc()).limit(40))).all()
    return {"rapporter": [{"id": r.id, "titel": r.query.removeprefix(H.PREFIX), "dato": r.created_at.isoformat() if r.created_at else None, "studier": len(r.source_ids or [])} for r in rows]}


@router.get("/rapporter/{rid}")
async def one_report(rid: int, db: AsyncSession = Depends(get_db)):
    r = await S.get_report(db, rid)
    if not r or not r["query"].startswith(H.PREFIX):
        raise HTTPException(404, "Rapporten findes ikke")
    return {"id": rid, "titel": r["query"].removeprefix(H.PREFIX), "rapport": r["report"], "dato": r["created_at"], "kilder": [{"titel": x["title"], "url": x["url"], "udgivet": x["published"], "kontrolleret": (x["retrieved_at"] or "")[:10]} for x in r.get("source_list", [])]}


@router.post("/koer")
async def run_now(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Den samme gennemgang som hjerteslaget, men nu, og med en ugerapport til sidst."""
    _limit(user.id, "koer", 3, 600.0)
    p = await H.prefs(db, user.id)
    try:
        async with H._client() as c:
            new = await H.daily(db, await H._ctx(db, c), p)
    except Exception as e:  # noqa: BLE001
        await db.rollback()
        raise HTTPException(502, "PubMed svarer ikke lige nu. Prøv igen om lidt.") from e
    r = await H.make_report(db, user.id)
    t = datetime.now(timezone.utc).date().isoformat()
    await H.save_prefs(db, user.id, {"sidst_dag": t, "sidst_uge": t, "fejl": ""})
    return {"nye": new, **r}


@router.post("/noegle")
async def new_key(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    """Personlig adresse til målinger fra Genveje. Vises én gang; kun en hash gemmes. En ny gør den gamle ugyldig."""
    from app.services import webhooks
    s = webhooks.new_secret()
    await H.save_prefs(db, user.id, {"noegle": webhooks.digest(s)})
    return {"sti": f"/api/sundhed/ind/{user.id}/{s}"}


@router.delete("/noegle")
async def drop_key(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await H.save_prefs(db, user.id, {"noegle": ""})
    return {"ok": True}


@router.delete("/data")
async def wipe(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await H.wipe(db, user.id)


@public_router.post("/ind/{uid}/{secret}")
async def incoming(uid: int, secret: str, request: Request):
    """Målinger fra Apple Sundhed (Genveje) og andre apps. Kan kun skrive målinger, aldrig læse noget. 404 for alt, der ikke passer."""
    import hmac

    from app.core.ratelimit import DEFAULT_WINDOW
    from app.services import webhooks
    ip = request.client.host if request.client else "?"
    if DEFAULT_WINDOW.hit(f"sundhed-ind:{ip}", ((20, 60.0), (200, 3600.0))) > 0:
        raise HTTPException(429, "For mange kald – vent lidt")
    raw = await request.body()
    async with user_session(SessionLocal, uid) as db:
        u = await db.get(User, uid)
        want = ((u.preferences or {}).get("sundhed") or {}).get("noegle") if u and u.status == "active" else ""
        if not want or not hmac.compare_digest(want, webhooks.digest(secret)):
            raise HTTPException(404, "Findes ikke")
        if len(raw) > webhooks.MAX_PAYLOAD:
            raise HTTPException(413, "For meget data")
        try:
            payload = await request.json()
        except ValueError:
            raise HTTPException(400, "Send målingerne som JSON") from None
        rows = payload if isinstance(payload, list) else [payload]
        saved: list[str] = []
        for x in [r for r in rows if isinstance(r, dict)][:31]:
            saved += await H.receive(db, x)
        if saved:
            await H.save_prefs(db, uid, {"sidst_modtaget": datetime.now(timezone.utc).isoformat()})
    return {"gemt": saved}
