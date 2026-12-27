"""Binder den personlige intelligens til databasen, mail og kalender, opgavemotoren og notifikationerne.

Alt kører som den bruger, dataene tilhører. En kilde, der ikke svarer, nævnes ved navn og lukker aldrig en anbefaling."""
from __future__ import annotations

import asyncio
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.db.models import (Approval, AssistantSkill, AssistantSkillVersion, AuditLog, Document, DocumentChunk, Job, Memory, Recommendation, SkillExecution, SyncDoc, User)
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session
from app.personal import attention as A
from app.personal import budget as B
from app.personal import cases as CS
from app.personal import context as C
from app.personal import deadlines as D
from app.personal import family as FA
from app.personal import finance as F
from app.personal import focus as FO
from app.personal import insights as I
from app.personal import learning as L
from app.personal import places as PLC
from app.personal import planner as PL
from app.personal import reports as R
from app.personal import skills as K
from app.personal import versions as V

log = logging.getLogger("jarvis.personal")
COLLECTIONS = ("tasks", "bills", "projects", "leads", "ansog", "business.customers", "business.employees", "business.jobs", "business.invoices", "business.quotes", "business.expenses", "hjem")
REFRESH_EVERY = timedelta(minutes=55)      # i baggrunden
REFRESH_MIN = timedelta(minutes=3)         # når appen beder om det
MAX_EVENT_RUNS = 5                         # højst så mange færdigheder startes pr. gennemgang
SOURCES = {"mail": "mail", "kalender": "kalender"}


