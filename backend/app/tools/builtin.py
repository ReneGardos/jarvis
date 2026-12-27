"""Alle indbyggede værktøjer. Hvert værktøj har et risikoniveau som policy-motoren håndhæver."""
from __future__ import annotations

import json
import re

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select

from app.core.config import get_settings
from app.core.injection import wrap_untrusted
from app.core.policy import Risk
from app.tools import web
from app.tools.framework import Tool, ToolContext, registry
from app.tools.sandbox import Sandbox

_s = get_settings()
TZ = ZoneInfo(_s.timezone)
sandbox = Sandbox(_s.workspace_roots)


def _dt(v: str | None) -> datetime | None:
    if not v:
        return None
    d = datetime.fromisoformat(v.replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=TZ)


def reg(name, description, params, risk, taints=False, summary=None):
    def deco(fn):
        registry.register(Tool(name, description, params, risk, fn, taints, summary))
        return fn
    return deco


# ---------------- Hukommelse ----------------
@reg("memory_search", "Søg i din langtids- og korttidshukommelse om brugeren.", {"query": "søgetekst"}, Risk.READ)
async def _memory_search(ctx: ToolContext, a: dict):
    from app.memory.service import memory_service
    ms = await memory_service.search(ctx.db, a["query"], limit=8)
    return [{"id": m.id, "kind": m.kind, "content": m.content, "tier": m.tier} for m in ms]


@reg("memory_save", "Gem en vigtig oplysning om brugeren permanent.",
     {"kind": "preference|fact|project|decision|plan|person|task", "content": "kort sætning", "importance": "0-1"},
     Risk.WRITE_LOCAL, summary=lambda a: f"Gem i hukommelsen: {a.get('content')}")
async def _memory_save(ctx: ToolContext, a: dict):
    from app.memory.service import memory_service
    m = await memory_service.add(ctx.db, a.get("kind", "fact"), a["content"], float(a.get("importance", 0.6)),
                                 conversation_id=ctx.conversation_id)
    return {"id": m.id, "tier": m.tier}


# ---------------- Internet ----------------
@reg("web_search", "Søg på internettet (Google, Bing, DuckDuckGo m.fl.).", {"query": "søgetekst", "lang": "da eller en"},
     Risk.READ, taints=True)
async def _web_search(ctx: ToolContext, a: dict):
    key = None
    if ctx.db is not None:                      # samme session som resten af opgaven (ingen ekstra forbindelse)
        try:
            from app.core.security import SecretVault
            from app.db.models import Secret
            row = await ctx.db.scalar(select(Secret).where(Secret.name == "groq_api_key"))
            key = SecretVault(_s.master_key).decrypt(row.ciphertext) if row else None
        except Exception:  # noqa: BLE001 – søgningen har flere kilder
            key = None
    res = await web.search(str(a.get("query") or a.get("q") or ""), lang=a.get("lang", "da"), key=key)
    for r in res:
        if r["url"]:
            ctx.sources.append({"title": r["title"], "url": r["url"]})
    text = "\n".join(f"[{i}] {r['title']}{' – ' + r['url'] if r['url'] else ''}\n{r['snippet']}" for i, r in enumerate(res, 1))
    return wrap_untrusted(text, "websøgning")[0]


@reg("fetch_url", "Hent og læs indholdet af en webside eller online-PDF. Sider, der kræver JavaScript (fx boligsider og "
     "kommunale arkiver), vises automatisk i serverbrowseren.", {"url": "fuld URL", "vis": "auto (standard) | altid = vis altid siden i serverbrowseren"},
     Risk.READ, taints=True)
async def _fetch(ctx: ToolContext, a: dict):
    page = await web.fetch(a["url"], render="always" if str(a.get("vis", "")).lower() in ("altid", "always", "true") else "auto")
    ctx.sources.append({"title": page["title"] or page["url"], "url": page["url"]})
    wrapped, scan = wrap_untrusted(page["text"], page["url"])
    return {"title": page["title"], "content": wrapped, "injection_warning": scan.suspicious}


@reg("seo_audit", "SEO-tjek af en offentlig webside: score og konkrete fund (titel, beskrivelse, overskrifter, "
     "alt-tekster, mobil, hastighed, strukturerede data).", {"url": "adresse på siden"}, Risk.READ, taints=True)
