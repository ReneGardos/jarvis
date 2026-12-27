"""Stabschefens værktøjer: læser den personlige intelligens (app/personal). Ingen af dem kan godkende, ændre niveau eller slå noget til."""
from __future__ import annotations

from app.core.injection import wrap_untrusted
from app.core.policy import Risk
from app.tools.framework import ToolContext


def _uid(ctx: ToolContext) -> int:
    from app.db.tenant import tenant_of
    uid = tenant_of(ctx.db)
    if uid is None:
        raise PermissionError("Ingen bruger")
    return uid


def register(reg) -> None:
    @reg("personal_overview", "Hvad har Jarvis fundet, som brugeren bør tage sig af: pligter, risici og muligheder med begrundelse og kilde, og hvad agenterne arbejder på.", {}, Risk.READ)
    async def _overview(ctx: ToolContext, a: dict):
        from app.personal import service as P
        o = await P.overview(ctx.db, _uid(ctx))
        lines = [f"[{r['priority']}, {r['area']}, {r['nature']}] {r['title']}. {r['found']} Forslag: {r['advice']}" for r in o["recommendations"][:20]]
        text = "\n".join(lines) or "Der er ikke noget, der kræver brugeren."
        if any(r.get("untrusted") for r in o["recommendations"][:20]):       # emner og titler er skrevet af andre
            ctx.tainted = True
            text = wrap_untrusted(text, "anbefalinger")[0]
        return {"anbefalinger": text, "arbejder_paa": [w["goal"] for w in o["working"]], "sidst_gennemgaaet": o["at"], "ikke_med": o["missing"]}

    @reg("context_lookup", "Slå en person, et firma, en sag eller en ting op, og se alt, der hænger sammen med det: mails, aftaler, tilbud, fakturaer, opgaver og minder. Hver linje har kilde og sikkerhed.",
         {"q": "navn, firma eller emne"}, Risk.READ)
    async def _context(ctx: ToolContext, a: dict):
        from app.personal import service as P
        c = await P.context(ctx.db, _uid(ctx), str(a.get("q") or "")[:120])
        ctx.tainted = ctx.tainted or c["external"]
        return {"sammenhaeng": wrap_untrusted(c["text"], "mail og kalender")[0] if c["external"] else c["text"], "andre_mulige": [o["label"] for o in c["others"]], "ikke_med": c["missing"]}

    @reg("finance_overview", "Privatøkonomi og firma: saldo (hvis banken er forbundet), forfaldne og kommende regninger, faste betalinger og prognose. Kun det, der er registreret.", {}, Risk.READ)
    async def _finance(ctx: ToolContext, a: dict):
        from app.personal import finance as F
        from app.personal import service as P
        return {"oekonomi": F.as_text(await P.finances(ctx.db, _uid(ctx)))}

    @reg("plan_day", "Forslag til, hvornår brugerens opgaver kan nås: lagt i kalenderens huller med transport, frokost og pauser. Gemmer ikke noget.", {"dage": "1-7 (standard 1)"}, Risk.READ)
    async def _plan(ctx: ToolContext, a: dict):
        from app.personal import service as P
        p = await P.day_plan(ctx.db, _uid(ctx), max(1, min(int(a.get("dage") or 1), 7)))
        lines = sorted([f"{b['start'][:16]} til {b['end'][11:16]}: {b['title']} ({b['why']})" for b in p["blocks"]] + [f"{e['start'][:16]} til {e['end'][11:16]}: AFTALE {e['title']}" for e in p["events"]])
        ctx.tainted = ctx.tainted or bool(p["events"])
        text = "\n".join([*lines, *[f"Ikke plads til: {u['title']}" for u in p["unplaced"]]]) or "Ingen opgaver at lægge ind."
        return {"plan": wrap_untrusted(text, "kalender")[0] if p["events"] else text, "ikke_med": p["missing"]}

    @reg("what_now", "Det bedste at gøre lige nu ud fra frister, hvem der venter, og tiden til næste aftale. Siger også, om de næste to uger går op.", {"minutter": "hvor lang tid brugeren har (valgfri)"}, Risk.READ)
    async def _now(ctx: ToolContext, a: dict):
        from app.personal import service as P
        n = str(a.get("minutter") or "")
        v = await P.now_view(ctx.db, _uid(ctx), max(5, min(int(n), 600)) if n.isdigit() else None)
        lines = [v["headline"], v["text"], *[f"Alternativt: {o['title']} ({', '.join(o['why'])})" for o in v["others"]]]
        if v["short"]:
            lines.append(f"Der mangler {v['short']['minutes']} minutter inden {v['short']['date']}.")
        ctx.tainted = True                                                   # titler på aftaler og anbefalinger kan komme udefra
        return {"lige_nu": wrap_untrusted("\n".join(lines), "kalender og anbefalinger")[0], "ikke_med": v["missing"]}

    @reg("can_afford", "Er der plads til et køb? Regner saldoen frem med kendte regninger, faste betalinger og indkomst. Det er et regnestykke, ikke rådgivning.", {"beloeb": "kroner", "dato": "ÅÅÅÅ-MM-DD (valgfri)"}, Risk.READ)
    async def _afford(ctx: ToolContext, a: dict):
        from app.personal import service as P
        r = await P.afford(ctx.db, _uid(ctx), float(str(a.get("beloeb") or 0).replace(",", ".")), str(a.get("dato") or ""))
        return {"svar": r["tekst"], "usikkert": r["usikkert"]}

    @reg("document_changes", "Hvad er ændret mellem de to seneste udgaver af et dokument: beløb, datoer og tekst, ordret før og nu.", {"q": "dokumentets navn"}, Risk.READ)
    async def _changes(ctx: ToolContext, a: dict):
        from app.personal import service as P
        from app.personal import versions as V
        r = await P.changed(ctx.db, str(a.get("q") or "")[:120])
        if not r["changes"]:
            return {"svar": r["text"]}
        ctx.tainted = True                                                   # dokumentets tekst er skrevet af andre
        return {"aendringer": wrap_untrusted("\n".join([r["text"], *[V.as_text(c) for c in r["changes"][:25]]]), "dokument")[0]}

    @reg("personal_report", "Dags-, uge- eller månedsrapport ud fra opgaver, kalender, regninger, firma og agenternes arbejde.", {"periode": "dag|uge|maaned"}, Risk.READ)
    async def _report(ctx: ToolContext, a: dict):
        from app.personal import service as P
        k = str(a.get("periode") or "dag").lower().replace("å", "aa")
        r = await P.report(ctx.db, _uid(ctx), k if k in ("dag", "uge", "maaned") else "dag")
        ctx.tainted = True                                                   # aftalernes titler kommer udefra
        return {"rapport": wrap_untrusted(r["text"], "kalender og anbefalinger")[0]}
