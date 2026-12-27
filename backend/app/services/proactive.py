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
from app.services.brief import bill_reminders, brief_text, due_reminders, event_reminders, market_moves, price_alerts  # noqa: F401  (genbruges af tests)

log = logging.getLogger("jarvis.proactive")
BRIEF_HOUR = 6           # tidligst kl. 6 lokal tid
MAX_PUSHED = 300
MAX_ALERT_SYMBOLS = 6     # højst så mange papirer slås op pr. bruger pr. kørsel
MAX_MARKET_SYMBOLS = 15


async def _alert_prices(db, alerts: list[dict]) -> dict[str, float]:
    """Seneste lukkekurs for de papirer, der har en aktiv alarm. Et papir, der ikke kan hentes, springes over."""
    from app.services import markets
    prices: dict[str, float] = {}
    for a in alerts:
        key = str(a.get("key") or "")
        if a.get("ramt") or not key or key in prices or len(prices) >= MAX_ALERT_SYMBOLS:
            continue
        try:
            _, xs, _ = await markets.history(db, markets.resolve(str(a.get("symbol") or key)))
            if xs:
                prices[key] = float(xs[-1])
        except Exception as e:  # noqa: BLE001 – en datakilde, der ikke svarer, må ikke stoppe de andre påmindelser
            log.info("Kurs kunne ikke hentes for %s: %s", key, e)
    return prices


async def _docs(db, *names: str) -> dict[str, list]:
    rows = (await db.scalars(select(SyncDoc).where(SyncDoc.collection.in_(names)))).all()
    return {r.collection: r.data or [] for r in rows}


