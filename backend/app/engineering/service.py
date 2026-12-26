"""Binder orkestratoren sammen med database, modelvalg, søgning og filer. Ingen regler her – de ligger i de rene moduler."""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import EngDiagnosis, EngFile, EngInvestigation, EngLog, EngObject, EngService
from app.engineering import agents, cadread, care, diagnose, identify, knowledge, media, pipeline, plate, safety, sourcing, store

log = logging.getLogger("jarvis.engineering")
DAILY_LIMIT = int(os.environ.get("ENGINEERING_DAILY_LIMIT", "40"))
LOCK_S = 130                       # længere end det længste trin; en død kørsel kan overtages derefter
MAX_RUNS = 8
IMAGES_PER_CALL = 4
FETCH_BYTES = 8_000_000            # servicemanualer er større end almindelige sider


def _now() -> datetime:
    return datetime.now(timezone.utc)


def plain(v):
    """Tilstanden som ren JSON (frisk kopi, så databasen ser ændringen)."""
    return json.loads(json.dumps(v, ensure_ascii=False, default=str))


async def ask(db: AsyncSession, messages: list[dict], agent: str, json_mode: bool = True) -> str:
    from app.services.assistant import make_llm
    llm, _ = make_llm(db, None, f"eng:{agent}")
    return await llm(messages, None, json_mode)


async def _see(db: AsyncSession, messages: list[dict], agent: str, max_tokens: int, wait: float = 7.0) -> str:
    """Billed-AI'en har et gratis loft pr. minut. Afviser den, ventes der kort, og så prøves der én gang til."""
    from app.tools.vision import see
    try:
        return (await see(db, messages, agent=agent, max_tokens=max_tokens, json_mode=True))[0]
    except RuntimeError:
        await asyncio.sleep(wait)
        return (await see(db, messages, agent=agent, max_tokens=max_tokens, json_mode=True))[0]


async def look(db: AsyncSession, images: list[bytes], question: str = "", transcript: str = "") -> list[str]:
    """Billeder → rå aflæsninger. Op til fire billeder pr. kald, så de kan ses i sammenhæng."""
    out, err = [], None
    for i in range(0, len(images), IMAGES_PER_CALL):
        content = [{"type": "text", "text": f"Brugerens spørgsmål: {question[:600] or '(intet)'}" + (f"\nTale fra videoen: {transcript[:1200]}" if transcript else "")}]
        content += [{"type": "image_url", "image_url": {"url": media.data_url(await asyncio.to_thread(media.fit, b))}} for b in images[i:i + IMAGES_PER_CALL]]
        try:
            out.append(await _see(db, [{"role": "system", "content": identify.VISION_PROMPT}, {"role": "user", "content": content}], "eng:vision", 3000))
        except RuntimeError as e:
            err = e
    if not out and err:
        raise err
    return out


async def read_plates(db: AsyncSession, crops: list[bytes]) -> list[str]:
    """Hvert udklippet typeskilt for sig. Ét, der ikke kan læses, stopper ikke de andre."""
    out, err = [], None
    for b in crops:
        content = [{"type": "text", "text": "Læs skiltet."}, {"type": "image_url", "image_url": {"url": media.data_url(b)}}]
        try:
            out.append(await _see(db, [{"role": "system", "content": plate.PROMPT}, {"role": "user", "content": content}], "eng:plate", 1200))
        except RuntimeError as e:
            err = e
    if not out and err:
        raise err
    return out


