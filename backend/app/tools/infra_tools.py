"""Agent tools for the six infrastructure engines (connects them to the existing agent manager).

The agents can queue engine tasks and read their results. They can never approve anything: HIGH-risk kinds (publish,
phone control) land in the user's approval inbox exactly as when the user starts them. Results that come from the web
are marked untrusted by the engines themselves.
"""
from __future__ import annotations

from app.core.policy import Risk
from app.tools.framework import Tool, ToolContext

AGENT_BLOCKED = {"cloud.backup", "phone.android.pair"}       # owner/user-only actions, never started by an agent


def _uid(ctx: ToolContext) -> int:
    from app.db.tenant import tenant_of
    uid = tenant_of(ctx.db)
    if uid is None:
        raise PermissionError("Ingen bruger")
    return uid


async def _run(ctx: ToolContext, a: dict):
    from app.infra import runtime as R
    from app.infra import service as S
    kind = str(a.get("kind") or "")
    if kind in AGENT_BLOCKED:
        return {"error": "Den handling kan kun brugeren selv starte i appen (Infrastruktur)."}
    payload = a.get("payload") if isinstance(a.get("payload"), dict) else {}
    try:
        from app.db.models import User
        user = await ctx.db.get(User, _uid(ctx))
        t, created = await S.enqueue(ctx.db, user.id, kind, payload, title=str(a.get("title") or "")[:200],
                                     user_policy=dict(user.preferences or {}))
    except R.TaskError as e:
        return {"error": str(e)}
    note = "Venter på brugerens godkendelse i Godkendelser." if t.status == R.WAITING_APPROVAL else "Sat i kø."
    return {"task_id": t.id, "status": t.status, "created": created, "note": note}


async def _status(ctx: ToolContext, a: dict):
    from app.db.models import InfraTask
    from app.infra.service import public
    t = await ctx.db.get(InfraTask, int(a.get("task_id") or 0))
    if not t:
        return {"error": "Opgaven findes ikke"}
    p = public(t)
    return {k: p[k] for k in ("id", "kind", "title", "status", "result", "error", "attempts", "updated_at")}


async def _google(ctx: ToolContext, a: dict):
    from sqlalchemy import select

    from app.db.models import GoogleProperty
    from app.infra.engines.google import weekly_report
    rows = (await ctx.db.scalars(select(GoogleProperty).order_by(GoogleProperty.id))).all()
    want = str(a.get("website") or "").lower()
    hit = [g for g in rows if not want or want in g.name.lower() or want in (g.site_url or "").lower()]
    if not hit:
        return {"error": "Intet website med Google-data. Brugeren tilføjer det under Infrastruktur → Google."}
    out = []
    for g in hit[:3]:
        out.append({"website": g.name, "hentet": g.last_sync_at.isoformat() if g.last_sync_at else None,
                    "rapport": weekly_report(g.name, g.snapshot) if g.snapshot else "Ingen data hentet endnu – brug infra_run med kind google.sync."})
    return {"websites": out}


def register_infra_tools(registry) -> None:
    from app.infra.registry import all_specs
    kinds = ", ".join(f"{s.kind} ({s.description}{'; kræver brugerens ja' if s.risk >= 3 else ''})" for s in all_specs()
                      if s.kind not in AGENT_BLOCKED and not s.kind.startswith("cloud.test"))
    registry.register(Tool(
        "infra_run", "Start en opgave i Jarvis' infrastruktur (kører i baggrunden, overlever genstart). kind er en af: " + kinds
        + ". payload er opgavens argumenter (fx {\"url\": \"https://…\"} for computer.read, {\"topic\": \"…\", \"platforms\": [\"facebook\"]} "
        "for social.generate, {\"property_id\": 1} for google.sync). Opgaver med høj risiko venter på brugerens godkendelse – sig det ærligt.",
        {"kind": "opgavetype", "payload": "objekt med argumenter", "title": "kort titel (valgfri)"}, Risk.WRITE_LOCAL, _run,
        summary=lambda a: f"Infrastruktur: {a.get('kind')}"))
    registry.register(Tool("infra_task_status", "Se status og resultat for en infrastruktur-opgave (task_id fra infra_run).",
                           {"task_id": "opgavens id"}, Risk.READ, _status, taints=True))
    registry.register(Tool("google_report", "Ugerapport med RIGTIGE tal fra Google Search Console og Analytics for brugerens websites "
                           "(klik, visninger, CTR, placering, besøg, anbefalinger). Opfind aldrig tal – mangler data, så sig det.",
                           {"website": "navn eller domæne (valgfri)"}, Risk.READ, _google))