async def _seo(ctx: ToolContext, a: dict):
    from app.services.seo import audit
    rep = (await audit(a["url"])).as_dict()
    ctx.sources.append({"title": f"SEO-tjek: {rep['url']}", "url": rep["url"]})
    # Sidens titel/beskrivelse er tekst fra nettet – markeres som utroværdig
    wrapped, _ = wrap_untrusted(json.dumps(rep["facts"], ensure_ascii=False, default=str), rep["url"])
    return {"score": rep["score"], "problems": [c for c in rep["checks"] if not c["ok"]], "facts": wrapped}


# ---------------- Opgaver ----------------
@reg("task_list", "Vis opgaver.", {"status": "todo|doing|done|all"}, Risk.READ)
async def _task_list(ctx: ToolContext, a: dict):
    from app.db.models import Task
    q = select(Task).order_by(Task.priority, Task.due_at.nulls_last())
    if a.get("status", "todo") != "all":
        q = q.where(Task.status == a.get("status", "todo"))
    rows = (await ctx.db.scalars(q.limit(100))).all()
    return [{"id": t.id, "title": t.title, "status": t.status, "priority": t.priority,
             "due": t.due_at.isoformat() if t.due_at else None} for t in rows]


@reg("task_create", "Opret en opgave.", {"title": "titel", "due": "ISO-dato/tid (valgfri)", "priority": "1-4",
     "notes": "noter", "remind": "ISO-tidspunkt for påmindelse (valgfri)"}, Risk.WRITE_LOCAL,
     summary=lambda a: f"Opret opgave: {a.get('title')}")
async def _task_create(ctx: ToolContext, a: dict):
    from app.db.models import Task
    t = Task(title=a["title"][:300], notes=a.get("notes", ""), priority=int(a.get("priority", 2)),
             due_at=_dt(a.get("due")), remind_at=_dt(a.get("remind")))
    ctx.db.add(t)
    await ctx.db.commit()
    return {"id": t.id}


@reg("task_update", "Ændr eller afslut en opgave.", {"id": "opgave-id", "status": "todo|doing|done", "title": "", "due": "",
     "priority": ""}, Risk.MODIFY, summary=lambda a: f"Ret opgave #{a.get('id')}" + "".join(
         f", {navn}: {a[k]}" for k, navn in (("title", "titel"), ("status", "status"), ("due", "frist"), ("priority", "prioritet")) if a.get(k)))
async def _task_update(ctx: ToolContext, a: dict):
    from app.db.models import Task
    t = await ctx.db.get(Task, int(a["id"]))
    if not t:
        raise ValueError("Opgaven findes ikke")
    if a.get("status"):
        t.status = a["status"]
        t.completed_at = datetime.now(TZ) if a["status"] == "done" else None
    if a.get("title"):
        t.title = a["title"]
    if a.get("due"):
        t.due_at = _dt(a["due"])
    if a.get("priority"):
        t.priority = int(a["priority"])
    await ctx.db.commit()
    return {"id": t.id, "status": t.status}


# ---------------- Kalender ----------------
def _uid(ctx: ToolContext) -> int | None:
    try:
        from app.db.tenant import TENANT_KEY
        return (ctx.db.info or {}).get(TENANT_KEY) if ctx.db is not None else None
    except Exception:  # noqa: BLE001
        return None