class NotAllowed(Exception):
    """Handlingen passer ikke til reglerne eller tilstanden (vises for brugeren)."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def tz() -> ZoneInfo:
    return ZoneInfo(get_settings().timezone)


# ------------------------------------------------------------------ indstillinger
def settings_of(prefs: dict | None) -> dict:
    p = (prefs or {}).get("personal") or {}
    level = p.get("level")
    return {"level": level if level in K.LEVELS else 2, "quiet": A.quiet_of(prefs), "unlinked": list(p.get("unlinked") or []), "at": p.get("at"), "missing": list(p.get("missing") or []),
            "hours": {**PL.DEFAULT, **(p.get("hours") or {})}, "budget": B.clean_limits(p.get("budget")), "categories": dict(p.get("categories") or {}), "balance": p.get("balance"), "base": p.get("base"), "places": dict(p.get("places") or {}), "learn_from": p.get("learn_from"), "hidden": list(p.get("hidden") or [])}


async def patch_settings(db, uid: int, **kv) -> dict:
    """Skriver kun feltet "personal". Rækken låses, så en samtidig ændring af de andre indstillinger ikke går tabt."""
    u = await db.scalar(select(User).where(User.id == uid).with_for_update().execution_options(populate_existing=True))
    prefs = dict(u.preferences or {})
    prefs["personal"] = {**(prefs.get("personal") or {}), **kv}
    u.preferences = prefs
    await db.commit()
    return settings_of(prefs)


async def prefs_of(db, uid: int) -> dict:
    return dict((await db.scalar(select(User.preferences).where(User.id == uid))) or {})


# ------------------------------------------------------------------ kilder
async def load(db, uid: int, now: datetime, *, net: bool = True, mail: bool = True) -> dict:
    """→ {docs, mails, events, me, memories, jobs, approvals, ok, missing}. ok = de kilder, der svarede helt."""
    rows = (await db.scalars(select(SyncDoc).where(SyncDoc.collection.in_(COLLECTIONS)))).all()
    s: dict = {"docs": {r.collection: [x for x in (r.data or []) if isinstance(x, dict)] for r in rows}, "mails": [], "events": [], "me": [], "ok": {"app", "agenter", "faerdigheder", "dokumenter"}, "missing": []}
    from app.memory.scoring import is_assumption
    mem = (await db.scalars(select(Memory).where(Memory.status == "active", Memory.superseded_by.is_(None)).order_by(Memory.id.desc()).limit(200))).all()
    s["memories"] = [{"id": m.id, "content": m.content, "assumption": is_assumption(m.tags), "at": m.created_at.isoformat() if m.created_at else None}
                     for m in mem if m.kind != "plan" and not (m.expires_at and m.expires_at < now)]
    jobs = (await db.scalars(select(Job).where(Job.created_at > now - timedelta(days=32)).order_by(Job.id.desc()).limit(200))).all()
    s["jobs"] = [{"id": j.id, "goal": j.goal, "status": j.status, "error": j.error, "finished_at": j.finished_at.isoformat() if j.finished_at else None} for j in jobs]
    s["approvals"] = [{"id": a.id, "summary": a.summary, "tool": a.tool, "agent": a.agent, "created_at": a.created_at.isoformat()}
                      for a in (await db.scalars(select(Approval).where(Approval.status == "pending").limit(50))).all()]
    s["files"] = await _documents(db)
    s["deadlines"] = D.upcoming(s["files"], now.astimezone(tz()).date())
    s["family"] = FA.expand(s["docs"].get("hjem"), now.astimezone(tz()).date(), 14, tz())
    if net:
        from app.services import hub
        if mail:
            await _mails(db, uid, s)
        try:
            ag = await hub.agenda(db, uid, days=14)
            s["events"] = ag["events"]
            if ag.get("caldav_error") or any(c.get("error") for c in ag["calendars"]):
                raise ValueError("en kalender svarede ikke")
            s["ok"].add("kalender")
        except Exception as e:  # noqa: BLE001
            log.info("Kalender er ikke med for bruger %s: %s", uid, e)
            s["missing"].append(SOURCES["kalender"])
    s["events"] = [*s["events"], *[e for e in s["family"] if e["busy"]]]          # kører brugeren selv, er tiden optaget
    return s


async def _mails(db, uid: int, s: dict) -> None:
    from app.services import hub
    try:
        box = await hub.inbox(db, uid, limit=50)
        s["mails"], s["me"] = box["messages"], [a.get("account") for a in box["accounts"] if "@" in str(a.get("account") or "")]
        if any(a.get("error") for a in box["accounts"]):
            raise ValueError("en konto svarede ikke")
        s["ok"].add("mail")
    except Exception as e:  # noqa: BLE001 – en mailkonto, der ikke svarer, må ikke stoppe resten
        log.info("Mail er ikke med for bruger %s: %s", uid, e)
        s["missing"].append(SOURCES["mail"])


async def _documents(db) -> list[dict]:
    """De 80 nyeste dokumenter med tekst. Er teksten delt i stykker, bruges de første 40 af hvert."""
    docs = (await db.execute(select(Document.id, Document.filename, Document.text_preview, Document.sha256, Document.created_at).order_by(Document.id.desc()).limit(80))).all()
    parts: dict[int, list[str]] = {}
    if docs:
        for did, text in (await db.execute(select(DocumentChunk.document_id, DocumentChunk.content).where(DocumentChunk.document_id.in_([d.id for d in docs]), DocumentChunk.idx < 40).order_by(DocumentChunk.document_id, DocumentChunk.idx))).all():
            parts.setdefault(did, []).append(text)
    return [{"id": d.id, "sha": d.sha256, "at": d.created_at.date().isoformat() if d.created_at else None, "name": d.filename, "text": "\n".join(parts.get(d.id) or [d.text_preview or ""])} for d in docs]


async def _answers(db, uid: int, now: datetime, since: str | None) -> dict[str, dict]:
    """Brugerens svar de seneste 90 dage, talt op pr. slags (fra revisionssporet)."""
    start = max(now - timedelta(days=90), I.when(since, timezone.utc) or datetime.min.replace(tzinfo=timezone.utc))
    rows = (await db.execute(select(AuditLog.action, AuditLog.target).where(AuditLog.user_id == uid, AuditLog.actor == "user", AuditLog.action.like("recommendation.%"), AuditLog.ts >= start).order_by(AuditLog.id).limit(2000))).all()
    return L.tally([(a.split(".", 1)[1], t) for a, t in rows])


def graph_of(s: dict, unlinked=()) -> C.Graph:
    return C.build(s["docs"], mails=s["mails"], events=s["events"], memories=s["memories"], unlinked=unlinked)


# ------------------------------------------------------------------ anbefalinger
def rec_dict(r: Recommendation) -> dict:
    return {**(r.data or {}), "id": r.id, "key": r.key, "kind": r.kind, "source": r.source, "priority": r.priority, "status": r.status, "job_id": r.job_id,
            "snooze_until": r.snooze_until, "created_at": r.created_at, "notified_at": r.notified_at}


def _fill(row: Recommendation, r: dict, now: datetime) -> None:
    row.kind, row.source, row.priority, row.fingerprint, row.last_seen = r["kind"], r["source"], r["priority"], r["fingerprint"], now
    row.data = {k: v for k, v in r.items() if k not in ("key", "kind", "source", "priority", "fingerprint")}


async def _travel(db, uid: int, st: dict, events) -> dict:
    """Køretid til aftalernes steder. Kun hvis brugeren har skrevet, hvor han kører fra: først da slås adresser op hos en korttjeneste.
    Et sted slås op én gang og huskes. Et sted, der ikke findes, huskes også, så det ikke prøves igen og igen."""
    base = (st["base"] or {}).get("at")
    if not base:
        return {}
    from app.services import property as geo
    places, new = st["places"], {}
    want = {C.norm(x.get("location")): str(x.get("location")) for x in events or () if x.get("location") and not I.ONLINE.search(str(x["location"]))}
    for k, text in list(want.items()):
        if k in places or len(new) >= 4 or not re.search(r"[A-Za-zÆØÅæøå]{3}", text):     # højst fire opslag pr. gang
            continue
        try:
            r = await asyncio.wait_for(geo.geocode(text[:120]), 6)
            new[k] = [round(float(r["lat"]), 5), round(float(r["lon"]), 5)]
        except Exception as e:  # noqa: BLE001 – uden et svar bruges det faste skøn
            log.info("Stedet blev ikke fundet: %s", type(e).__name__)
            new[k] = None
    if new:
        places = {**places, **new}
        await patch_settings(db, uid, places=dict(list(places.items())[-150:]))
    st["places"] = places
    return {k: PLC.minutes(base, places[k]) for k in want if places.get(k)}


def _trip(st: dict):
    """→ funktion (sted, sted) → minutter, eller None når et af stederne er ukendt."""
    if not (st["base"] or {}).get("at"):
        return None
    pl = st["places"]
    return lambda a, b: PLC.minutes(pl[C.norm(a)], pl[C.norm(b)]) if pl.get(C.norm(a)) and pl.get(C.norm(b)) else None


async def set_base(db, uid: int, address: str) -> dict:
    """Hvor brugeren kører fra. Tom = slå køretider fra og glem alle steder."""
    if not address.strip():
        return await patch_settings(db, uid, base=None, places={})
    from app.services import property as geo
    try:
        r = await asyncio.wait_for(geo.geocode(address.strip()[:120]), 12)
        at = [round(float(r["lat"]), 5), round(float(r["lon"]), 5)]
    except Exception:  # noqa: BLE001
        raise ValueError("Jeg kunne ikke finde adressen. Skriv vej, nummer og by.") from None
    return await patch_settings(db, uid, base={"tekst": str(r.get("adresse") or address)[:160], "at": at})


async def refresh(db, uid: int, now: datetime | None = None, keep: dict | None = None) -> dict:
    """Én gennemgang: hent, find, sammenlign med sidst, start færdigheder. → {found, new, resolved, missing, skills}"""
    now = now or _now()
    prefs = await prefs_of(db, uid)
    st = settings_of(prefs)
    s = await load(db, uid, now)
    st["hours"]["travel"] = await _travel(db, uid, st, s["events"])
    if keep is not None:
        keep.update(s=s, st=st)
    await settle_runs(db, now)
    graph = graph_of(s, st["unlinked"])
    found = I.all_insights(s["docs"], hours=st["hours"], trip=_trip(st), balance=st["balance"], mails=s["mails"], events=s["events"], me=s["me"], jobs=s["jobs"], approvals=s["approvals"], deadlines=s["deadlines"], files=s["files"], graph=graph, now=now,
                           timezone_name=get_settings().timezone, frist=int(prefs.get("invoice_frist") or 8))
    found += await _skill_insights(db)
    started = await _run_events(db, s, st["level"], now)
    found += started["offers"]
    found, hidden = L.adjust(found, await _answers(db, uid, now, st["learn_from"]))
    found = CS.tag(found, graph)
    rows = {r.key: r for r in (await db.scalars(select(Recommendation))).all()}
    res = A.reconcile({k: {"status": r.status, "fingerprint": r.fingerprint, "source": r.source, "snooze_until": r.snooze_until, "last_seen": r.last_seen} for k, r in rows.items()},
                      found, s["ok"], now)
    by = {r["key"]: r for r in found}
    for r in res["new"]:
        row = Recommendation(key=r["key"], status="open")
        _fill(row, r, now)
        db.add(row)
    for r in res["changed"]:
        row = rows[r["key"]]
        louder = I.RANK[r["priority"]] < I.RANK.get(row.priority, 9)
        _fill(row, r, now)
        if row.status == "snoozed" and not louder:         # "senere" gælder stadig, medmindre det er blevet mere alvorligt
            continue
        row.status, row.notified_at, row.decided_at, row.job_id, row.snooze_until = "open", None, None, None, None
    for k in res["same"]:
        _fill(rows[k], by[k], now)
    for k in res["wake"]:
        _fill(rows[k], by[k], now)
        rows[k].status, rows[k].snooze_until = "open", None
    for k in res["resolved"]:
        rows[k].status, rows[k].last_seen = "resolved", now
    for k in res["purge"]:
        await db.delete(rows[k])
    try:
        await db.commit()
    except IntegrityError:                                 # to gennemgange på samme tid: den anden nåede det først
        await db.rollback()
        return {"found": len(found), "new": 0, "resolved": 0, "missing": s["missing"], "skills": started["ran"], "raced": True}
    await patch_settings(db, uid, at=now.isoformat(), missing=s["missing"], hidden=hidden)
    return {"found": len(found), "new": len(res["new"]), "resolved": len(res["resolved"]), "missing": s["missing"], "skills": started["ran"]}


async def listing(db, status: str = "open") -> list[dict]:
    q = select(Recommendation).order_by(Recommendation.id.desc()).limit(200)
    if status != "all":
        q = q.where(Recommendation.status == status)
    return sorted((rec_dict(r) for r in (await db.scalars(q)).all()), key=lambda r: (I.RANK.get(r["priority"], 9), -r["id"]))


async def _new_job(db, agent: str, goal: str, *, note: str, cap: str, tainted: bool, tools: list[str] | None = None) -> Job:
    """En opgave i den eksisterende opgavemotor. cap, tainted og tools er grænser, som motoren håndhæver (orchestration/service.py)."""
    from app.agents.definitions import AGENTS
    from app.orchestration import service as jobs
    from app.services.assistant import load_policy
    if agent not in AGENTS or agent.startswith("mk_"):
        raise NotAllowed("Den agent findes ikke")
    lim = await jobs.limits_for(db, agent)
    if not lim.enabled or agent in (await load_policy(db)).disabled_agents:
        raise NotAllowed(f"{AGENTS[agent].name} er slået fra under Agenter")
    entry = {"at": _now().isoformat(), "to": "queued", "note": note, "cap": cap, "tainted": tainted, **({"tools": tools} if tools is not None else {})}
    j = Job(goal=goal[:8000], agent=agent, timeout_s=lim.timeout_s, max_attempts=lim.max_attempts, qa=lim.qa and tools is None, steps=[], log=[entry], pending_approvals=[], guidance=[], guidance_applied=0)
    db.add(j)
    await db.flush()
    return j


async def decide(db, uid: int, rid: int, what: str, *, days: int = 1, note: str = "", agent: str = "") -> dict:
    """Brugerens svar. accept = sæt det foreslåede i gang, reject = nej tak, snooze = senere, done = klaret, open = fortryd."""
    row = await db.scalar(select(Recommendation).where(Recommendation.id == rid).with_for_update())
    if not row:
        raise LookupError("Anbefalingen findes ikke længere")
    now, act = _now(), (row.data or {}).get("action") or {}
    if what == "accept":
        if row.status == "accepted" and row.job_id:        # to tryk giver ikke to opgaver
            return rec_dict(row)
        if act.get("type") == "job":
            level = settings_of(await prefs_of(db, uid))["level"]
            if level == 0:
                raise NotAllowed("Jarvis må kun se og fortælle. Vælg “Forberede” under Autonomi, hvis han skal lave udkast.")
            from app.core.injection import wrap_untrusted
            facts = "\n".join([str(row.data.get("title")), str(row.data.get("found")), *[f"- {e.get('label')}" for e in row.data.get("evidence") or []]])
            goal = f"{act['goal']}\n\nData:\n" + (wrap_untrusted(facts, "mail og kalender")[0] if row.data.get("untrusted") else facts)
            if note.strip():
                goal += f"\n\nBrugeren tilføjer: {note.strip()[:1000]}"
            j = await _new_job(db, agent or act.get("agent") or "assistant", goal, note=f"uddelegeret af Stabschefen (anbefaling {row.id})", cap=K.cap_for(level), tainted=bool(row.data.get("untrusted")))
            row.job_id = j.id
        elif act.get("type") == "skill":
            row.job_id = (await _start_offer(db, uid, int(act["execution"]))).id
        row.status = "accepted"
    elif what == "reject":
        row.status = "rejected"
        if act.get("type") == "skill":
            ex = await db.get(SkillExecution, int(act["execution"]))
            if ex and ex.status == "offered":
                ex.status, ex.finished_at = "skipped", now
    elif what == "snooze":
        row.status, row.snooze_until = "snoozed", now + timedelta(days=max(1, min(days, 60)))
    elif what == "done":
        row.status = "done"
    elif what == "open":
        if row.job_id:
            raise NotAllowed("Opgaven er allerede sat i gang. Stop den under Live.")
        row.status, row.snooze_until = "open", None
    else:
        raise NotAllowed("Ukendt svar")
    row.decided_at = now if what != "open" else None
    from app.services.audit import audit
    await audit(db, "user", f"recommendation.{what}", target=row.key, decision=row.status, details={"job_id": row.job_id}, commit=False)
    await db.commit()
    return rec_dict(row)


async def decide_many(db, uid: int, ids: list[int]) -> dict:
    """"Gør det hele klar": ét ja til flere forberedelser. Kun det, der laver et udkast eller en undersøgelse. Færdigheder og sider kræver deres eget tryk."""
    jobs, skipped = [], []
    for rid in list(dict.fromkeys(ids))[:8]:
        row = await db.get(Recommendation, rid)
        if not row or row.status != "open" or ((row.data or {}).get("action") or {}).get("type") != "job":
            skipped.append(rid)
            continue
        try:
            r = await decide(db, uid, rid, "accept")
            jobs.append({"id": rid, "job_id": r["job_id"]})
        except NotAllowed:
            if not jobs:                                   # niveauet tillader det ikke: sig det i stedet for at gøre ingenting
                raise
            skipped.append(rid)
    return {"jobs": jobs, "skipped": skipped}


async def solve_case(db, uid: int, ids: list[int], note: str = "") -> dict:
    """Løs en hel sag: de fund, der hører til samme kunde eller person, bliver til én opgave med ét samlet udkast."""
    rows = (await db.scalars(select(Recommendation).where(Recommendation.id.in_(ids[:8])).order_by(Recommendation.id).with_for_update())).all()
    rows = [r for r in rows if r.status == "open" and ((r.data or {}).get("action") or {}).get("type") == "job"]
    sag = {((r.data or {}).get("case") or {}).get("id") for r in rows}
    if len(rows) < 2 or len(sag) != 1 or None in sag:
        raise NotAllowed("Sagen har ændret sig. Gennemgå igen, og prøv så.")
    level = settings_of(await prefs_of(db, uid))["level"]
    if level == 0:
        raise NotAllowed("Jarvis må kun se og fortælle. Vælg “Forberede” under Regler, hvis han skal lave udkast.")
    from app.core.injection import wrap_untrusted
    facts = "\n".join(x for r in rows for x in (str(r.data.get("title")), str(r.data.get("found")), *[f"- {e.get('label')}" for e in r.data.get("evidence") or []]))
    dirty = any(r.data.get("untrusted") for r in rows)
    goal = f"{CS.goal(rows[0].data['case']['label'], [r.data['action']['goal'] for r in rows])}\n\nData:\n" + (wrap_untrusted(facts, "mail og kalender")[0] if dirty else facts)
    if note.strip():
        goal += f"\n\nBrugeren tilføjer: {note.strip()[:1000]}"
    j = await _new_job(db, "assistant", goal, note=f"samlet sag fra Stabschefen ({len(rows)} anbefalinger)", cap=K.cap_for(level), tainted=dirty)
    from app.services.audit import audit
    for r in rows:
        r.job_id, r.status, r.decided_at = j.id, "accepted", _now()
        await audit(db, "user", "recommendation.accept", target=r.key, decision="accepted", details={"job_id": j.id, "case": True}, commit=False)
    await db.commit()
    return {"job_id": j.id, "ids": [r.id for r in rows]}


# ------------------------------------------------------------------ plan
async def now_view(db, uid: int, minutes: int | None = None) -> dict:
    """Lige nu: dagen i to sætninger, det bedste næste skridt, og om de næste to uger går op."""
    now, st = _now(), settings_of(await prefs_of(db, uid))
    s = await load(db, uid, now, mail=False)
    st["hours"]["travel"] = await _travel(db, uid, st, s["events"])
    return await _now_of(db, s, st, now, minutes)


async def _now_of(db, s: dict, st: dict, now: datetime, minutes: int | None = None) -> dict:
    tasks = s["docs"].get("tasks") or []
    cap = PL.capacity(tasks, s["events"], now, tz(), hours=st["hours"])
    return {**FO.best(tasks, await listing(db), s["events"], now, tz(), minutes=minutes, hours=st["hours"]), "headline": FO.headline(cap, s["events"], now, tz()), "load": cap["days"][:7], "short": cap["short"],
            "fix": PL.rebalance(tasks, s["events"], now, tz(), hours=st["hours"]) if cap["short"] else None, "evening": _evening(now, st["hours"]),
            "missing": [m for m in s["missing"] if m == "kalender"]}


def _evening(now: datetime, h: dict) -> bool:
    """Er arbejdsdagen ved at være slut? Så giver det mening at lukke den."""
    local = now.astimezone(tz())
    end = datetime.combine(local.date(), PL._clock(h["to"], PL.DEFAULT["to"]), tz())
    return local >= end - timedelta(minutes=60)


async def close_day(db, uid: int) -> dict:
    now, st = _now(), settings_of(await prefs_of(db, uid))
    s = await load(db, uid, now, mail=False)
    st["hours"]["travel"] = await _travel(db, uid, st, s["events"])
    return {**PL.closing(s["docs"].get("tasks") or [], s["events"], now, tz(), st["hours"]), "missing": [m for m in s["missing"] if m == "kalender"]}


async def day_plan(db, uid: int, days: int = 1, minutes: dict | None = None, skip=()) -> dict:
    now, st = _now(), settings_of(await prefs_of(db, uid))
    s = await load(db, uid, now, mail=False)
    st["hours"]["travel"] = await _travel(db, uid, st, s["events"])
    p = PL.plan(s["docs"].get("tasks") or [], s["events"], now, tz(), days=days, hours=st["hours"], minutes=minutes, skip=skip)
    return {**p, "timeline": PL.timeline(s["docs"], [*s["events"], *[e for e in s["family"] if not e["busy"]]], now, tz(), deadlines=s["deadlines"]), "missing": [m for m in s["missing"] if m == "kalender"]}


async def commit_plan(db, uid: int, blocks: list[dict]) -> dict:
    """Læg de valgte blokke i kalenderen. Kalenderen læses igen først: rammer noget en aftale, der er kommet til, skrives der ikke noget."""
    from app.services import calendar as cal
    from app.services import hub
    now = _now()
    ag = await hub.agenda(db, uid, days=8)
    if ag.get("caldav_error") or any(c.get("error") for c in ag["calendars"]):
        raise NotAllowed("Kalenderen svarer ikke lige nu, så jeg kan ikke se, om der er plads. Prøv igen om lidt.")
    fam = (await db.scalar(select(SyncDoc.data).where(SyncDoc.collection == "hjem"))) or []
    ag["events"] = [*ag["events"], *[e for e in FA.expand(fam, now.astimezone(tz()).date(), 9, tz()) if e["busy"]]]
    want, seen = [], {(C.norm(e.get("title")), I.when(e.get("start"), tz())) for e in ag["events"]}
    for b in blocks[:20]:
        a, z = I.when(b["start"], tz()), I.when(b["end"], tz())
        if not a or not z or not timedelta(minutes=5) <= z - a <= timedelta(hours=16) or a < now - timedelta(minutes=30) or a > now + timedelta(days=8):
            raise ValueError("Tidspunktet passer ikke")
        if (C.norm(b["title"]), a) not in seen:            # allerede lagt ind: to tryk giver ikke to aftaler
            want.append({"title": b["title"], "start": a.isoformat(), "end": z.isoformat()})
    hit = PL.clashes(want, ag["events"], tz())
    if hit:
        raise NotAllowed(f"Kalenderen er ændret, og “{hit[0]}” passer ikke længere. Lav planen igen.")
    where = ""
    for b in want:
        a, z = I.when(b["start"], tz()), I.when(b["end"], tz())
        r = await hub.create_calendar_event(db, uid, title=b["title"], start=a, end=z, description="Lagt ind fra Jarvis' plan")
        if r is None:
            ev = await cal.create_event(db, b["title"], a, z, "Lagt ind fra Jarvis' plan", remind_minutes=None)
            r = {"calendar": ev.calendar if ev.calendar != "local" else "Jarvis' egen kalender"}
        where = r["calendar"]
    from app.services.audit import audit
    await audit(db, "user", "plan.commit", details={"blocks": len(want)})
    return {"added": len(want), "calendar": where}


# ------------------------------------------------------------------ færdigheder
def skill_tools() -> dict[str, dict]:
    """De værktøjer, en færdighed kan få: Stabschefens egne, uden dem der kan give arbejdet videre."""
    from app.agents.definitions import AGENTS
    from app.tools import builtin  # noqa: F401 – registrerer værktøjerne
    from app.tools.framework import registry
    return {n: {"text": registry.tools[n].description, "risk": int(registry.tools[n].risk)} for n in K.allowed(AGENTS["assistant"].tools) if n in registry.tools}


async def _definition(db, sk: AssistantSkill, version: int | None = None) -> dict:
    v = await db.scalar(select(AssistantSkillVersion).where(AssistantSkillVersion.skill_id == sk.id, AssistantSkillVersion.version == (version or sk.version)))
    return dict(v.definition) if v else {"trin": [], "naar": {"haendelse": "manuel"}, "vaerktoejer": [], "kontrol": [], "ud": ""}


async def _runs(db, skill_id: int, limit: int = 60) -> list[dict]:
    rows = (await db.scalars(select(SkillExecution).where(SkillExecution.skill_id == skill_id).order_by(SkillExecution.id.desc()).limit(limit))).all()
    return [{"id": r.id, "status": r.status, "test": r.test, "version": r.version, "reasons": r.reasons or [], "job_id": r.job_id, "created_at": r.created_at, "finished_at": r.finished_at} for r in rows]


async def skill_dict(db, sk: AssistantSkill, level: int, full: bool = False) -> dict:
    d, runs, tools = await _definition(db, sk), await _runs(db, sk.id), skill_tools()
    ok, why = K.may_auto(d, {k: v["risk"] for k, v in tools.items()}, level)
    out = {"id": sk.id, "navn": sk.name, "beskrivelse": sk.description, "status": sk.status, "version": sk.version, "auto": bool(sk.auto), "kan_auto": ok, "hvorfor_ikke_auto": why, "definition": d,
           "starter": K.trigger_text(d), "tal": K.stats(runs), "proevet": any(r["test"] and r["version"] == sk.version and r["status"] == "ok" for r in runs), "koersler": runs[:10 if full else 3]}
    if full:
        vs = (await db.scalars(select(AssistantSkillVersion).where(AssistantSkillVersion.skill_id == sk.id).order_by(AssistantSkillVersion.version.desc()))).all()
        out["versioner"] = [{"version": v.version, "note": v.note, "created_at": v.created_at, "definition": v.definition} for v in vs]
    return out


async def draft_skill(db, wish: str) -> dict:
    """AI'en foreslår, koden kontrollerer. Der gemmes ikke noget, før brugeren trykker Gem."""
    from app.services.assistant import make_llm
    tools = {k: v["text"] for k, v in skill_tools().items()}
    msgs, err = K.draft_prompt(wish, tools), ""
    llm = make_llm(db, None, "skills")[0]
    for _ in range(2):
        raw = await asyncio.wait_for(llm(msgs, "reasoning", True), 60)
        try:
            d = K.parse_draft(raw)
            return {"navn": K._txt(d.get("navn"), 80) or "Ny færdighed", "beskrivelse": K._txt(d.get("beskrivelse"), 300), "definition": K.clean(d, list(tools)), "mangler": K._txt(d.get("mangler"), 300)}
        except ValueError as e:
            err = str(e)
            msgs = [*msgs, {"role": "assistant", "content": str(raw)[:2000]}, {"role": "user", "content": f"Det kan ikke bruges: {err} Ret det, og svar KUN med JSON."}]
    raise ValueError(err)


