"""Automatiseringer og faste baggrundsjob (APScheduler, kører 24/7 i backend-processen)."""
from __future__ import annotations

import logging
import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy import select

from app.core.config import get_settings
from app.db.models import Automation, AutomationRun, CalendarEvent, Conversation, Task
from app.db.session import SessionLocal
from app.db.tenant import system_session, user_session

log = logging.getLogger("jarvis.automation")
_s = get_settings()
TZ = ZoneInfo(_s.timezone)
scheduler = AsyncIOScheduler(timezone=TZ)

KINDS = {
    "agent_prompt": "Kør en prompt mod en agent (fx 'Lav en nyhedsoversigt om AI') og send resultatet",
    "daily_report": "Dagsrapport: dagens aftaler, opgaver, deadlines og forslag til plan",
    "url_check": "Tjek en webside og giv besked hvis den indeholder/ikke indeholder en tekst",
    "notify": "Send en fast påmindelse",
    "agent_job": "Rutine: kør en agent-opgave (evt. med en af dine egne agenter) og send resultatet",
    "web_watch": "Overvåg en webside og giv besked når indholdet ændrer sig",
    "marketing": "SUCCESS MARKETING: et punkt på en virksomheds dagsplan (styres under SUCCESS MARKETING → Automation Center)",
    "github_scout": "Find nye open source-projekter på GitHub der kan gøre Jarvis bedre",
}


def _skip(run, a, out: str) -> None:
    """Kørsel uden noget at melde (fx ingen ændring på siden): gem status, send ingen notifikation."""
    run.status, run.output = "ok", out
    a.last_status, a.last_output, a.last_run_at = "ok", out, datetime.now(timezone.utc)
    run.finished_at = a.last_run_at


WEBHOOK_ONLY = "webhook"      # cron-værdi for en rutine, der kun startes udefra (webhook) – aldrig efter tid


def validate_cron(expr: str) -> None:
    if expr == WEBHOOK_ONLY:
        return
    CronTrigger.from_crontab(expr, timezone=TZ)  # kaster ValueError ved ugyldigt udtryk


async def build_daily_report(db) -> str:
    from app.services.calendar import events_between
    now = datetime.now(TZ)
    day0 = now.replace(hour=0, minute=0, second=0, microsecond=0)
    evs = await events_between(db, day0, day0 + timedelta(days=1))
    open_tasks = (await db.scalars(select(Task).where(Task.status != "done").order_by(Task.priority, Task.due_at.nulls_last())
                                   .limit(30))).all()
    overdue = [t for t in open_tasks if t.due_at and t.due_at < now]
    soon = [t for t in open_tasks if t.due_at and now <= t.due_at < now + timedelta(days=3)]
    lines = [f"Dagsrapport {now:%A %d.%m.%Y}", "", "Aftaler i dag:"]
    lines += [f"• {e.start.astimezone(TZ):%H:%M}–{e.end.astimezone(TZ):%H:%M} {e.title}" for e in evs] or ["• Ingen"]
    lines += ["", f"Overskredne deadlines ({len(overdue)}):"] + [f"• {t.title} (frist {t.due_at.astimezone(TZ):%d.%m})" for t in overdue]
    lines += ["", f"Deadlines de næste 3 dage ({len(soon)}):"] + [f"• {t.title} ({t.due_at.astimezone(TZ):%a %d.%m %H:%M})" for t in soon]
    lines += ["", "Top-prioriteter:"] + [f"• P{t.priority} {t.title}" for t in open_tasks[:5]]
    return "\n".join(lines)


async def _github_token(db) -> str:
    """Valgfri GitHub-nøgle (Secret 'github_token') giver højere grænser for søgning. Uden den bruges den offentlige."""
    try:
        from app.core.security import SecretVault
        from app.db.models import Secret
        row = await db.scalar(select(Secret).where(Secret.name == "github_token"))
        return SecretVault(get_settings().master_key).decrypt(row.ciphertext) if row else ""
    except Exception:  # noqa: BLE001
        return ""


async def _owner_of(automation_id: int) -> int | None:
    async with system_session(SessionLocal) as s:
        a = await s.get(Automation, automation_id)
        return a.user_id if a else None


