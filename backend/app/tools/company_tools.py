"""4.4 værktøjer til agent-virksomheden: overblik over firmaet, signaler, regninger, SMS og e-Boks.

Data om kunder, fakturaer og besøg kommer fra appens synkroniserede samlinger (sync_docs), så agenterne ser det
samme som René. Regninger, agenterne finder (mail/e-Boks), lægges i samlingen "bills" og dukker op i appen ved næste
synkronisering. Betalinger udføres ALDRIG af Jarvis – regningen lægges klar med FI-kode, beløb og dato.
"""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

from sqlalchemy import select

from app.core.injection import wrap_untrusted
from app.core.policy import Risk
from app.tools.framework import Tool, ToolContext


async def add_to_collection(db, col: str, item: dict, key: str = "id") -> dict:
    """Læg et element i en synkroniseret samling (rev tælles op, så appen fletter det ind)."""
    from app.db.models import SyncDoc
    d = await db.scalar(select(SyncDoc).where(SyncDoc.collection == col).with_for_update())
    if d is None:
        d = SyncDoc(collection=col, rev=0, data=[], bytes=0)
        db.add(d)
    data = list(d.data or [])
    if any(str(x.get(key)) == str(item.get(key)) for x in data if isinstance(x, dict)):
        return {"duplicate": True}
    data.insert(0, item)
    d.data = data
    d.rev = (d.rev or 0) + 1
    d.bytes = len(json.dumps(data, ensure_ascii=False, default=str).encode())
    await db.flush()
    return {"added": True}


def contact_guard(*fields: str):
    """Vagt til autonom afsendelse: ALLE modtagere (også CC/BCC) skal være kendte kontakter, og dagsloftet må ikke være nået."""
    async def guard(ctx: ToolContext, a: dict) -> tuple[bool, str]:
        from app.db.tenant import tenant_of
        from app.services import company as C
        vals = []
        for f in fields:
            v = a.get(f, "")
            vals += [str(x) for x in v] if isinstance(v, list) else str(v or "").replace(";", ",").split(",")
        to = [C.norm_contact(x) for x in vals if x.strip()]
        if not to:
            return False, "ingen modtager"
        known = await C.known_contacts(ctx.db)
        unknown = [x for x in to if x not in known]
        if unknown:
            return False, f"ukendt modtager: {', '.join(unknown)[:120]}"
        n = await C.auto_sent_today(ctx.db, tenant_of(ctx.db), datetime.now(timezone.utc))
        if n >= C.AUTO_DAILY_CAP:
            return False, f"dagsloftet på {C.AUTO_DAILY_CAP} selvstændige handlinger er nået"
        return True, f"kendt modtager ({n + 1}/{C.AUTO_DAILY_CAP} i dag)"
    return guard


async def _company_status(ctx: ToolContext, a: dict):
    from app.services import company as C
    rows = await C.agent_rows(ctx.db)
    from app.db.models import Job
    out = []
    for r in rows:
        open_jobs = (await ctx.db.scalars(select(Job.goal).where(Job.custom_agent_id == r["id"],
                                                                Job.status.in_(("queued", "running", "waiting_approval"))))).all()
        out.append({"navn": r["name"], "afdeling": r["dept"], "rolle": r["role"], "autonomi": C.AUTONOMY.get(r["autonomy"], r["autonomy"]),
                    "åbne_opgaver": [g[:100] for g in open_jobs][:4]})
    missing = [d.name for d in C.DEPARTMENTS if d.key not in {r["dept"] for r in rows}]
    return {"afdelinger": out, "ubesatte_poster": missing[:20]}


async def _signals_list(ctx: ToolContext, a: dict):
    from app.services import company as C
    sigs = C.signals(await C.load_docs(ctx.db), datetime.now(timezone.utc))
    dept = str(a.get("afdeling") or "").strip().lower()
    return {"signaler": [s for s in sigs if not dept or s["dept"] == dept][:20]}