async def save_skill(db, *, name: str, description: str, definition: dict, note: str = "", skill_id: int | None = None) -> AssistantSkill:
    """Ny færdighed eller ny version. En ændret færdighed er altid en kladde, til den er prøvet igen."""
    d = K.clean(definition, list(skill_tools()))
    if skill_id is None:
        if await db.scalar(select(func.count(AssistantSkill.id))) >= K.MAX_SKILLS:
            raise NotAllowed(f"Højst {K.MAX_SKILLS} færdigheder")
        sk = AssistantSkill(name=K._txt(name, 80) or "Ny færdighed", description=K._txt(description, 300), status="draft", version=1, auto=False)
        db.add(sk)
        await db.flush()
    else:
        sk = await _skill(db, skill_id, lock=True)
        sk.name, sk.description = K._txt(name, 80) or sk.name, K._txt(description, 300)
        if await _definition(db, sk) == d:
            await db.commit()
            return sk
        sk.version = int(await db.scalar(select(func.max(AssistantSkillVersion.version)).where(AssistantSkillVersion.skill_id == sk.id)) or 0) + 1
        sk.status, sk.auto, sk.activated_at = "draft", False, None
    db.add(AssistantSkillVersion(skill_id=sk.id, version=sk.version, definition=d, note=K._txt(note, 300)))
    await db.commit()
    return sk