async def research(db: AsyncSession, queries: list[dict], ident: dict, seconds: float) -> dict:
    """Søger parallelt, fjerner dubletter, vurderer kilderne og læser de bedste originaler. Blokerede og lukkede sider springes over."""
    import httpx

    from app.api.routes.intel import _keys
    from app.intel import orchestrator as O
    from app.intel import plan as PL
    from app.intel import providers as P
    from app.intel import research as R
    from app.intel import store as intel
    from app.intel import verify
    from app.intel.sources import dedupe
    from app.db.tenant import tenant_of
    t0 = time.monotonic()
    left = lambda: seconds - (time.monotonic() - t0)  # noqa: E731
    keys, pr = await _keys(db), await intel.prefs(db, tenant_of(db))
    depth = O.Depth("teknik", "Teknik", 4, 7, 14, 6, 0, False, int(seconds))
    gate, resting, rows, status = asyncio.Semaphore(2), set(), [], []

    async def quiet(_):
        return None
    async with httpx.AsyncClient(timeout=18, headers={"User-Agent": P.UA}) as c:
        async def one(q):
            async with gate:
                if left() < 8:
                    return
                r = await O.search(q["query"], depth, categories=["web", "knowledge"], keys=keys, disabled=set(pr.get("disabled") or []), user_block=pr.get("blocked_domains"),
                                   user_allow=pr.get("allowed_domains"), client=c, timeout_s=min(14.0, max(5.0, left() - 5)), resting=resting)
                status.extend({**p, "search": q["label"]} for p in r["providers"])
                rows.extend({**x, "found_by": q["query"], "found_for": q["label"]} for x in r["results"])
        await asyncio.gather(*(one(q) for q in queries))
        found = dedupe(rows)
        verify.assess(found)
        found = sourcing.order(sourcing.label(found, ident))[:14]
        readable = [s for s in found if s["doc_type"] not in ("video", "cad")]
        if readable and left() > 8:
            words = f"{ident.get('model', '')} {ident.get('type', '')} component part function fault error code repair specification"
            await R.fetch_best(readable, 6, PL.basic(words), lambda: left() - 2, quiet, max_bytes=FETCH_BYTES)
            verify.assess(found)
    notes = []
    if status and not any(p["ok"] for p in status):
        notes.append("Ingen af søgetjenesterne svarede. Prøv igen om lidt.")
    return {"sources": found, "providers": status, "notes": notes}


def file_source(f: EngFile) -> dict:
    """Brugerens egen fil som kilde. Mærkes 'user': Jarvis kan ikke vide, om den kommer fra fabrikanten."""
    info = f.info or {}
    text = cadread.as_source(info) if f.kind == "cad" else info.get("text", "")
    s = {"file_id": f.id, "title": f.name, "url": "", "snippet": text[:400], "content": text, "origin": "user", "site": "", "published": "", "retrieved_at": f.created_at.isoformat() if f.created_at else "",
         "exact_model": True, "relevance": 1.0, "confidence": 0.6}
    return {**s, "doc_type": "cad" if f.kind == "cad" else sourcing.doc_type(s), "doc_version": sourcing.doc_version(s)}


# ---------------------------------------------------------------- undersøgelser
async def runs_today(db: AsyncSession) -> int:
    start = _now().replace(hour=0, minute=0, second=0, microsecond=0)
    return int(await db.scalar(select(func.coalesce(func.sum(EngInvestigation.runs), 0)).where(EngInvestigation.updated_at >= start)) or 0)


async def add_files(db: AsyncSession, inv: EngInvestigation, images: list[str], files: list[dict]) -> tuple[list[int], list[int]]:
    """Kontrollerer og gemmer. Kaster ValueError med en besked, brugeren kan forstå."""
    st = inv.state or {}
    if len(st.get("images", [])) + len(images) > media.MAX_IMAGES:
        raise ValueError(f"Højst {media.MAX_IMAGES} billeder pr. undersøgelse")
    rows = []
    for i, u in enumerate(images):
        jpeg = await asyncio.to_thread(media.clean_image, media.decode(u, media.MAX_IMAGE))
        rows.append(EngFile(investigation_id=inv.id, kind="image", name=f"billede-{i + 1}.jpg", size=len(jpeg), data=jpeg, thumb=await asyncio.to_thread(media.thumb, jpeg), info={}))
    for f in files:
        rows.append(await read_file(inv.id, str(f.get("name") or "fil"), media.decode(str(f.get("data") or ""), cadread.MAX_BYTES)))
    if rows and await store.user_bytes(db) + sum(r.size for r in rows) > store.USER_BYTES:
        raise ValueError("Du har brugt al pladsen til billeder og filer. Slet gamle undersøgelser først.")
    db.add_all(rows)
    await db.flush()
    return [r.id for r in rows if r.kind == "image"], [r.id for r in rows if r.kind != "image"]


