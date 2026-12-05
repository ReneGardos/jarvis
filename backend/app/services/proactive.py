"""Proaktive notifikationer: morgenbrief og påmindelser om appens opgaver – også når appen er lukket.

Data kommer fra brugerens synkroniserede app-data (sync_docs), så det er de samme opgaver og vagter, som René ser i
appen. Kører fra cron-hjerteslaget. Kun brugere med mindst én enhed, der har sagt ja til notifikationer."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.core.config import get_settings
from app.db.models import PushSubscription, SyncDoc, User
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session
from app.services import webpush
from app.services.brief import brief_text, due_reminders, watch_findings  # noqa: F401  (genbruges af tests)

log = logging.getLogger("jarvis.proactive")
BRIEF_HOUR = 6           # tidligst kl. 6 lokal tid
MAX_PUSHED = 300


async def _docs(db, *names: str) -> dict[str, list]:
    rows = (await db.scalars(select(SyncDoc).where(SyncDoc.collection.in_(names)))).all()
    return {r.collection: r.data or [] for r in rows}


async def run_for_user(uid: int, now: datetime) -> dict:
    out = {"brief": False, "reminders": 0, "watch": 0}
    async with user_session(SessionLocal, uid) as db:
        if not await db.scalar(select(PushSubscription.id).limit(1)):
            return out
        u = await db.get(User, uid)
        prefs = dict(u.preferences or {})
        docs = await _docs(db, "tasks", "business.jobs", "business.invoices", "business.customers", "business.employees")
        tasks = docs.get("tasks", [])
        # Påmindelser
        if prefs.get("push_reminders", True):
            already = set(prefs.get("pushed_tasks", []))
            for t in due_reminders(tasks, already, now):
                await webpush.send_to_user(db, "Påmindelse", str(t.get("title") or t.get("text") or "Opgave")[:200],
                                           "/jarvis/#tasks", tag=f"task-{t.get('id')}")
                already.add(str(t["id"]))
                out["reminders"] += 1
            prefs["pushed_tasks"] = list(already)[-MAX_PUSHED:]
        # Watchers (samme som appens proaktive motor): hver sag sendes kun én gang
        if prefs.get("push_watch", True):
            sent = set(prefs.get("pushed_watch", []))
            for f in watch_findings(docs.get("business.customers", []), docs.get("business.employees", []),
                                    docs.get("business.jobs", []), docs.get("business.invoices", []), now,
                                    int(prefs.get("invoice_days") or 8)):
                if f["id"] in sent:
                    continue
                await webpush.send_to_user(db, "Jarvis holder øje", f["text"][:200], "/jarvis/", tag=f["id"].split(":")[0])
                sent.add(f["id"])
                out["watch"] += 1
            prefs["pushed_watch"] = list(sent)[-MAX_PUSHED:]
        # Morgenbrief én gang om dagen
        local = now.astimezone(ZoneInfo(get_settings().timezone))
        if prefs.get("push_brief", True) and local.hour >= BRIEF_HOUR and prefs.get("last_brief") != local.date().isoformat():
            text = brief_text(tasks, docs.get("business.jobs", []), docs.get("business.invoices", []), now)
            prefs["last_brief"] = local.date().isoformat()
            if text:
                await webpush.send_to_user(db, "Godmorgen", text, "/jarvis/", tag="brief")
                out["brief"] = True
        u.preferences = prefs
        await db.commit()
    return out


async def run_all(now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    async with system_session(SessionLocal) as db:
        uids = sorted(set((await db.scalars(select(PushSubscription.user_id))).all()))
    res = {"users": 0, "briefs": 0, "reminders": 0, "watch": 0}
    for uid in uids:
        try:
            r = await run_for_user(uid, now)
        except Exception as e:  # noqa: BLE001 – én brugers fejl må ikke stoppe de andre
            log.warning("Proaktiv kørsel fejlede for bruger %s: %s", uid, e)
            continue
        res["users"] += 1
        res["briefs"] += int(r["brief"])
        res["reminders"] += r["reminders"]
        res["watch"] += r.get("watch", 0)
    return res