async def _skill(db, sid: int, lock: bool = False) -> AssistantSkill:
    q = select(AssistantSkill).where(AssistantSkill.id == sid)
    sk = await db.scalar(q.with_for_update() if lock else q)
    if not sk:
        raise LookupError("Færdigheden findes ikke")
    return sk


async def _launch(db, sk: AssistantSkill, d: dict, ex: SkillExecution, event: dict | None, level: int) -> Job:
    if level == 0:
        raise NotAllowed("Jarvis må kun se og fortælle. Vælg et højere niveau under Autonomi først.")
    j = await _new_job(db, "assistant", K.goal(sk.name, ex.version, d, event, ex.test), note=f"uddelegeret af Stabschefen (færdighed {sk.id}, version {ex.version})",
                       cap="suggest" if ex.test else K.cap_for(level), tainted=bool(event), tools=d["vaerktoejer"])
    ex.job_id, ex.status = j.id, "running"
    return j


async def run_skill(db, uid: int, sid: int, *, test: bool = False, data: dict | None = None) -> dict:
    """Kør (eller prøv) færdigheden nu. En prøve kører, så alt, der gemmes eller sendes, venter på et ja."""
    sk = await _skill(db, sid, lock=True)
    if not test and sk.status not in ("active", "tested", "paused"):
        raise NotAllowed("Prøv den først. Så ved vi begge, at den virker.")
    d = await _definition(db, sk)
    ex = SkillExecution(skill_id=sk.id, version=sk.version, test=test, status="running", reasons=[], event={"type": d["naar"]["haendelse"], "data": data} if data else None)
    db.add(ex)
    await db.flush()
    j = await _launch(db, sk, d, ex, ex.event, settings_of(await prefs_of(db, uid))["level"])
    await db.commit()
    return {"execution": ex.id, "job_id": j.id}


