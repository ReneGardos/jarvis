"""Tegning på serveren: agenterne kan tegne en bygning, mens appen er lukket. Tegningen lægges i brugerens synkroniserede
samling "cadProjects", så den dukker op i appen under Tegning → Alle projekter, næste gang appen synkroniserer."""
from __future__ import annotations

import json
import time
import uuid

from sqlalchemy import select

from app.cad.model import build_project, project_item
from app.core.policy import Risk
from app.tools.framework import Tool, ToolContext

MAX_SYNC_BYTES = 3_400_000     # samme loft som synkroniseringen (lidt under)


async def save_built(db, item: dict) -> int:
    """Læg en tegning forrest i brugerens cadProjects (rev + 1, så appen henter den). → ny rev."""
    from app.db.models import SyncDoc
    d = await db.scalar(select(SyncDoc).where(SyncDoc.collection == "cadProjects").with_for_update())
    data = [item, *((d.data if d else []) or [])]
    size = len(json.dumps(data, ensure_ascii=False, default=str).encode())
    while size > MAX_SYNC_BYTES and len(data) > 1:               # for stor samling: de ældste tegninger må vige
        data.pop()
        size = len(json.dumps(data, ensure_ascii=False, default=str).encode())
    if d is None:
        d = SyncDoc(collection="cadProjects", rev=0, data=[])
        db.add(d)
    d.data, d.rev, d.bytes = data, (d.rev or 0) + 1, size
    await db.commit()
    return d.rev


async def _cad_build(ctx: ToolContext, a: dict):
    from app.orchestration import service
    desc = str(a.get("beskrivelse") or a.get("description") or "").strip()[:1200]
    if len(desc) < 8:
        raise ValueError("beskrivelsen er for kort – angiv bygningstype og mål (fx 'carport 6 × 4 m, ensidet tag')")
    llm = service.llm_factory(ctx.db, ctx.agent or "construction")
    p = await build_project(desc, lambda msgs, js: llm(msgs, "reasoning", js))
    item = project_item(p, "srv-" + uuid.uuid4().hex[:12], int(time.time() * 1000))
    await save_built(ctx.db, item)
    q, b = p["quantities"], p.get("budget") or {}
    return {"gemt": "Tegningen ligger i appen under Tegning → Alle projekter (efter næste synkronisering).",
            "navn": desc[:60], "gulvareal_m2": q["footprintArea"], "ydervæg_m2": q["extWallArea"], "tag_m2": q["roofArea"],
            "vinduer": q["windows"], "døre": q["doors"], "kvalitetstjek": p["validation"],
            "budget_total_kr": b.get("total"), "budget_note": b.get("note")}


def register_cad_tools(registry) -> None:
    registry.register(Tool(
        "cad_build_project",
        "Tegn en komplet bygning (plan, facader, snit og 3D) med mængder, kvalitetstjek og vejledende budget ud fra en "
        "beskrivelse med mål. Tegningen gemmes i brugerens app under Tegning.",
        {"beskrivelse": "bygningstype, mål i meter, tagform, døre og vinduer"}, Risk.WRITE_LOCAL, _cad_build,
        summary=lambda a: f"Tegn: {str(a.get('beskrivelse', ''))[:80]}"))