async def active_user_ids() -> list[int]:
    from app.db.models import User
    async with system_session(SessionLocal) as s:
        return list((await s.scalars(select(User.id).where(User.status == "active"))).all())


async def run_automation(automation_id: int, payload=None) -> None:
    """Kører én automation – altid som den bruger der ejer den, så den kun ser og skriver brugerens egne data.
    payload: data fra en webhook udefra – gives videre som UBETROEDE data, aldrig som instruktioner."""
    from app.services.notify import notify
    owner = await _owner_of(automation_id)
    if owner is None:
        return
    async with user_session(SessionLocal, owner) as db:
        a = await db.get(Automation, automation_id)
        if not a or not a.enabled:
            return
        run = AutomationRun(automation_id=a.id)
        db.add(run)
        await db.commit()
        try:
            cfg = a.config or {}
            push_text = ""
            from app.services.webhooks import payload_text
            incoming = payload_text(payload)
            extra = ""
            if incoming:
                from app.core.injection import wrap_untrusted
                extra = "\n\n" + wrap_untrusted(incoming, "en webhook udefra")[0]
            if payload is not None and cfg.get("when"):
                from app.services import conditions
                data = payload
                if isinstance(data, (str, bytes)):
                    try:
                        import json as _json
                        data = _json.loads(data)
                    except Exception:  # noqa: BLE001 – ren tekst: kun "indeholder" kan matche på feltet "tekst"
                        data = {"tekst": data if isinstance(data, str) else data.decode("utf-8", "replace")}
                if not conditions.passes(cfg["when"], data):
                    _skip(run, a, "Betingelsen var ikke opfyldt: " + conditions.describe(cfg["when"]))
                    await db.commit()
                    return
            if a.kind == "daily_report":
                out = await build_daily_report(db)
            elif a.kind == "notify":
                out = cfg.get("message", a.name) + (f"\n\nData: {incoming[:1500]}" if incoming else "")
            elif a.kind == "url_check":
                from app.tools.web import fetch
                page = await fetch(cfg["url"])
                found = cfg.get("contains", "").lower() in page["text"].lower()
                trigger = found if cfg.get("notify_when", "found") == "found" else not found
                out = f"'{cfg.get('contains')}' {'fundet' if found else 'ikke fundet'} på {cfg['url']}"
                if not trigger:
                    run.status, run.output = "ok", out + " (ingen notifikation)"
                    a.last_status, a.last_output, a.last_run_at = "ok", run.output, datetime.now(timezone.utc)
                    run.finished_at = datetime.now(timezone.utc)
                    await db.commit()
                    return
            elif a.kind == "agent_job":
                from app.db.models import CustomAgent, Job
                from app.orchestration import service as jobs
                agent = cfg.get("agent", "")
                if cfg.get("custom_agent_id"):
                    ca = await db.get(CustomAgent, int(cfg["custom_agent_id"]))
                    if not ca:
                        raise ValueError("Den valgte agent findes ikke længere")
                    agent = ca.base_agent
                    await jobs.check_budget(db, ca.id)       # stopper med en tydelig fejl, når budgettet er brugt
                if not agent:
                    raise ValueError("Rutinen mangler en agent")
                lim = await jobs.limits_for(db, agent)
                job = Job(goal=str(cfg.get("goal") or a.name)[:6000] + extra, agent=agent, timeout_s=lim.timeout_s,
                          max_attempts=lim.max_attempts, qa=lim.qa, steps=[], log=[], pending_approvals=[],
                          custom_agent_id=cfg.get("custom_agent_id"), guidance=[], guidance_applied=0)
                db.add(job)
                await db.commit()
                done = await jobs.run_job(owner, job.id)
                from app.services.beskeder import job_text
                if done.status == "waiting_approval":      # godkendelsen har selv sendt en besked; to om det samme er støj
                    _skip(run, a, "Venter på dit ja")
                    await db.commit()
                    return
                push_text = job_text(done.status, done.result, done.error)
                out = done.result if done.status == "succeeded" else push_text
            elif a.kind == "marketing":
                from app.marketing.schedule import run_slot
                res = await run_slot(owner, int(cfg.get("mk_business") or 0), str(cfg.get("slot") or ""))
                _skip(run, a, res if res is not None else "Allerede kørt i dag")      # modulet sender selv sine beskeder
                await db.commit()
                return
            elif a.kind == "web_watch":
                from app.services import watch
                from app.tools.web import fetch
                page = await fetch(cfg["url"], max_chars=watch.MAX_KEEP)
                a.config, msg = watch.check({**cfg, "url": cfg["url"]}, page["text"])
                if not msg:
                    _skip(run, a, "Ingen ændring" if cfg.get("last_hash") else "Overvågning startet – udgangspunkt gemt")
                    await db.commit()
                    return
                out = msg
            elif a.kind == "github_scout":
                from app.services import scout
                seen = set(cfg.get("seen") or [])
                items = await scout.search(cfg.get("topics") or None, token=await _github_token(db),
                                           min_stars=int(cfg.get("min_stars", 200)), limit=8, seen=seen)
                a.config = {**cfg, "seen": (list(seen) + [i["name"] for i in items])[-400:]}
                if not items:
                    _skip(run, a, "Ingen nye projekter")
                    await db.commit()
                    return
                out = scout.digest(items)
            elif a.kind == "agent_prompt":
                from app.services.assistant import chat
                conv = Conversation(title=f"⚙️ {a.name} {datetime.now(TZ):%d.%m %H:%M}", agent=cfg.get("agent", "main"))
                db.add(conv)
                await db.commit()
                parts = []
                async for ev in chat(db, conv, cfg["prompt"] + extra, agent=cfg.get("agent")):
                    if ev.type == "token":
                        parts.append(ev.data["text"])
                out = "".join(parts)
            else:
                raise ValueError(f"Ukendt type {a.kind}")
            await notify(db, a.name, (push_text or out)[:3500], link="/automations",
                         channels=tuple(cfg.get("channels", ["dashboard", "push"])))
            run.status, run.output = "ok", out
        except Exception as e:
            log.exception("Automatisering %s fejlede", a.id)
            run.status, run.output = "error", str(e)
        run.finished_at = datetime.now(timezone.utc)
        a.last_run_at, a.last_status, a.last_output = run.finished_at, run.status, run.output[:5000]
        await db.commit()