async def read_file(inv_id: int, name: str, data: bytes) -> EngFile:
    if cadread.ext(name) in cadread.FORMATS:
        info = await asyncio.to_thread(cadread.read, data, name)
        return EngFile(investigation_id=inv_id, kind="cad", name=name[-160:], size=len(data), data=data, info=info)
    if cadread.ext(name) not in ("pdf", "docx", "txt", "md", "csv", "xlsx"):
        raise ValueError("Filtypen kan ikke læses. Brug PDF, Word, tekst, STEP, STL, OBJ, DXF, IFC eller FreeCAD.")
    from app.documents.parsers import parse_bytes
    try:
        text = await asyncio.to_thread(parse_bytes, data, "", name)
    except Exception as e:  # noqa: BLE001 – mange biblioteker, mange slags fejl
        raise ValueError(f"{name} kunne ikke læses") from e
    text = text.replace("\x00", "")
    if len(text.strip()) < 20:
        raise ValueError(f"{name} indeholder ingen læsbar tekst. Er det en scanning, så send siderne som billeder.")
    return EngFile(investigation_id=inv_id, kind="document", name=name[-160:], size=len(data), data=data, info={"text": text[:120000], "chars": len(text)})


async def create(db: AsyncSession, *, question: str, images: list[str], files: list[dict], codes: list[str], user: dict, mode: str, transcript: str, object_id: int | None = None) -> EngInvestigation:
    if object_id is not None:
        o = await db.get(EngObject, object_id)
        if not o:
            raise LookupError("Tingen findes ikke")
        user = {"manufacturer": o.manufacturer, "model": o.model, "type": o.object_type, **{k: v for k, v in user.items() if v}}
    inv = EngInvestigation(question=question[:2000], status="queued", object_id=object_id, state={}, title=(question or "Ny undersøgelse")[:120])
    db.add(inv)
    await db.flush()
    imgs, docs = await add_files(db, inv, images, files)
    inv.state = pipeline.new_state(question=question, images=imgs, files=docs, codes=codes, user=user, mode=mode, transcript=transcript)
    await db.commit()
    await db.refresh(inv)
    return inv


async def add_input(db: AsyncSession, inv: EngInvestigation, *, images: list[str], files: list[dict], codes: list[str], user: dict, question: str) -> None:
    """Flere billeder eller oplysninger: kun de trin, der afhænger af det nye, køres igen."""
    imgs, docs = await add_files(db, inv, images, files)
    st = plain(inv.state)
    st["images"] += imgs
    st["files"] += docs
    st["codes"] = list(dict.fromkeys([*st["codes"], *codes]))[:5]
    st["user"].update({k: str(v)[:120] for k, v in user.items() if v})
    if question:
        st["question"] = f"{st['question']}\n{question}".strip()[:2000]
    pipeline.reset_from(st, "vision" if imgs else "identify")
    inv.state, inv.status = st, "queued"
    await db.commit()


async def claim(db: AsyncSession, inv_id: int) -> bool:
    """Kun én kørsel ad gangen, også når to enheder trykker samtidig."""
    now = _now()
    r = await db.execute(update(EngInvestigation).where(EngInvestigation.id == inv_id, or_(EngInvestigation.locked_until.is_(None), EngInvestigation.locked_until < now))
                         .values(locked_until=now + timedelta(seconds=LOCK_S), status="running", runs=EngInvestigation.runs + 1).execution_options(synchronize_session=False))
    await db.commit()
    return bool(r.rowcount)