async def set_skill(db, uid: int, sid: int, *, status: str | None = None, auto: bool | None = None, version: int | None = None) -> AssistantSkill:
    sk = await _skill(db, sid, lock=True)
    if version is not None and version != sk.version:       # tilbage til en ældre version: den er prøvet før, men skal stadig slås til
        if not await db.scalar(select(AssistantSkillVersion.id).where(AssistantSkillVersion.skill_id == sk.id, AssistantSkillVersion.version == version)):
            raise LookupError("Den version findes ikke")
        sk.version, sk.auto, sk.activated_at = version, False, None
        sk.status = "tested" if await _tested(db, sk) else "draft"
    if status == "active":
        if not await _tested(db, sk):
            raise NotAllowed("Den her version er ikke prøvet endnu. Tryk Prøv først.")
        sk.status, sk.activated_at = "active", _now()
    elif status == "paused":
        sk.status, sk.auto = "paused", False
    if auto is not None:
        if auto:
            ok, why = K.may_auto(await _definition(db, sk), {k: v["risk"] for k, v in skill_tools().items()}, settings_of(await prefs_of(db, uid))["level"])
            if not ok or sk.status != "active":
                raise NotAllowed(why or "Slå den til først")
        sk.auto = auto
    await db.commit()
    return sk


async def _tested(db, sk: AssistantSkill) -> bool:
    return bool(await db.scalar(select(SkillExecution.id).where(SkillExecution.skill_id == sk.id, SkillExecution.version == sk.version, SkillExecution.test.is_(True), SkillExecution.status == "ok").limit(1)))