def schedule(a: Automation) -> None:
    job_id = f"automation-{a.id}"
    if scheduler.get_job(job_id):
        scheduler.remove_job(job_id)
    if a.enabled and a.cron != WEBHOOK_ONLY:
        scheduler.add_job(run_automation, CronTrigger.from_crontab(a.cron, timezone=TZ), args=[a.id], id=job_id,
                          misfire_grace_time=600, coalesce=True, max_instances=1)


def unschedule(automation_id: int) -> None:
    job_id = f"automation-{automation_id}"
    if scheduler.get_job(job_id):
        scheduler.remove_job(job_id)


async def check_reminders() -> None:
    """Hvert minut: påmindelser for opgaver og kalenderaftaler – for hver bruger for sig."""
    for uid in await active_user_ids():
        try:
            await _reminders_for(uid)
        except Exception:
            log.exception("Påmindelser fejlede for bruger %s", uid)


async def _reminders_for(uid: int) -> None:
    from app.services.notify import notify
    now = datetime.now(timezone.utc)
    async with user_session(SessionLocal, uid) as db:
        for t in (await db.scalars(select(Task).where(Task.remind_at <= now, Task.reminded.is_(False),
                                                       Task.status != "done"))).all():
            await notify(db, f"Påmindelse: {t.title}", t.notes or "", link="/tasks")
            t.reminded = True
        upcoming = (await db.scalars(select(CalendarEvent).where(CalendarEvent.reminded.is_(False),
                                                                 CalendarEvent.remind_minutes.is_not(None),
                                                                 CalendarEvent.start > now,
                                                                 CalendarEvent.start <= now + timedelta(hours=2)))).all()
        for e in upcoming:
            if e.start - timedelta(minutes=e.remind_minutes or 0) <= now:
                await notify(db, f"Om {e.remind_minutes} min: {e.title}",
                             f"{e.start.astimezone(TZ):%H:%M} {e.location}".strip(), link="/calendar")
                e.reminded = True
        await db.commit()