def deps(db: AsyncSession, inv_id: int, state: dict) -> pipeline.Deps:
    async def see(ids):
        rows = (await db.scalars(select(EngFile).where(EngFile.id.in_(ids), EngFile.kind == "image").order_by(EngFile.id))).all()
        return await look(db, [r.data for r in rows], state["question"], state["transcript"])

    async def documents(ids):
        return [file_source(f) for f in (await db.scalars(select(EngFile).where(EngFile.id.in_(ids)).order_by(EngFile.id))).all()]

    async def recall(ident):
        inv = await db.get(EngInvestigation, inv_id)
        return await store.recall(db, ident, inv.object_id)

    async def keep(st):
        inv = await db.get(EngInvestigation, inv_id)
        return await store.save_investigation(db, inv, st)

    async def save(st, status):
        values = {"state": plain(st), "status": status, "locked_until": _now() + timedelta(seconds=LOCK_S) if status == "running" else None}
        await db.execute(update(EngInvestigation).where(EngInvestigation.id == inv_id, or_(EngInvestigation.status != "cancelled", status == "cancelled"))
                         .values(**values).execution_options(synchronize_session=False))
        await db.commit()

    async def cancelled():
        return await db.scalar(select(EngInvestigation.status).where(EngInvestigation.id == inv_id)) in ("cancelled", None)

    async def find(qs, ident, seconds):
        return await research(db, qs, ident, seconds)

    async def zoom(found):
        rows = {r.id: r.data for r in (await db.scalars(select(EngFile).where(EngFile.id.in_([x["id"] for x in found]), EngFile.kind == "image"))).all()}
        crops = [await asyncio.to_thread(plate.crop, rows[x["id"]], x["box"]) for x in found if x["id"] in rows]
        return await read_plates(db, crops)

    async def think(messages, agent):
        # egen session: to agenter kan tænke samtidig, og en databasesession tåler kun én ad gangen
        from app.db.session import SessionLocal
        from app.db.tenant import tenant_of, user_session
        async with user_session(SessionLocal, tenant_of(db)) as own:
            if "mode" in db.info:
                own.info["mode"] = db.info["mode"]
            return await ask(own, messages, agent)
    return pipeline.Deps(see=see, ask=think, research=find, recall=recall, documents=documents, store=keep, save=save, cancelled=cancelled, zoom=zoom)


async def run(db: AsyncSession, inv: EngInvestigation, budget_s: float = 230.0) -> str:
    state = plain(inv.state)
    try:
        status = await pipeline.run(state, deps(db, inv.id, state), budget_s)
        if status == "done":
            await slim(db, state["images"])
        return status
    except Exception:
        log.exception("Undersøgelse %s stoppede", inv.id)
        await db.rollback()
        await db.execute(update(EngInvestigation).where(EngInvestigation.id == inv.id).values(status="failed", locked_until=None).execution_options(synchronize_session=False))
        await db.commit()
        return "failed"


async def slim(db: AsyncSession, ids: list[int]) -> None:
    """Skiltet er læst: gem billederne i almindelig størrelse, så de ikke fylder databasen."""
    for i in ids:
        f = await db.get(EngFile, i)
        if f and f.data:
            small = await asyncio.to_thread(media.fit, f.data)
            if len(small) < len(f.data):
                f.data, f.size = small, len(small)
    await db.commit()


async def resume_one(session_factory, budget_s: float = 55.0) -> int | None:
    """Hjerteslaget: gør en undersøgelse færdig, som blev afbrudt (fx fordi telefonen gik på lås)."""
    from app.db.tenant import system_session, user_session
    async with system_session(session_factory) as s:
        row = (await s.execute(select(EngInvestigation.id, EngInvestigation.user_id).where(
            EngInvestigation.status.in_(("queued", "paused", "running")), EngInvestigation.runs < MAX_RUNS, EngInvestigation.updated_at < _now() - timedelta(minutes=3),
            EngInvestigation.updated_at > _now() - timedelta(days=2),
            or_(EngInvestigation.locked_until.is_(None), EngInvestigation.locked_until < _now())).order_by(EngInvestigation.updated_at).limit(1))).first()
    if not row:
        return None
    async with user_session(session_factory, row.user_id) as db:
        if not await claim(db, row.id):
            return None
        inv = await db.get(EngInvestigation, row.id)
        await run(db, inv, budget_s)
    return row.id