async def settle_runs(db, now: datetime | None = None) -> int:
    """Kontrollér de kørsler, hvis opgave er færdig. En kørsel tæller først som lykkedes, når kontrollen er bestået."""
    from app.orchestration import states as S
    n = 0
    for ex in (await db.scalars(select(SkillExecution).where(SkillExecution.status == "running").limit(100))).all():
        j = await db.get(Job, ex.job_id) if ex.job_id else None
        sk = await db.get(AssistantSkill, ex.skill_id)
        if not j:
            ok, why = False, ["Opgaven findes ikke længere"]
        else:
            ok, why = K.judge(await _definition(db, sk, ex.version), {"status": j.status, "terminal": j.status in S.TERMINAL, "result": j.result, "error": j.error, "steps": j.steps}, ex.test)
        if ok is None:
            continue
        ex.status, ex.reasons, ex.finished_at = "ok" if ok else "failed", why, now or _now()
        if ex.test and ok and sk.status == "draft" and sk.version == ex.version:
            sk.status = "tested"
        n += 1
    if n:
        await db.commit()
    return n


async def _skill_insights(db) -> list[dict]:
    """En færdighed, der tit fejler, bliver til et forslag om at rette den. Den retter aldrig sig selv."""
    out = []
    for sk in (await db.scalars(select(AssistantSkill).where(AssistantSkill.status == "active"))).all():
        bad = K.needs_work(await _runs(db, sk.id), sk.version)
        if bad:
            out.append(I.rec("faerdighed_fejler", str(sk.id), f"Færdigheden “{sk.name}” fejler tit", area=I.RISK, priority=I.IMPORTANT, source="faerdigheder", found="; ".join(bad)[:300],
                             why="Mindst hver tredje kørsel er ikke lykkedes.", advice="Ret trinene eller kontrollen, og prøv den igen.", benefit="Den bliver til at stole på.",
                             evidence=[I.ev(x, "Kørsler", f"faerdighed:{sk.id}") for x in bad], action=I.go("stab", "Ret den"), stamp=f"{sk.version}|{'|'.join(bad)}"))
    return out


def _after(at, since: datetime) -> bool:
    if isinstance(at, (int, float)):
        return at / 1000 > since.timestamp()
    d = I.when(at, timezone.utc)
    return d is not None and d >= since


async def _run_events(db, s: dict, level: int, now: datetime) -> dict:
    """Mails, regninger og aftaler, der passer til en færdighed. Er den sat til at køre selv, startes den. Ellers bliver det et forslag."""
    out: dict = {"ran": 0, "offers": []}
    active = (await db.scalars(select(AssistantSkill).where(AssistantSkill.status == "active"))).all()
    if active and level > 0:
        soon = [e for e in s["events"] if e.get("source") != "familie" and (d := I.when(e.get("start"), tz())) and now < d <= now + timedelta(hours=24)]
        evs = K.events_from(mails=s["mails"], bills=s["docs"].get("bills") or [], events=soon, now_iso=now.isoformat())
        risks, started = {k: v["risk"] for k, v in skill_tools().items()}, 0
        for sk in active:
            d = await _definition(db, sk)
            seen = set((await db.scalars(select(SkillExecution.event_key).where(SkillExecution.skill_id == sk.id, SkillExecution.event_key.is_not(None)))).all())
            for e in evs:
                key = e["key"][:200]
                if started >= MAX_EVENT_RUNS or key in seen or not K.matches(d, e) or not _after(e["at"], sk.activated_at or now):
                    continue
                seen.add(key)
                started += 1
                ex = SkillExecution(skill_id=sk.id, version=sk.version, event_key=key, event={"type": e["type"], "data": e["data"]}, test=False, status="offered", reasons=[])
                try:                                       # en samtidig gennemgang kan have taget den samme hændelse
                    async with db.begin_nested():
                        db.add(ex)
                except IntegrityError:
                    continue
                if sk.auto and K.may_auto(d, risks, level)[0]:
                    try:
                        await _launch(db, sk, d, ex, ex.event, level)
                        out["ran"] += 1
                    except NotAllowed as err:
                        ex.status, ex.reasons = "failed", [str(err)]
    for ex, sk in (await db.execute(select(SkillExecution, AssistantSkill).join(AssistantSkill, AssistantSkill.id == SkillExecution.skill_id).where(SkillExecution.status == "offered").limit(20))).all():
        data = (ex.event or {}).get("data") or {}
        what = next((str(data[k]) for k in ("emne", "kreditor", "titel") if data.get(k)), "hændelsen")[:90]
        out["offers"].append(I.rec("faerdighed_klar", str(ex.id), f"Kør “{sk.name}” på “{what}”?", area=I.DUTY, priority=I.IMPORTANT, source="faerdigheder", untrusted=True, found=f"Der er sket noget, som passer til færdigheden: {what}.",
                                   why=f"Du har lært Jarvis at gøre det: {sk.description or sk.name}.", advice="Sig ja, så udfører Jarvis trinene.", benefit="Du slipper for at gøre det i hånden.",
                                   evidence=[I.ev(what, {"mail": "Mail", "regning": "Regninger", "aftale": "Kalender"}.get((ex.event or {}).get("type"), "Hændelse"), ex.event_key or "", C.EXTERNAL)],
                                   action={"type": "skill", "execution": ex.id, "label": "Kør den"}, stamp=str(ex.id)))
    return out