async def periodic_maintenance() -> None:
    from app.memory.service import memory_service
    from app.services.calendar import caldav_enabled, sync
    for uid in await active_user_ids():
        async with user_session(SessionLocal, uid) as db:
            await memory_service.maintenance(db)
    # CalDAV-oplysningerne i .env tilhører platformens ejer (første super-admin); pr.-bruger-kalendere er et senere trin.
    if caldav_enabled():
        owner = await platform_owner_id()
        if owner:
            async with user_session(SessionLocal, owner) as db:
                try:
                    await sync(db)
                except Exception as e:
                    log.warning("Kalendersynk fejlede: %s", e)


async def platform_owner_id() -> int | None:
    from app.db.models import User
    async with system_session(SessionLocal) as s:
        return await s.scalar(select(User.id).where(User.role == "super_admin").order_by(User.id).limit(1))


async def start() -> None:
    async with system_session(SessionLocal) as db:
        for a in (await db.scalars(select(Automation))).all():
            try:
                schedule(a)
            except ValueError as e:
                log.error("Ugyldig cron for automation %s: %s", a.id, e)
    scheduler.add_job(check_reminders, "interval", minutes=1, id="reminders", replace_existing=True)
    scheduler.add_job(periodic_maintenance, "interval", minutes=15, id="maintenance", replace_existing=True)
    scheduler.add_job(nightly_backup, CronTrigger(hour=3, minute=17, timezone=TZ), id="backup", replace_existing=True)
    # Fælles infrastruktur-kørsel (app/infra): computer-, telefon-, Google-, sociale-, medie- og cloud-opgaver.
    # Kan slås fra her (INFRA_WORKER_IN_API=0), når en separat arbejder kører (docker-compose "worker" / launchd).
    if os.environ.get("INFRA_WORKER_IN_API", "1") != "0":
        scheduler.add_job(infra_drain, "interval", seconds=15, id="infra", replace_existing=True, max_instances=1, coalesce=True)
    scheduler.start()


async def infra_drain() -> None:
    from app.infra.service import drain
    try:
        await drain(budget_s=12.0)
    except Exception:  # noqa: BLE001
        log.exception("infra drain fejlede")


def is_due(cron: str, last_run: datetime | None, created: datetime | None, now: datetime) -> bool:
    """Skal automationen køre nu? Sand hvis der har været et planlagt tidspunkt siden sidste kørsel.
    Bruges af /api/cron/tick, hvor der ikke er en proces der kører hele tiden. Indhenter højst ét tidspunkt
    (en automation der var planlagt kl. 7 og kl. 8 mens serveren sov, kører én gang – ikke to)."""
    ref = last_run or created or now - timedelta(minutes=1)
    try:
        nxt = CronTrigger.from_crontab(cron, timezone=TZ).get_next_fire_time(None, ref + timedelta(seconds=1))
    except ValueError:
        return False
    return nxt is not None and nxt <= now


async def run_one_delegated() -> int | None:
    """Kør den ældste opgave, som en agent har uddelegeret til en anden (agent-firmaet). Én pr. hjerteslag."""
    from app.db.models import Job
    from app.orchestration import service as jobs
    async with system_session(SessionLocal) as db:
        rows = (await db.execute(select(Job.id, Job.user_id, Job.log).where(Job.status == "queued", Job.custom_agent_id.is_not(None))
                                 .order_by(Job.id).limit(20))).all()
        pick = next((r for r in rows if any("uddelegeret" in str((x or {}).get("note", "")) for x in (r.log or []))), None)
    if not pick:
        return None
    await jobs.run_job(pick.user_id, pick.id)
    return pick.id


NUDGE_AFTER = timedelta(minutes=12)