def investigation_out(inv: EngInvestigation, files: list[EngFile]) -> dict:
    st = pipeline.public({**pipeline.new_state(), **(inv.state or {})})
    return {**store.investigation_row(inv), **st, "question": inv.state.get("question", inv.question), "status": inv.status,
            "files": [{"id": f.id, "kind": f.kind, "name": f.name, "size": f.size, **({"cad": f.info} if f.kind == "cad" else {})} for f in files]}


# ---------------------------------------------------------------- fejlfinding, plan og spørgsmål om noget, Jarvis kender
async def _context(db: AsyncSession, o: EngObject) -> tuple[dict, dict, list[str]]:
    ident = {"name": o.name, "type": o.object_type, "manufacturer": o.manufacturer, "model": o.model, "domain": o.domain, "confidence": o.confidence,
             "status_label": identify.STATUS_LABEL.get(o.id_status, "Usikker"), "damage": []}
    known = await store.recall(db, ident, o.id)
    logs = (await db.scalars(select(EngLog).where(EngLog.object_id == o.id).order_by(EngLog.day.desc(), EngLog.id.desc()).limit(12))).all()
    mine = [care.sound_text(x.data, x.day) if x.kind == "sound" else f"Logbog {x.day}: {x.text[:300]}" for x in logs if x.kind == "sound" or x.text]
    return ident, known, mine + [knowledge.fact_line(f, f["component"]) for f in known["facts"]]


async def diagnose_object(db: AsyncSession, object_id: int, symptom: str) -> EngDiagnosis:
    o = await db.get(EngObject, object_id)
    if not o:
        raise LookupError("Tingen findes ikke")
    ident, known, lines = await _context(db, o)
    risks = safety.risks_for(o.object_type, o.name, symptom)
    src, hist = known["sources"], known["history"]
    got = None
    for budget in (24000, 8000):
        got = diagnose.parse_diagnosis(await ask(db, diagnose.diagnose_messages(ident, symptom, pipeline.sources_text(src, ident, budget), lines, hist), "repair"), src, hist, risks)
        if got:
            break
    if not got:
        raise RuntimeError("AI'en gav ikke et brugbart svar. Prøv igen om lidt.")
    d = EngDiagnosis(object_id=o.id, symptom=symptom, result=got)
    db.add(d)
    await db.commit()
    await db.refresh(d)
    return d


async def repair_plan(db: AsyncSession, diagnosis_id: int, index: int) -> EngDiagnosis:
    d = await db.get(EngDiagnosis, diagnosis_id)
    if not d or not 0 <= index < len((d.result or {}).get("causes", [])):
        raise LookupError("Fejlen findes ikke")
    o, cause = await db.get(EngObject, d.object_id), d.result["causes"][index]
    ident, known, lines = await _context(db, o)
    src = known["sources"]
    plan = None
    for budget in (24000, 8000):
        plan = diagnose.parse_plan(await ask(db, diagnose.plan_messages(ident, d.symptom, cause, pipeline.sources_text(src, ident, budget), lines), "repair"), ident, d.symptom, cause, src)
        if plan:
            break
    if not plan:
        raise RuntimeError("AI'en gav ikke en brugbar plan. Prøv igen om lidt.")
    d.plan = {**plan, "cause_index": index}
    await db.commit()
    await db.refresh(d)
    return d