async def _start_offer(db, uid: int, execution: int) -> Job:
    ex = await db.scalar(select(SkillExecution).where(SkillExecution.id == execution).with_for_update())
    if not ex or ex.status != "offered":
        raise NotAllowed("Den er allerede kørt eller sprunget over")
    sk = await _skill(db, ex.skill_id)
    return await _launch(db, sk, await _definition(db, sk, ex.version), ex, ex.event, settings_of(await prefs_of(db, uid))["level"])


# ------------------------------------------------------------------ overblik, kontekst og rapporter
async def overview(db, uid: int) -> dict:
    """Alt til Stabschefens side og kort: hvad er fundet, hvad arbejder han på, hvad er klaret."""
    now = _now()
    st = settings_of(await prefs_of(db, uid))
    await settle_runs(db, now)
    recs = await listing(db)
    from app.orchestration import states as S
    jobs = (await db.scalars(select(Job).where((Job.status.not_in(tuple(S.TERMINAL))) | (Job.finished_at > now - timedelta(hours=24))).order_by(Job.id.desc()).limit(30))).all()
    def row(j: Job) -> dict:
        steps = [x for x in j.steps or [] if isinstance(x, dict) and x.get("task")] if j.agent == "plan" else []
        return {"id": j.id, "answer": " ".join(str(j.result or "").split())[:400] if j.status == S.SUCCEEDED else "", "goal": _title(j.goal), "agent": j.agent, "status": j.status, "finished_at": j.finished_at, "steps": len(steps), "steps_done": sum(1 for x in steps if x.get("status") in ("done", "succeeded", "skipped", "replaced"))}
    return {"recommendations": recs, "cases": CS.group(recs, I.RANK), "working": [row(j) for j in jobs if j.status not in S.TERMINAL], "done": [row(j) for j in jobs if j.status == S.SUCCEEDED], "level": st["level"],
            "levels": [{"id": k, "navn": v[0], "tekst": v[1]} for k, v in K.LEVELS.items()], "fixed": [{"navn": a, "tekst": b} for a, b in K.FIXED], "quiet": st["quiet"], "hours": st["hours"], "base": (st["base"] or {}).get("tekst") or "", "hidden": st["hidden"], "at": st["at"], "missing": st["missing"],
            "snoozed": int(await db.scalar(select(func.count(Recommendation.id)).where(Recommendation.status == "snoozed")) or 0)}


def _title(goal: str) -> str:
    """Første rigtige linje af opgaven, uden afgrænsere om ubetroet tekst."""
    for line in str(goal or "").splitlines():
        t = line.strip()
        if t and not t.startswith("<"):
            return t[:140]
    return "Opgave"


async def context(db, uid: int, q: str = "", node: str = "", net: bool = True) -> dict:
    now = _now()
    st = settings_of(await prefs_of(db, uid))
    s = await load(db, uid, now, net=net)
    g = graph_of(s, st["unlinked"])
    hits = [g.nodes[node]] if node and node in g.nodes else C.find(g, q)
    res = C.neighbourhood(g, hits[0]["id"]) if hits else {"node": None, "items": []}
    return {**res, "others": [{"id": h["id"], "label": h["label"], "type": h["type"]} for h in hits[1:]], "missing": s["missing"], "external": any(x["certainty"] == C.EXTERNAL for x in res["items"]),
            "types": C.TYPES, "certainty": C.CERTAINTY, "text": C.describe(res)}


async def changed(db, q: str) -> dict:
    """Hvad er ændret mellem de to seneste udgaver af et dokument, brugeren nævner?"""
    words = [w for w in C.norm(q).split() if len(w) > 2]
    docs = await _documents(db)
    # "lejekontrakten" skal finde "Lejekontrakt": de første bogstaver er nok
    hit = lambda d: all(w in C.norm(d["name"]) or (len(w) > 5 and re.sub(r"(?:erne|ene|en|et|n|t)$", "", w) in C.norm(d["name"])) for w in words)  # noqa: E731
    found = [p for p in V.pairs(docs) if not words or hit(p[0]) or hit(p[1])]
    if not found:
        return {"old": None, "new": None, "changes": [], "text": "Jeg kan ikke finde to udgaver af det dokument. De skal ligge under Dokumenter med samme navn, fx Lejekontrakt og Lejekontrakt v2."}
    old, new = found[0]
    cs = V.changes(old["text"], new["text"])
    n = sum(1 for c in cs if c["kind"] in ("beloeb", "dato"))
    return {"old": old["name"], "new": new["name"], "changes": cs[:40], "more": max(0, len(cs) - 40), "names": V.NAMES,
            "text": f"{I.plural(len(cs), 'ændring', 'ændringer')} fra {old['name']} til {new['name']}." + (f" {n} handler om beløb eller datoer." if n else "") if cs else f"Teksten i {new['name']} er den samme som i {old['name']}."}


async def unlink(db, uid: int, link: str, undo: bool = False) -> dict:
    """“Hører ikke sammen”: brugerens rettelse gælder fra nu af alle steder."""
    cur = settings_of(await prefs_of(db, uid))["unlinked"]
    new = [x for x in cur if x != link] + ([] if undo else [link])
    return await patch_settings(db, uid, unlinked=new[-500:])


async def _bank(uid: int, today) -> tuple[dict | None, str]:
    """Saldo og 90 dages posteringer fra brugerens egen bankforbindelse (kun læsning). → (data, fejl).
    Hentes kun, når brugeren beder om sin økonomi: bankerne tillader få opslag i døgnet uden brugeren."""
    import json

    from app.services import connect
    async with system_session(SessionLocal) as sdb:
        conn = next((c for c in await connect.load(sdb, uid) if c.get("kind") == "bank" and c.get("status") in (None, "ok")), None)
        if not conn:
            return None, ""
        try:
            async def ask(tool: str, args: dict) -> list[dict]:
                return json.loads((await asyncio.wait_for(connect.call(sdb, uid, conn, tool, args), 25))["text"])
            acc, tx = await ask("bank_balances", {}), await ask("bank_transactions", {"dage": 90, "max": 3000})
            return {**F.from_bank(acc, tx, today), "rows": tx}, ""
        except Exception as e:  # noqa: BLE001 – banken må ikke stoppe resten af overblikket
            log.info("Bank er ikke med for bruger %s: %s", uid, type(e).__name__)
            return None, "banken svarede ikke lige nu."