async def _business_overview(ctx: ToolContext, a: dict):
    from app.services import company as C
    docs = await C.load_docs(ctx.db)
    inv = docs.get("business.invoices") or []
    total = lambda i: round(C._amount(i))  # noqa: E731
    month = datetime.now(timezone.utc).date().isoformat()[:7]
    cust = {c.get("id"): c.get("navn") for c in docs.get("business.customers") or []}
    unpaid = [i for i in inv if i.get("status") == "sendt"]
    return {
        "kunder": len(cust), "medarbejdere": len(docs.get("business.employees") or []),
        "omsaetning_maaned_inkl_moms": sum(total(i) for i in inv if str(i.get("dato", ""))[:7] == month and i.get("status") != "kladde"),
        "ubetalte": [{"nr": i.get("nr"), "kunde": cust.get(i.get("kunde")), "beloeb": total(i), "dato": i.get("dato")} for i in unpaid[:15]],
        "kladder": [{"nr": i.get("nr"), "kunde": cust.get(i.get("kunde")), "beloeb": total(i)} for i in inv if i.get("status") == "kladde"][:10],
        "besoeg_planlagt": sum(1 for j in docs.get("business.jobs") or [] if j.get("status") == "planlagt"),
        "besoeg_udfoert_ikke_faktureret": sum(1 for j in docs.get("business.jobs") or [] if j.get("status") == "udført"),
    }


async def _bills_list(ctx: ToolContext, a: dict):
    from app.services import company as C
    bills = (await C.load_docs(ctx.db)).get("bills") or []
    show = str(a.get("status") or "ubetalt")
    rows = [b for b in bills if show == "alle" or (b.get("status") != "betalt") == (show != "betalt")]
    return {"regninger": rows[:30], "note": "Jarvis betaler aldrig selv. Brugeren betaler i bankappen eller e-Boks med FI-koden."}


async def _bill_add(ctx: ToolContext, a: dict):
    from app.services import company as C
    parsed = C.parse_bill(str(a.get("tekst") or ""))
    try:
        beloeb = float(a.get("beloeb") or parsed.get("beloeb") or 0)
    except (TypeError, ValueError):
        beloeb = 0.0
    item = {"id": "b" + uuid.uuid4().hex[:10], "kreditor": str(a.get("kreditor") or "Regning")[:120], "beloeb": beloeb,
            "forfald": str(a.get("forfald") or parsed.get("forfald") or "")[:10], "fi": str(a.get("fi") or parsed.get("fi") or "")[:60],
            "kilde": str(a.get("kilde") or "agent")[:40], "note": str(a.get("note") or "")[:300], "status": "ubetalt",
            "createdAt": int(datetime.now(timezone.utc).timestamp() * 1000)}
    if not item["beloeb"] and not item["fi"]:
        return {"error": "Fandt hverken beløb eller FI-kode – spørg brugeren i stedet for at gætte"}
    r = await add_to_collection(ctx.db, "bills", item)
    return {**r, "regning": item}


def _device_tool(action: str):
    """Handlinger på Mac'en (SMS via Beskeder, e-Boks-mappe)."""
    from app.tools.computer import _handler
    inner = _handler([action])

    async def run(ctx: ToolContext, a: dict):
        r = await inner(ctx, {**a, "action": action})
        if action in ("sms_read", "eboks_list") and r.get("ok"):
            wrapped, scan = wrap_untrusted(json.dumps(r.get("result"), ensure_ascii=False, default=str), action)
            return {"data": wrapped, "injection_warning": scan.suspicious}
        return r
    return run


async def _team_ask(ctx: ToolContext, a: dict):
    from app.services import teamwork as T
    qs = a.get("spørgsmål") or a.get("questions")
    if not qs and a.get("agent"):
        qs = [{"agent": a.get("agent"), "opgave": a.get("opgave") or a.get("spørgsmål_tekst") or a.get("question")}]
    if not isinstance(qs, list) or not qs:
        return {"error": 'Brug {"spørgsmål":[{"agent":"bogholder","opgave":"…"}]}'}
    if int(ctx.db.info.get("delegation_depth") or 0) >= T.MAX_DEPTH:
        return {"error": "Kæden er for lang – svar selv med det du ved"}
    return {"svar": await T.ask(ctx, [q for q in qs if isinstance(q, dict)])}


async def _board_post(ctx: ToolContext, a: dict):
    from app.db.models import CustomAgent
    from app.services import teamwork as T
    me = await ctx.db.get(CustomAgent, ctx.db.info.get("custom_agent_id")) if ctx.db.info.get("custom_agent_id") else None
    return await T.post(ctx.db, me.name if me else (ctx.agent or "Jarvis"), str(a.get("tekst") or a.get("text") or ""),
                        str(a.get("type") or "note"), ctx.db.info.get("job_id"), (me.icon if me else "") or "")