async def nudge() -> dict:
    """Appen er åben: slå hjerteslaget nu, hvis det er for længe siden. GitHubs ur springer de fleste slag over."""
    from app.db.models import Setting
    async with system_session(SessionLocal) as db:
        row = await db.get(Setting, "heartbeat")
        try:
            at = datetime.fromisoformat(str((row.value or {}).get("at"))) if row else None
        except ValueError:
            at = None
    if at and datetime.now(timezone.utc) - at < NUDGE_AFTER:
        return {"ran": False}
    out = await tick()
    return {"ran": not out.get("skipped")}


async def tick(budget_s: float = 75.0, max_automations: int = 20) -> dict:
    """Ét 'hjerteslag' i serverless-drift: påmindelser, forfaldne automationer og vedligehold.
    Beskyttet mod overlap med en Postgres advisory lock (to samtidige kald → det andet gør intet)."""
    import time
    from sqlalchemy import text
    started = time.monotonic()
    out = {"reminders": "ok", "automations_run": 0, "automations_due": 0, "maintenance": "ok", "skipped": False}
    async with system_session(SessionLocal) as lock_db:
        if lock_db.bind.dialect.name == "postgresql":
            got = await lock_db.scalar(text("SELECT pg_try_advisory_lock(727102)"))
            if not got:
                out["skipped"] = True
                return out
        try:
            try:
                await check_reminders()
            except Exception as e:  # noqa: BLE001
                out["reminders"] = f"fejl: {type(e).__name__}"
            try:
                from app.services.proactive import run_all as proactive
                out["proactive"] = await proactive()
            except Exception as e:  # noqa: BLE001
                out["proactive"] = f"fejl: {type(e).__name__}"
            try:
                from app.services.company import run_all as company_wake
                out["company"] = await company_wake()       # agenterne vågner selv af signaler (proaktivt)
            except Exception as e:  # noqa: BLE001
                out["company"] = f"fejl: {type(e).__name__}"
            try:   # Jobagenten: send planlagte ansøgninger på det rigtige tidspunkt, registrér svar, følg op, find nye
                from app.services.jobagent import run_all as jobagent_run
                out["jobagent"] = await jobagent_run(budget_s=max(5.0, min(40.0, budget_s * 0.5 - (time.monotonic() - started))))
            except Exception as e:  # noqa: BLE001
                out["jobagent"] = f"fejl: {type(e).__name__}"
            try:   # Health & Performance: nye studier om brugerens emner én gang om dagen, rapport hver uge og hver måned
                from app.sundhed.service import run_all as sundhed_run
                out["sundhed"] = await sundhed_run()
            except Exception as e:  # noqa: BLE001
                out["sundhed"] = f"fejl: {type(e).__name__}"
            try:   # Intelligence Engine: slet rapporter/kilder, hvis opbevaringstid er udløbet (alle brugere)
                from sqlalchemy import delete as _del

                from app.db.models import IntelDocument, IntelReport
                _now = datetime.now(timezone.utc)
                n1 = (await lock_db.execute(_del(IntelReport).where(IntelReport.expires_at.is_not(None), IntelReport.expires_at < _now))).rowcount
                n2 = (await lock_db.execute(_del(IntelDocument).where(IntelDocument.expires_at.is_not(None), IntelDocument.expires_at < _now))).rowcount
                await lock_db.commit()
                out["intel_purged"] = (n1 or 0) + (n2 or 0)
            except Exception as e:  # noqa: BLE001
                await lock_db.rollback()
                out["intel_purged"] = f"fejl: {type(e).__name__}"
            now = datetime.now(timezone.utc)
            rows = (await lock_db.execute(select(Automation.id, Automation.cron, Automation.last_run_at,
                                                 Automation.created_at).where(Automation.enabled.is_(True)))).all()
            due = [r.id for r in rows if is_due(r.cron, r.last_run_at, r.created_at, now)]
            out["automations_due"] = len(due)
            for aid in due[:max_automations]:
                if time.monotonic() - started > budget_s:
                    break
                await run_automation(aid)
                out["automations_run"] += 1
            ran = []
            while time.monotonic() - started < budget_s / 2 and len(ran) < 3:     # op til 3 agent-opgaver pr. hjerteslag
                try:
                    jid = await run_one_delegated()
                except Exception as e:  # noqa: BLE001
                    ran.append(f"fejl: {type(e).__name__}")
                    break
                if jid is None or jid in ran:
                    break
                ran.append(jid)
            out["delegated_run"] = ran[0] if len(ran) == 1 else (ran or None)
            if budget_s * 0.9 - (time.monotonic() - started) > 20:     # Stabschefen: gennemgå, og start det, der venter i kø
                try:
                    from app.personal import service as personal
                    out["personal"] = await personal.run_all(budget_s=min(40.0, budget_s * 0.9 - (time.monotonic() - started)))
                    if budget_s * 0.9 - (time.monotonic() - started) > 15:
                        out["personal"]["started"] = await personal.run_pending(budget_s=budget_s * 0.9 - (time.monotonic() - started))
                except Exception as e:  # noqa: BLE001
                    out["personal"] = f"fejl: {type(e).__name__}"
            if time.monotonic() - started < budget_s * 0.8:     # planer, der venter på trin (også når appen er lukket)
                try:
                    from app.orchestration.plans import run_waiting
                    out["plan_steps_run"] = await run_waiting(budget_s=max(5.0, budget_s * 0.8 - (time.monotonic() - started)))
                except Exception as e:  # noqa: BLE001
                    out["plan_steps_run"] = f"fejl: {type(e).__name__}"
            if time.monotonic() - started < budget_s * 0.9:     # apparater i producenternes skyer (ingen computer derhjemme)
                try:
                    from app.services.network import refresh_due_clouds
                    out["device_clouds"] = await refresh_due_clouds()
                except Exception as e:  # noqa: BLE001
                    out["device_clouds"] = f"fejl: {type(e).__name__}"
            if time.monotonic() - started < budget_s * 0.9:     # infrastruktur-opgaver (kun dem, der ikke kræver Mac'en)
                try:
                    from app.infra.service import drain as infra_drain_once
                    r = await infra_drain_once(budget_s=max(3.0, budget_s * 0.9 - (time.monotonic() - started)), max_tasks=5)
                    out["infra"] = {"ran": len(r["ran"]), "recovered": r["recovered"]}
                except Exception as e:  # noqa: BLE001
                    out["infra"] = f"fejl: {type(e).__name__}"
            if budget_s * 0.9 - (time.monotonic() - started) > 25:     # Teknik: gør en afbrudt undersøgelse færdig
                try:
                    from app.engineering.service import resume_one
                    out["engineering"] = await resume_one(SessionLocal, budget_s * 0.9 - (time.monotonic() - started))
                except Exception as e:  # noqa: BLE001
                    out["engineering"] = f"fejl: {type(e).__name__}"
            try:                                    # selvkørende udvikling: arbejder i sit eget kald, hjerteslaget venter ikke
                from app.services.selfdev_auto import poke as selfdev_poke
                out["selfdev"] = await selfdev_poke()
            except Exception as e:  # noqa: BLE001
                out["selfdev"] = f"fejl: {type(e).__name__}"
            if time.monotonic() - started < budget_s:
                try:
                    await periodic_maintenance()
                except Exception as e:  # noqa: BLE001
                    out["maintenance"] = f"fejl: {type(e).__name__}"
            try:                                    # husk hjerteslaget, så System-siden kan se, om baggrunden kører
                from app.db.models import Setting
                from app.services.syshealth import tick_errors
                row = await lock_db.get(Setting, "heartbeat")
                val = {"at": datetime.now(timezone.utc).isoformat(), "errors": tick_errors(out)}
                if row:
                    row.value = val
                else:
                    lock_db.add(Setting(key="heartbeat", value=val))
                await lock_db.commit()
            except Exception as e:  # noqa: BLE001
                await lock_db.rollback()
                out["heartbeat_saved"] = f"fejl: {type(e).__name__}"
        finally:
            if lock_db.bind.dialect.name == "postgresql":
                await lock_db.execute(text("SELECT pg_advisory_unlock(727102)"))
    return out


async def nightly_backup() -> None:
    from app.services.backup import run_backup
    try:
        await run_backup()
    except Exception as e:
        log.error("Natlig backup fejlede: %s", e)