async def finances(db, uid: int) -> dict:
    rows = (await db.scalars(select(SyncDoc).where(SyncDoc.collection.in_(("bills", "business.invoices", "business.expenses"))))).all()
    today = _now().astimezone(tz()).date()
    bank, err = await _bank(uid, today)
    docs, st = {r.collection: r.data or [] for r in rows}, settings_of(await prefs_of(db, uid))
    if bank:                                               # banken har alt forbrug; ellers kun de regninger, der er betalt
        spent = [{"tekst": f"{r.get('modpart') or ''} {r.get('tekst') or ''}", "beloeb": -F.num(r.get("beloeb")), "dato": r.get("dato")} for r in bank.pop("rows") if F.num(r.get("beloeb")) < 0 and r.get("valuta") in (None, "", "DKK")]
    else:
        spent = [{"tekst": b.get("kreditor"), "beloeb": b.get("beloeb"), "dato": b.get("forfald")} for b in docs.get("bills") or [] if isinstance(b, dict) and b.get("status") == "betalt"]
    o = F.overview(docs, today, bank, err, B.month(spent, today, st["budget"], st["categories"]))
    flow = _flow(docs, bank, st["balance"], today)
    return {**o, "flow": flow, "balance": st["balance"], "budget": st["budget"], "budget_navne": B.NAMES, "budget_kilde": "bank" if bank else "regninger"}


def _flow(docs: dict, bank: dict | None, balance: dict | None, today) -> dict | None:
    """Saldoen fremad. Fra banken, ellers fra den saldo, brugeren selv har skrevet. Uden en saldo gættes der ikke."""
    bills = docs.get("bills") or []
    if bank:
        return {**F.cashflow(bills, today, bank["saldo"], fixed=bank.get("faste") or [], income=bank.get("ind_faste") or [], daily=bank.get("dagligt")), "kilde": "bank", "fra": today.isoformat()}
    at = F.day((balance or {}).get("at"))
    return {**F.cashflow(bills, today, F.num(balance.get("amount"))), "kilde": "dig", "fra": at.isoformat()} if at else None


async def afford(db, uid: int, amount: float, on: str = "") -> dict:
    today = _now().astimezone(tz()).date()
    when_ = F.day(on) or today
    if not 0 < amount < 100_000_000 or not today <= when_ <= today + timedelta(days=60):
        raise ValueError("Skriv et beløb og en dato inden for de næste 60 dage")
    flow = (await finances(db, uid))["flow"]
    if not flow:
        return {"svar": "ukendt", "beloeb": amount, "dato": when_.isoformat(), "tekst": "Jeg kender ikke din saldo. Skriv den under Økonomi, eller forbind banken, så kan jeg regne på det.", "usikkert": []}
    old = (today - F.day(flow["fra"])).days
    return {**F.afford(flow, amount, when_), "flow": {"lavest": flow["lavest"], "kilde": flow["kilde"]}, "usikkert": [*flow["usikkert"], *([f"Saldoen er {old} dage gammel."] if old >= 3 else [])]}


async def report(db, uid: int, kind: str, net: bool = True) -> dict:
    now = _now()
    s = await load(db, uid, now, net=net)
    if kind == "maaned" and net:                            # hubben giver højst 31 dage; en måned kan ikke være længere
        try:
            from app.services import hub
            s["events"] = (await hub.agenda(db, uid, days=31))["events"]
        except Exception:  # noqa: BLE001 – så bliver det de 14 dage, der allerede er hentet
            pass
    return R.build(kind, s["docs"], recs=await listing(db), events=s["events"], jobs=s["jobs"], now=now, timezone_name=get_settings().timezone, missing=s["missing"])


# ------------------------------------------------------------------ baggrund
async def notify_new(db, uid: int, now: datetime | None = None) -> int:
    """Notifikation om det nye, der ikke har sin egen påmindelse. Følger stilletid og dagens loft."""
    now = now or _now()
    prefs = await prefs_of(db, uid)
    if not prefs.get("push_reminders", True):
        return 0
    local = now.astimezone(tz())
    day0 = local.replace(hour=0, minute=0, second=0, microsecond=0)
    sent = int(await db.scalar(select(func.count(Recommendation.id)).where(Recommendation.notified_at >= day0)) or 0)
    rows = {r.id: r for r in (await db.scalars(select(Recommendation).where(Recommendation.status == "open"))).all()}
    n = 0
    from app.services import webpush
    for r in A.to_push([rec_dict(x) for x in rows.values()], prefs, local, sent):
        res = await webpush.send_to_user(db, r["title"], r.get("found") or "", "/jarvis/#stab", tag=f"stab-{r['id']}")
        if res["ok"]:                                       # kun det, der faktisk nåede frem, tæller som meldt
            rows[r["id"]].notified_at = now
            n += 1
    await db.commit()
    return n


async def run_pending(budget_s: float = 60.0) -> int:
    """Opgaver, Stabschefen har sat i kø, men som ingen har startet (appen blev lukket). Én ad gangen, som resten af hjerteslaget."""
    from app.orchestration import service as jobs
    started, n = time.monotonic(), 0
    async with system_session(SessionLocal) as db:
        ids = [*(await db.execute(select(Job.id, Job.user_id).join(Recommendation, Recommendation.job_id == Job.id).where(Job.status == "queued").order_by(Job.id).limit(5))).all(),
               *(await db.execute(select(Job.id, Job.user_id).join(SkillExecution, SkillExecution.job_id == Job.id).where(Job.status == "queued").order_by(Job.id).limit(5))).all()]
    for jid, uid in dict((r.id, r.user_id) for r in ids).items():
        if time.monotonic() - started > budget_s:
            break
        await jobs.run_job(uid, jid)
        n += 1
    return n


async def run_all(now: datetime | None = None, max_users: int = 4, budget_s: float = 90.0) -> dict:
    """Hjerteslaget: gennemgå de brugere, der ikke er set på i en time. Kun dem, der har data i Jarvis."""
    now, started = now or _now(), time.monotonic()
    async with system_session(SessionLocal) as db:
        have = select(SyncDoc.user_id).where(SyncDoc.collection.in_(COLLECTIONS)).distinct()
        users = (await db.execute(select(User.id, User.preferences).where(User.status == "active", User.id.in_(have)))).all()
    def last(p) -> datetime:
        return I.when(settings_of(p)["at"], timezone.utc) or datetime.min.replace(tzinfo=timezone.utc)
    due = sorted((u for u in users if now - last(u.preferences) >= REFRESH_EVERY), key=lambda u: last(u.preferences))[:max_users]
    out = {"users": 0, "new": 0, "pushed": 0}
    for u in due:
        left = budget_s - (time.monotonic() - started)
        if left < 15:
            break
        try:
            async with user_session(SessionLocal, u.id) as db:
                r = await asyncio.wait_for(refresh(db, u.id, now), left)
                out["users"] += 1
                out["new"] += r["new"]
                out["pushed"] += await notify_new(db, u.id, now)
        except Exception as e:  # noqa: BLE001 – én brugers fejl må ikke stoppe de andre
            log.warning("Personlig gennemgang fejlede for bruger %s: %s", u.id, type(e).__name__)
    return out