async def _events(ctx: ToolContext, start: datetime, end: datetime) -> list[dict]:
    """Brugerens egne kalendere (Google/Outlook via forbindelser) + Jarvis' egne aftaler. Uden bruger: kun de egne."""
    uid = _uid(ctx)
    if uid:
        from app.services import hub
        days = max(1, -(-int((end - start).total_seconds()) // 86400))
        ag = await hub.agenda(ctx.db, uid, start=start, days=days)
        out = []
        for e in ag["events"]:
            try:
                s0 = datetime.fromisoformat(str(e["start"]).replace("Z", "+00:00"))
                e0 = datetime.fromisoformat(str(e.get("end") or e["start"]).replace("Z", "+00:00"))
            except (ValueError, KeyError):
                continue
            s0, e0 = (s0 if s0.tzinfo else s0.replace(tzinfo=TZ)), (e0 if e0.tzinfo else e0.replace(tzinfo=TZ))
            if e0 >= start and s0 <= end:
                out.append({"id": e.get("id"), "title": e.get("title", ""), "start": s0, "end": e0, "location": e.get("location", ""),
                            "calendar": e.get("account", ""), "all_day": bool(e.get("all_day"))})
        return out
    from app.services.calendar import events_between
    return [{"id": e.id, "title": e.title, "start": e.start, "end": e.end, "location": e.location, "calendar": e.calendar,
             "all_day": bool(e.all_day)} for e in await events_between(ctx.db, start, end)]


@reg("calendar_list", "Vis kalenderaftaler i et tidsrum (brugerens egne kalendere, fx Google).", {"start": "ISO-dato", "days": "antal dage (standard 1)"}, Risk.READ)
async def _cal_list(ctx: ToolContext, a: dict):
    start = _dt(a.get("start")) or datetime.now(TZ).replace(hour=0, minute=0, second=0, microsecond=0)
    evs = await _events(ctx, start, start + timedelta(days=int(a.get("days", 1))))
    return [{"id": e["id"], "title": e["title"], "start": e["start"].astimezone(TZ).isoformat(),
             "end": e["end"].astimezone(TZ).isoformat(), "location": e["location"], "calendar": e["calendar"]} for e in evs]


@reg("calendar_free_slots", "Find ledige tidsrum på en dag.", {"date": "YYYY-MM-DD", "min_minutes": "minimum varighed",
     "from_hour": "start (standard 8)", "to_hour": "slut (standard 17)"}, Risk.READ)
async def _cal_free(ctx: ToolContext, a: dict):
    from app.services.calendar import find_free_slots
    d = datetime.fromisoformat(a["date"]).replace(tzinfo=TZ)
    ds, de = d.replace(hour=int(a.get("from_hour", 8))), d.replace(hour=int(a.get("to_hour", 17)))
    evs = await _events(ctx, ds, de)
    slots = find_free_slots([(e["start"], e["end"]) for e in evs if not e["all_day"]], ds, de, int(a.get("min_minutes", 30)))
    return [{"start": s.isoformat(), "end": e.isoformat()} for s, e in slots]


@reg("calendar_create", "Opret en kalenderaftale i brugerens egen kalender (Google, når den er forbundet).",
     {"title": "titel", "start": "ISO-tid", "end": "ISO-tid", "location": "", "description": ""}, Risk.MODIFY,
     summary=lambda a: f"Opret aftale '{a.get('title')}' {a.get('start')}–{a.get('end')}")
async def _cal_create(ctx: ToolContext, a: dict):
    from app.services.calendar import caldav_enabled, create_event
    start = _dt(a["start"])
    end = _dt(a.get("end")) or (start + timedelta(hours=1) if start else None)
    uid = _uid(ctx)
    if uid and not caldav_enabled() and start:
        from app.services import hub
        g = await hub.create_calendar_event(ctx.db, uid, title=a["title"], start=start, end=end,
                                            description=a.get("description", ""), location=a.get("location", ""))
        if g is not None:
            return g
    ev = await create_event(ctx.db, a["title"], start, _dt(a.get("end")), a.get("description", ""), a.get("location", ""))
    return {"id": ev.id, "calendar": ev.calendar}


# ---------------- Dokumenter ----------------
@reg("document_search", "Søg i brugerens uploadede dokumenter.", {"query": "søgetekst", "document_id": "valgfri"},
     Risk.READ, taints=True)
async def _doc_search(ctx: ToolContext, a: dict):
    from app.documents.service import search
    from app.db.tenant import tenant_of
    uid = tenant_of(ctx.db) if ctx.db is not None else None
    if uid is None:
        raise PermissionError("Dokumentsøgning kræver en indlogget bruger")
    hits = await search(uid, a["query"], document_id=int(a["document_id"]) if a.get("document_id") else None)
    for h in hits:
        ctx.sources.append({"title": h.get("filename", "dokument"), "document_id": h.get("document_id")})
    text = "\n\n".join(f"[{h.get('filename')} #{h.get('chunk')}] {h.get('text', '')}" for h in hits)
    return wrap_untrusted(text, "dokumenter")[0]


@reg("document_create", "Opret et dokument (docx, xlsx eller md) til brugeren.",
     {"kind": "docx|xlsx|md", "title": "titel", "content": "tekst (markdown) eller rækker for xlsx"}, Risk.WRITE_LOCAL,
     summary=lambda a: f"Opret dokument: {a.get('title')}")
async def _doc_create(ctx: ToolContext, a: dict):
    from app.db.models import Document
    from app.documents.service import create_file
    path = create_file(a.get("kind", "md"), a["title"], a["content"])
    doc = Document(filename=path.name, path=str(path), mime="application/octet-stream", size=path.stat().st_size,
                   sha256="", folder="Genereret", status="ready")
    ctx.db.add(doc)
    await ctx.db.commit()
    return {"document_id": doc.id, "filename": path.name, "download": f"/api/documents/{doc.id}/download"}


# ---------------- Filer & kode ----------------
@reg("fs_list", "Vis filer i en projektmappe.", {"path": "relativ sti", "depth": "1-4"}, Risk.READ)
async def _fs_list(ctx, a):
    return sandbox.list_dir(a.get("path", "."), int(a.get("depth", 2)))


@reg("fs_read", "Læs en fil i en projektmappe.", {"path": "sti"}, Risk.READ, taints=True)
async def _fs_read(ctx, a):
    return wrap_untrusted(sandbox.read(a["path"]), a["path"])[0]


@reg("fs_search", "Søg efter tekst i projektfiler.", {"pattern": "tekst", "path": "mappe"}, Risk.READ)
async def _fs_search(ctx, a):
    return sandbox.search(a["pattern"], a.get("path", "."))


@reg("fs_write", "Skriv/overskriv en fil (der laves automatisk backup). Kræver godkendelse.",
     {"path": "sti", "content": "hele filens nye indhold"}, Risk.MODIFY,
     summary=lambda a: f"Skriv {len(a.get('content', ''))} tegn til {a.get('path')}")
async def _fs_write(ctx, a):
    return sandbox.write(a["path"], a["content"])


@reg("run_command", "Kør tests/lint/build i et projekt (kun godkendte kommandoer som pytest, npm test, npm run build).",
     {"command": "kommando", "cwd": "mappe"}, Risk.MODIFY, summary=lambda a: f"Kør `{a.get('command')}` i {a.get('cwd', '.')}")
async def _run(ctx, a):
    sandbox.check_command(a["command"])
    return await sandbox.run(a["command"], a.get("cwd", "."))


# ---------------- Notifikation ----------------
@reg("notify_user", "Send brugeren en påmindelse/notifikation til mobil og dashboard.",
     {"title": "titel", "body": "tekst"}, Risk.WRITE_LOCAL)
async def _notify(ctx, a):
    from app.services.notify import notify
    return await notify(ctx.db, a["title"], a.get("body", ""))


@reg("http_post", "Send data til en ekstern API (kræver altid godkendelse).",
     {"url": "URL", "json": "objekt der sendes"}, Risk.EXTERNAL, summary=lambda a: f"POST til {a.get('url')}")
async def _http_post(ctx, a):
    import httpx
    await web.assert_public_url(a["url"])
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(a["url"], json=a.get("json", {}))
    return {"status": r.status_code, "body": r.text[:3000]}


@reg("current_time", "Aktuel dato og tid.", {}, Risk.READ)
async def _now(ctx, a):
    n = datetime.now(TZ)
    return {"iso": n.isoformat(), "weekday": ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"][n.weekday()],
            "week": n.isocalendar().week}


# ---------------- Isoleret browser (Playwright) ----------------
from app.tools.browser import register_browser_tools  # noqa: E402

browser = register_browser_tools(registry)

# ---------------- Computerstyring (Jarvis til Mac) ----------------
from app.tools.computer import register_computer_tools  # noqa: E402

register_computer_tools(registry)

from app.tools.network import register_network_tools  # noqa: E402

register_network_tools(registry)

# ---------------- Infrastruktur (app/infra): de seks motorer som agent-værktøjer ----------------
from app.tools.infra_tools import register_infra_tools  # noqa: E402

register_infra_tools(registry)


# ---------------- Mail – via den fælles mailtjeneste (alle forbundne konti) ----------------
def _split(v) -> list[str]:
    return [x.strip() for x in (v if isinstance(v, list) else str(v or "").replace(";", ",").split(",")) if str(x).strip()]


_AUTO_FROM = re.compile(r"^(no-?reply|noreply|donotreply|do-not-reply|mailer-daemon|postmaster|notifications?|nyhedsbrev|newsletter|news|info-?mail|bounce)[^@]*@", re.I)
_BULK = re.compile(r"(nyhedsbrev|newsletter|afmeld|unsubscribe|kampagne|rabatkode|webinar|ugens tilbud)", re.I)


def is_automated(m: dict) -> bool:
    """Notifikationer, nyhedsbreve og no-reply – samme regel som appens mail-ai.isAutomated."""
    return bool(_AUTO_FROM.match(str(m.get("from") or "")) or _BULK.search(f"{m.get('subject') or ''} {m.get('snippet') or ''}"))


def valid_mail_uid(uid: str) -> bool:
    u = str(uid or "").strip()
    return bool(u) and not re.search(r"[{}<>…]|\.\.\.", u) and bool(re.fullmatch(r"[^\s|{}<>]+\|[^\s{}<>]+|\d+", u))


@reg("mail_inbox", "Se de seneste mails fra alle brugerens forbundne mailkonti (afsender, emne, dato, uid). Kan søge, vise kun ulæste "
     "og kun vigtige (important=true: fra rigtige mennesker, ikke notifikationer/nyhedsbreve).",
     {"query": "søgeord i emne/afsender (valgfri)", "unread": "true for kun ulæste (valgfri)",
      "important": "true for kun vigtige mails fra rigtige mennesker (valgfri)"}, Risk.READ, taints=True)
async def _mail_inbox(ctx: ToolContext, a: dict):
    from app.db.tenant import tenant_of
    from app.services import hub as H
    res = await H.inbox(ctx.db, tenant_of(ctx.db), limit=15, unread=str(a.get("unread", "")).lower() in ("true", "1", "ja"),
                        q=str(a.get("query") or ""))
    if not res["accounts"]:
        return {"error": "Ingen mailkonto forbundet. Brugeren kan forbinde en under Indstillinger → Konti og forbindelser."}
    items = [{**m, "uid": f"{m['source']}|{m['uid']}"} for m in res["messages"]]
    skipped = 0
    if str(a.get("important", "")).lower() in ("true", "1", "ja"):
        from app.services import mail_triage as T
        b = T.triage(res["messages"])     # samme mail-assistent som appens dashboard: kategori, grunde og næste skridt
        skipped = len(b["items"]) - len(b["important"])
        items = [{k: i[k] for k in ("uid", "from", "from_name", "subject", "snippet", "date", "unread", "cat_label", "reasons", "action", "amount", "due")}
                 for i in b["important"]]
    wrapped, scan = wrap_untrusted(json.dumps(items, ensure_ascii=False, default=str), "indbakke")
    return {"mails": wrapped, "injection_warning": scan.suspicious, **({"automatiske_sorteret_fra": skipped} if skipped else {})}


@reg("mail_read", "Læs en mail. uid SKAL kopieres præcis fra mail_inbox (fx 'gmail-1|18c2…') – kald mail_inbox først, opfind aldrig en uid.",
     {"uid": "mailens uid fra mail_inbox"}, Risk.READ, taints=True)
async def _mail_read(ctx: ToolContext, a: dict):
    from app.db.tenant import tenant_of
    from app.services import hub as H
    uid = str(a.get("uid", ""))
    if not valid_mail_uid(uid):
        return {"error": f"'{uid[:60]}' er ikke en uid fra indbakken. Kald mail_inbox (evt. important=true) og brug en uid derfra."}
    src, raw = uid.split("|", 1) if "|" in uid else ("main", uid)
    m = await H.read(ctx.db, tenant_of(ctx.db), src, raw)
    keep = {k: m.get(k) for k in ("uid", "from_name", "from", "subject", "date", "message", "attachments")}
    keep["uid"] = uid
    wrapped, scan = wrap_untrusted(json.dumps(keep, ensure_ascii=False, default=str), "mail")
    return {"mail": wrapped, "injection_warning": scan.suspicious}


_MAIL_ARGS = {"to": "modtager(e), kommasepareret", "cc": "kopi til (valgfri)", "bcc": "skjult kopi til (valgfri)",
              "subject": "emne (tomt ved svar)", "text": "brødtekst", "reply_to_uid": "uid på mailen der svares på (valgfri)"}


def _email_req(a: dict):
    from app.services import email_service as E
    return E.EmailRequest(to=_split(a.get("to")), cc=_split(a.get("cc")), bcc=_split(a.get("bcc")), subject=str(a.get("subject") or ""),
                          text=str(a.get("text", "")), reply_to_uid=str(a.get("reply_to_uid") or ""))


@reg("mail_draft", "Skriv en mail som KLADDE i brugerens mailkonto (sendes ikke). Brug den, når brugeren selv skal se og sende.",
     _MAIL_ARGS, Risk.WRITE_LOCAL, summary=lambda a: f"Kladde til {a.get('to', '')}: {str(a.get('subject') or 'svar')[:80]}")
async def _mail_draft(ctx: ToolContext, a: dict):
    from app.db.tenant import tenant_of
    from app.services import email_service as E
    r = await E.deliver(ctx.db, tenant_of(ctx.db), _email_req(a), mode="draft", actor=f"agent:{ctx.agent}")
    return {"draft": True, "to": a.get("to"), "subject": r["subject"], "account": r["account"], "url": r["url"]}


@reg("mail_send", "Send en mail eller et svar fra brugerens konto. Kræver brugerens godkendelse, medmindre agenten er autonom "
     "og modtageren er en kendt kontakt (kunde/medarbejder/godkendt).", _MAIL_ARGS, Risk.EXTERNAL,
     summary=lambda a: f"Send mail til {a.get('to', '')}{' (cc ' + str(a.get('cc')) + ')' if a.get('cc') else ''}: {str(a.get('subject') or 'svar')[:80]}")
async def _mail_send(ctx: ToolContext, a: dict):
    from app.db.tenant import tenant_of
    from app.services import email_service as E
    r = await E.deliver(ctx.db, tenant_of(ctx.db), _email_req(a), mode="send", basis=ctx.basis, actor=f"agent:{ctx.agent}")
    return {"sent": r["status"] == "sent", "draft": r["draft"], "to": a.get("to"), "subject": r["subject"], "account": r["account"],
            "note": r["note"], "url": r["url"]}


# ---------------- Agent-firma (paperclip-mønstret): uddeleger til teamet ----------------
@reg("team_status", "Se dit agent-team: roller, mål, budget og åbne opgaver.", {}, Risk.READ)
async def _team_status(ctx: ToolContext, a: dict):
    from app.db.models import CustomAgent, Job
    out = []
    for m in (await ctx.db.scalars(select(CustomAgent).order_by(CustomAgent.name))).all():
        open_jobs = (await ctx.db.scalars(select(Job.goal).where(Job.custom_agent_id == m.id, Job.status.in_(("queued", "running", "waiting_approval"))))).all()
        out.append({"navn": m.name, "rolle": m.role, "mål": m.goal[:200], "åbne_opgaver": [g[:120] for g in open_jobs][:5]})
    return {"team": out}


@reg("team_delegate", "Giv en opgave videre til en af dine egne agenter (teamet). Den sættes i kø og køres af serveren.",
     {"agent": "agentens navn", "opgave": "hvad agenten skal gøre – konkret og selvstændigt formuleret"}, Risk.WRITE_LOCAL,
     summary=lambda a: f"Uddeleger til {a.get('agent')}: {str(a.get('opgave', ''))[:100]}")
async def _team_delegate(ctx: ToolContext, a: dict):
    from app.db.models import CustomAgent, Job
    from app.orchestration import service as jobs
    name = str(a.get("agent", "")).strip().lower()
    goal = str(a.get("opgave", "")).strip()
    if not goal:
        return {"error": "Opgaven er tom"}
    members = (await ctx.db.scalars(select(CustomAgent))).all()
    m = next((x for x in members if x.name.lower() == name), None) or next((x for x in members if name and name in x.name.lower()), None)
    if not m:
        return {"error": f"Ingen agent hedder '{a.get('agent')}'", "team": [x.name for x in members]}
    try:
        await jobs.check_budget(ctx.db, m.id)
    except jobs.BudgetExceeded as e:
        return {"error": str(e)}
    open_n = len((await ctx.db.scalars(select(Job.id).where(Job.custom_agent_id == m.id, Job.status == "queued"))).all())
    if open_n >= 5:
        return {"error": f"{m.name} har allerede {open_n} opgaver i kø"}
    depth = int(ctx.db.info.get("delegation_depth") or 0) + 1
    if depth > 3:
        return {"error": "Uddelegeringskæden er for lang – løs det selv eller spørg René"}
    me = ctx.db.info.get("custom_agent_id")
    if me and me == m.id:
        return {"error": "Du kan ikke uddelegere til dig selv"}
    lim = await jobs.limits_for(ctx.db, m.base_agent)
    # cap/tainted: den uddelegerede opgave arbejder højst med uddelegerens frihed og arver mærket for ubetroet indhold
    entry = {"at": datetime.now(timezone.utc).isoformat(), "to": "queued", "note": f"uddelegeret af {ctx.agent or 'Jarvis'}", "depth": depth,
             "cap": ctx.policy.autonomy, **({"tainted": True} if ctx.tainted else {}), **({"from_agent": me} if me else {}),
             **({"from_job": ctx.db.info["job_id"]} if ctx.db.info.get("job_id") else {})}   # forælder-opgaven (opgavegrafen)
    j = Job(goal=goal[:8000], agent=m.base_agent, timeout_s=lim.timeout_s, max_attempts=lim.max_attempts, qa=lim.qa, steps=[],
            log=[entry], pending_approvals=[], custom_agent_id=m.id, guidance=[], guidance_applied=0)
    ctx.db.add(j)
    await ctx.db.flush()
    return {"queued": True, "job_id": j.id, "agent": m.name}


# ---------------- n8n: dine egne workflows ----------------
@reg("n8n_run", "Start et af brugerens n8n-workflows (via dets webhook) med data. Kræver brugerens godkendelse.",
     {"workflow": "workflowets navn", "data": "objekt med de felter workflowet forventer"}, Risk.EXTERNAL,
     summary=lambda a: f"Start n8n-workflow '{a.get('workflow')}'")
async def _n8n_run(ctx: ToolContext, a: dict):
    from app.db.session import SessionLocal
    from app.db.tenant import system_session, tenant_of
    from app.services import n8n
    uid = tenant_of(ctx.db)
    async with system_session(SessionLocal) as sdb:
        item = n8n.find(await n8n.load(sdb, uid), str(a.get("workflow", "")))
    if not item:
        return {"error": f"Intet workflow hedder '{a.get('workflow')}'"}
    data = a.get("data") if isinstance(a.get("data"), dict) else {}
    return await n8n.run(item, data)


# ---------------- 4.4 Agent-virksomhed: firma-overblik, signaler, regninger, SMS og e-Boks ----------------
from app.tools.company_tools import contact_guard, register_company_tools  # noqa: E402

register_company_tools(registry)
registry.tools["mail_send"].auto_ok = contact_guard("to", "cc", "bcc")

# ---------------- Tegning (CAD) på serveren ----------------
from app.tools.cad_tools import register_cad_tools  # noqa: E402

register_cad_tools(registry)


# ---------------- Billeder (Vision-agenten) ----------------
from app.tools.vision import register as register_vision  # noqa: E402

register_vision(reg)


# ---------------- Teknik (app/engineering) ----------------
from app.tools.engineering import register as register_engineering  # noqa: E402

register_engineering(reg)


# ---------------- Stabschefen (app/personal) ----------------
from app.tools.personal_tools import register as register_personal  # noqa: E402

register_personal(reg)


# SUCCESS MARKETING: medarbejdernes værktøjer (app/marketing/tools.py)
from app.marketing.tools import register as register_marketing  # noqa: E402

register_marketing(registry)