async def set_outcome(db: AsyncSession, diagnosis_id: int, index: int, outcome: str, note: str) -> EngDiagnosis:
    """Resultatet i virkeligheden. Det er den eneste vej til en bekræftet fejl, og det huskes til næste gang."""
    d = await db.get(EngDiagnosis, diagnosis_id)
    if not d:
        raise LookupError("Fejlen findes ikke")
    d.result = diagnose.set_outcome(d.result, index, outcome)
    cause = d.result["causes"][index]
    if outcome != "ruled_out":
        d.outcome, d.cause, d.note = outcome, cause["name"][:160], note[:2000]
    await db.commit()
    if outcome in ("confirmed", "solved"):
        comps = {c["name"].lower(): c["id"] for c in (await store.get_object(db, d.object_id))["components"]}
        await store.add_user_fact(db, d.object_id, comps.get(cause.get("component", "").lower()), "failure", cause["name"][:100],
                                  f"{cause['name']} gav symptomet «{d.symptom[:200]}»." + (" Løst." if outcome == "solved" else " Bekræftet ved kontrol.") + (f" {note[:600]}" if note else ""))
    await db.refresh(d)
    return d


async def answer(db: AsyncSession, object_id: int, component_id: int | None, question: str) -> dict:
    o = await db.get(EngObject, object_id)
    if not o:
        raise LookupError("Tingen findes ikke")
    comp = await store.get_component(db, component_id) if component_id else None
    if component_id and (not comp or comp["object"]["id"] != object_id):
        raise LookupError("Delen findes ikke")
    ident, known, ctx = await _context(db, o)
    facts = [f for rows in comp["profile"].values() for f in rows] if comp else []
    have = {f["id"] for f in facts}
    facts += [f for f in await store.search(db, question, object_id=object_id, limit=24) if f["id"] not in have]
    facts = facts[:40]
    lines = [knowledge.fact_line(f, f.get("component", "")) for f in facts]
    if known.get("system", {}).get("explanation"):
        lines.append(f"Virkemåde (AI-forklaring): {known['system']['explanation'][:1500]}")
    lines += [x for x in ctx if x.startswith(("Logbog ", "Lydmåling "))][:8]
    lines += [f"Tidligere sag: {h['symptom'][:200]} → {h['cause']} ({h['outcome']})" for h in known["history"][:5]]
    text = await ask(db, agents.ask_messages(ident, lines, question, comp["name"] if comp else ""), "knowledge", False)
    return {"answer": text.strip()[:6000], "facts": facts, "lines": lines, "safety": safety.describe(safety.risks_for(o.object_type, o.name, question))}


def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


# ---------------------------------------------------------------- vedligehold og logbog
def today():
    from zoneinfo import ZoneInfo

    from app.core.config import get_settings
    return _now().astimezone(ZoneInfo(get_settings().timezone)).date()


def service_out(s: EngService) -> dict:
    return {"id": s.id, "object_id": s.object_id, "title": s.title, "interval_days": s.interval_days, "last_done": s.last_done, "next_due": s.next_due, "how": s.how, "status": s.status,
            "status_label": knowledge.STATUS.get(s.status, ("",))[0], "evidence": s.evidence or [], "professional": s.professional, "due": care.state(care.day(s.next_due), today())}


def log_out(x: EngLog) -> dict:
    return {"id": x.id, "kind": x.kind, "day": x.day, "text": x.text, "cost": x.cost, "data": x.data or {}}


async def _obj(db: AsyncSession, oid: int) -> EngObject:
    o = await db.get(EngObject, oid)
    if not o:
        raise LookupError("Tingen findes ikke")
    return o


async def care_out(db: AsyncSession, oid: int) -> dict:
    o = await _obj(db, oid)
    items = (await db.scalars(select(EngService).where(EngService.object_id == oid).order_by(EngService.next_due))).all()
    logs = (await db.scalars(select(EngLog).where(EngLog.object_id == oid).order_by(EngLog.day.desc(), EngLog.id.desc()).limit(200))).all()
    return {"owned": o.owned or {}, "items": [service_out(s) for s in items], "log": [log_out(x) for x in logs], "cost": round(sum(x.cost or 0 for x in logs), 2)}