async def _board_read(ctx: ToolContext, a: dict):
    from app.services import teamwork as T
    items = await T.board_items(ctx.db, max(1, min(int(a.get("antal") or 15), 50)))
    q = str(a.get("søg") or "").lower()
    rows = [x for x in items if not q or q in (x.get("text", "") + x.get("agent", "")).lower()]
    wrapped, scan = wrap_untrusted(json.dumps(rows, ensure_ascii=False), "tavlen")
    return {"tavle": wrapped, "injection_warning": scan.suspicious}


def register_company_tools(registry) -> None:
    from app.services.beskeder import action_text

    def add(name, desc, params, risk, fn, taints=False, summary=None, auto_ok=None):
        registry.register(Tool(name, desc, params, risk, fn, taints, summary, auto_ok))

    add("team_ask", "Spørg en eller flere kolleger i agent-firmaet på én gang. De arbejder parallelt med deres egne værktøjer og svarer "
        "tilbage med det samme – brug det når en anden afdeling ved mere (fx bogholderen om tal, kundeservice om en kunde).",
        {"spørgsmål": '[{"agent":"navn eller post","opgave":"hvad de skal finde ud af/gøre"}] (højst 4)'}, Risk.READ, _team_ask)
    add("board_post", "Skriv på firmaets fælles tavle: resultater, beslutninger, problemer eller spørgsmål til René. Alle agenter og René ser den.",
        {"tekst": "kort og konkret", "type": "result|decision|question|problem|note"}, Risk.WRITE_LOCAL, _board_post,
        summary=lambda a: action_text("board_post", a))
    add("board_read", "Læs firmaets fælles tavle (hvad kollegerne har gjort og besluttet).", {"antal": "standard 15", "søg": "valgfrit ord"},
        Risk.READ, _board_read, taints=True)
    add("company_status", "Se hele agent-virksomheden: afdelinger, autonomi, åbne opgaver og ubesatte poster.", {}, Risk.READ, _company_status)
    add("signals_list", "Se hvad Jarvis har opdaget, der kræver handling (ubetalte fakturaer, besøg uden medarbejder, regninger …).",
        {"afdeling": "fx bogholder, drift, salg (valgfri)"}, Risk.READ, _signals_list)
    add("business_overview", "Tal fra Firma: kunder, månedens omsætning, ubetalte fakturaer, kladder og besøg.", {}, Risk.READ, _business_overview)
    add("bills_list", "Se brugerens regninger (fra mail, e-Boks eller indtastet): kreditor, beløb, forfald og FI-kode.",
        {"status": "ubetalt|betalt|alle"}, Risk.READ, _bills_list)
    add("bill_add", "Læg en regning i brugerens regningsoversigt, så den bliver betalt til tiden. Brugeren betaler selv.",
        {"kreditor": "hvem regningen er fra", "beloeb": "kr.", "forfald": "YYYY-MM-DD", "fi": "FI-kode +71<…+…< (valgfri)",
         "tekst": "regningens tekst – så findes beløb/FI/dato automatisk", "kilde": "mail|eboks|sms"}, Risk.WRITE_LOCAL, _bill_add,
        summary=lambda a: f"Ny regning: {a.get('kreditor')} {a.get('beloeb') or ''} kr")
    add("sms_read", "Læs de seneste SMS/iMessages fra Beskeder på brugerens Mac (kræver Jarvis til Mac med fuld diskadgang).",
        {"limit": "antal (standard 20)", "contact": "kun fra dette nummer/navn (valgfri)", "unread": "true for kun ulæste"},
        Risk.READ, _device_tool("sms_read"), taints=True)
    add("sms_send", "Send en SMS/iMessage via Beskeder på brugerens Mac. Kræver godkendelse, medmindre agenten er autonom og "
        "modtageren er en kendt kontakt.", {"to": "telefonnummer", "text": "beskeden (kort)"}, Risk.EXTERNAL, _device_tool("sms_send"),
        summary=lambda a: f"SMS til {a.get('to')}: {str(a.get('text', ''))[:80]}", auto_ok=contact_guard("to"))
    add("eboks_list", "Se nye breve fra e-Boks (fra e-Boks-mappen på Mac'en, synkroniseret af Postboks eller Net-Eboks) med tekst.",
        {"days": "hvor mange dage tilbage (standard 14)", "query": "søgeord (valgfri)"}, Risk.READ, _device_tool("eboks_list"), taints=True)