async def run_for_user(uid: int, now: datetime) -> dict:
    out = {"brief": False, "reminders": 0}
    async with user_session(SessionLocal, uid) as db:
        if not await db.scalar(select(PushSubscription.id).limit(1)):
            return out
        u = await db.get(User, uid)
        prefs = dict(u.preferences or {})
        # Stilletid: det, der kan vente, sendes ved den første kørsel bagefter. Opgaver og aftaler med klokkeslæt ringer stadig.
        from app.personal.attention import is_quiet
        quiet = is_quiet(prefs, now.astimezone(ZoneInfo(get_settings().timezone)))
        docs = await _docs(db, "tasks", "business.jobs", "business.invoices", "bills", "alerts", "invest", "business.customers", "contacts")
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
        # Regninger: i morgen, i dag og forfaldne – én gang pr. regning pr. dag
        if prefs.get("push_bills", True) and not quiet:
            already = set(prefs.get("pushed_bills", []))
            for r in bill_reminders(docs.get("bills", []), already, now):
                await webpush.send_to_user(db, r["title"], r["body"], "/jarvis/#bills", tag=f"bill-{r['id']}")
                already.add(r["key"])
                out["reminders"] += 1
            prefs["pushed_bills"] = list(already)[-MAX_PUSHED:]
        # Teknik: vedligehold, der er tid til, og garanti, der snart udløber
        if prefs.get("push_teknik", True) and not quiet:
            try:
                from app.engineering import care, service as teknik
                already = set(prefs.get("pushed_teknik", []))
                for r in care.reminders(*await teknik.care_rows(db), already, now.astimezone(ZoneInfo(get_settings().timezone)).date()):
                    await webpush.send_to_user(db, r["title"], r["body"], f"/jarvis/#teknik={r['object_id']}", tag=f"teknik-{r['key']}")
                    already.add(r["key"])
                    out["reminders"] += 1
                prefs["pushed_teknik"] = list(already)[-MAX_PUSHED:]
            except Exception as e:  # noqa: BLE001 – må ikke stoppe de andre påmindelser
                log.info("Teknik-påmindelser sprunget over for bruger %s: %s", uid, e)
        # Health & Performance: højst én påmindelse ad gangen, samme emne højst hver uge, og uden detaljer på låseskærmen (sundhed/coach.py)
        try:
            from app.sundhed import service as sundhed
            r = await sundhed.reminder(db, now, prefs)
            if r:
                await webpush.send_to_user(db, r["title"], r["body"], "/jarvis/#sundhed", tag=f"sundhed-{r['key']}")
                sp = dict(prefs.get("sundhed") or {})
                prefs["sundhed"] = {**sp, "sendt": {**(sp.get("sendt") or {}), r["key"]: now.astimezone(ZoneInfo(get_settings().timezone)).date().isoformat()}}
                out["reminders"] += 1
        except Exception as e:  # noqa: BLE001 – må ikke stoppe de andre påmindelser
            log.info("Sundhed sprunget over for bruger %s: %s", uid, type(e).__name__)
        # Kursalarmer fra Trader – også når appen er lukket (dagskurser: alarmen kommer, når dagens lukkekurs er kendt)
        alerts = [x for x in docs.get("alerts", []) if isinstance(x, dict) and not x.get("ramt")]
        if alerts and prefs.get("push_alerts", True) and not quiet:
            already = set(prefs.get("pushed_alerts", []))
            for r in price_alerts(alerts, await _alert_prices(db, alerts), already):
                await webpush.send_to_user(db, r["title"], r["body"], "/jarvis/#chat", tag=f"alarm-{r['key']}")
                already.add(r["key"])
                out["reminders"] += 1
            prefs["pushed_alerts"] = list(already)[-MAX_PUSHED:]
        # Investering: store bevægelser på brugerens liste og beholdning i løbet af dagen (én besked pr. papir pr. retning pr. dag)
        inv = next((x for x in docs.get("invest", []) if isinstance(x, dict)), None)
        if inv and prefs.get("push_market", True) and not quiet:
            syms = [str(x) for x in (inv.get("watch") or [])] + [str(h.get("sym") or "") for h in (inv.get("holdings") or []) if isinstance(h, dict)]
            syms = [x for x in dict.fromkeys(syms) if x][:MAX_MARKET_SYMBOLS]
            if syms:
                try:
                    from app.services import markets
                    qs = (await markets.quotes(db, syms))["kurser"]
                    already = set(prefs.get("pushed_market", []))
                    for r in market_moves(qs, already, now.strftime("%Y-%m-%d"), float(inv.get("graense_aktie") or 3), float(inv.get("graense_krypto") or 6)):
                        await webpush.send_to_user(db, r["title"], r["body"], "/jarvis/#invest", tag=f"marked-{r['key']}")
                        already.add(r["key"])
                        out["reminders"] += 1
                    prefs["pushed_market"] = list(already)[-MAX_PUSHED:]
                except Exception as e:  # noqa: BLE001 – en datakilde, der ikke svarer, må ikke stoppe de andre påmindelser
                    log.info("Markedskurser kunne ikke hentes for bruger %s: %s", uid, e)
        # Aftaler fra alle kalendere (CalDAV + Google) – påmindelse ca. 45 min før
        events: list[dict] = []
        if prefs.get("push_events", True) or prefs.get("push_brief", True):
            try:
                from app.services import hub
                events = (await hub.agenda(db, uid, start=now, days=1))["events"]
            except Exception as e:  # noqa: BLE001 – en kalender, der ikke svarer, må ikke stoppe påmindelserne
                log.info("Kalender kunne ikke hentes for bruger %s: %s", uid, e)
        if prefs.get("push_events", True):
            already = set(prefs.get("pushed_events", []))
            for r in event_reminders(events, already, now):
                await webpush.send_to_user(db, r["title"], r["body"], "/jarvis/#status", tag="event")
                already.add(r["key"])
                out["reminders"] += 1
            prefs["pushed_events"] = list(already)[-MAX_PUSHED:]
        # Mail-assistenten: nye, vigtige mails fra alle konti (kræver svar, regninger, sikkerhed …)
        mail_brief = None
        if prefs.get("push_mail", prefs.get("push_reminders", True)) and not quiet:   # følger "Påmindelser"; i stilletiden venter de til bagefter
            try:
                from app.services import hub, mail_triage
                res = await hub.inbox(db, uid, limit=25, unread=True)
                if res["accounts"]:
                    me = {str(a.get("account") or "").lower() for a in res["accounts"]}
                    mail_brief = mail_triage.triage(res["messages"], now, me=me,
                                                    known=mail_triage.known_contacts(docs.get("business.customers", []), docs.get("contacts", [])))
                    already = set(prefs.get("pushed_mails", []))
                    for r in mail_triage.mail_alerts(mail_brief, already, now):
                        await webpush.send_to_user(db, r["title"], r["body"], r["url"], tag=f"mail-{r['key']}"[:60])
                        already.add(r["key"])
                        out["reminders"] += 1
                    prefs["pushed_mails"] = list(already)[-MAX_PUSHED:]
            except Exception as e:  # noqa: BLE001 – en mailkonto, der ikke svarer, må ikke stoppe de andre påmindelser
                log.info("Mail kunne ikke gennemgås for bruger %s: %s", uid, e)
        # Morgenbrief én gang om dagen
        local = now.astimezone(ZoneInfo(get_settings().timezone))
        if prefs.get("push_brief", True) and local.hour >= BRIEF_HOUR and prefs.get("last_brief") != local.date().isoformat():
            if events and local.hour >= BRIEF_HOUR:
                try:                                  # dagens aftaler (fra kl. 0, ikke kun fra nu)
                    from app.services import hub
                    events = (await hub.agenda(db, uid, days=1))["events"]
                except Exception:  # noqa: BLE001
                    pass
            text = brief_text(tasks, docs.get("business.jobs", []), docs.get("business.invoices", []), now,
                              events=events, bills=docs.get("bills", []))
            if mail_brief and (mail_brief["needs_reply"] or mail_brief["bills"]):
                mail_line = mail_brief["headline"].split(" – ")[0]
                text = f"{text.rstrip('.')}. Mail: {mail_line}." if text else f"Mail: {mail_line}."
            try:                                      # det, Stabschefen har fundet, som de andre påmindelser ikke dækker
                from app.personal import reports, service as personal
                more = reports.brief_addition(await personal.listing(db))
                text = " ".join(x for x in (text, more) if x) or None
            except Exception as e:  # noqa: BLE001 – morgenbriefen skal komme alligevel
                log.info("Anbefalinger er ikke med i briefen for bruger %s: %s", uid, type(e).__name__)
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
    res = {"users": 0, "briefs": 0, "reminders": 0}
    for uid in uids:
        try:
            r = await run_for_user(uid, now)
        except Exception as e:  # noqa: BLE001 – én brugers fejl må ikke stoppe de andre
            log.warning("Proaktiv kørsel fejlede for bruger %s: %s", uid, e)
            continue
        res["users"] += 1
        res["briefs"] += int(r["brief"])
        res["reminders"] += r["reminders"]
    return res