async def care_rows(db: AsyncSession) -> tuple[list[dict], list[dict]]:
    objs = {o.id: o for o in (await db.scalars(select(EngObject))).all()}
    items = (await db.scalars(select(EngService).order_by(EngService.next_due).limit(400))).all()
    name = lambda o: (o.owned or {}).get("nickname") or o.name  # noqa: E731
    return ([{**service_out(s), "object": name(objs[s.object_id])} for s in items if s.object_id in objs], [{"id": o.id, "name": name(o), "owned": o.owned or {}} for o in objs.values()])


async def set_owned(db: AsyncSession, oid: int, v: dict) -> dict:
    o = await _obj(db, oid)
    o.owned = care.clean_owned(v)
    await db.commit()
    return await care_out(db, oid)


async def set_dimensions(db: AsyncSession, oid: int, dims: dict) -> dict:
    """Dine egne mål, når dokumentationen ikke har dem. → tingens geometri."""
    from app.engineering import geometry
    o = await _obj(db, oid)
    geo = geometry.with_user((o.system or {}).get("geometry"), dims)
    o.system = {**(o.system or {}), "geometry": geo}
    await db.commit()
    return geo


async def add_service(db: AsyncSession, oid: int, title: str, interval: int, last: str = "", **extra) -> EngService:
    await _obj(db, oid)
    d = care.day(last)
    if last and d is None:
        raise ValueError("Datoen er ikke gyldig")
    s = EngService(object_id=oid, title=title[:120], interval_days=interval, last_done=d.isoformat() if d else "", next_due=care.next_due(d, interval, today()).isoformat(), **extra)
    db.add(s)
    await db.commit()
    return s


async def service_done(db: AsyncSession, sid: int, when: str, note: str, cost: float | None) -> int:
    s = await db.get(EngService, sid)
    if not s:
        raise LookupError("Opgaven findes ikke")
    d = care.day(when) if when else today()
    if d is None or d > today():
        raise ValueError("Datoen skal være i dag eller tidligere")
    if not s.last_done or d.isoformat() >= s.last_done:
        s.last_done, s.next_due = d.isoformat(), care.next_due(d, s.interval_days, today()).isoformat()
    db.add(EngLog(object_id=s.object_id, kind="service", day=d.isoformat(), text=f"{s.title}. {note}".strip().rstrip(".") + ".", cost=cost, data={"service_id": s.id}))
    await db.commit()
    return s.object_id


async def add_log(db: AsyncSession, oid: int, kind: str, when: str, text: str, cost: float | None, sound: dict | None) -> int:
    await _obj(db, oid)
    d = care.day(when) if when else today()
    if d is None:
        raise ValueError("Datoen er ikke gyldig")
    data = care.clean_sound(sound or {}) if kind == "sound" else {}
    if kind != "sound" and not text:
        raise ValueError("Skriv, hvad der er sket")
    x = EngLog(object_id=oid, kind=kind, day=d.isoformat(), text=text[:4000], cost=cost, data=data)
    db.add(x)
    await db.commit()
    return x.id


async def suggest_service(db: AsyncSession, oid: int) -> int:
    """Vedligeholdelsesplan fra manualen. Et forslag uden kilde mærkes som antagelse."""
    from app.memory.textsearch import similarity
    o = await _obj(db, oid)
    ident, known, _ = await _context(db, o)
    have = [s.title for s in (await db.scalars(select(EngService).where(EngService.object_id == oid))).all()]
    src = known["sources"]
    got = care.parse_suggest(await ask(db, care.suggest_messages(ident, pipeline.sources_text(src, ident, 20000), have), "service"), ident, src)
    if not got:
        raise RuntimeError("Jeg fandt ikke et brugbart forslag. Prøv igen, eller skriv opgaven selv.")
    n = 0
    for x in got:
        if any(similarity(x["title"], h) >= 0.75 for h in have):
            continue
        db.add(EngService(object_id=oid, last_done="", next_due=care.next_due(None, x["interval_days"], today()).isoformat(), **x))
        have.append(x["title"])
        n += 1
    await db.commit()
    return n
