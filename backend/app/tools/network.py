"""Agent-værktøjer til enheder på brugerens netværk (Universal Device Manager).

AI'en kan: se registret, bede broerne søge, og styre enheder inden for enhedens tilladelse (niveau 1–3).
Følsomme handlinger (niveau 4) lægges i godkendelseskøen under Enheder – AI'en kan aldrig godkende dem selv.
Kritiske handlinger (niveau 5: låse op, slå alarm fra) er altid spærret.
AI'en får kun det, der faktisk står i registret, og et resultat først når broen har meldt det.
"""
from __future__ import annotations

from sqlalchemy import select

from app.core.policy import Risk
from app.services import devices as dv
from app.services import network as nw
from app.tools.framework import Tool, ToolContext


async def _bridges(db):
    from app.db.models import Device
    return [d for d in (await db.scalars(select(Device).where(Device.status == "active"))).all()
            if "net_scan" in (d.capabilities or [])]


def _match_bridge(bridges, name: str):
    n = str(name or "").strip().lower()
    if not n:
        return bridges
    hit = [b for b in bridges if n in b.name.lower() or b.name.lower() in n]
    return hit


async def _devices(ctx: ToolContext, a: dict):
    from app.db.models import NetworkDevice
    bridges = _match_bridge(await _bridges(ctx.db), a.get("netvaerk") or a.get("network") or "")
    if not bridges:
        return {"ok": False, "error": "Ingen netværksbro fundet. Bed brugeren tilføje en under Enheder → Broer."}
    names = {b.id: b.name for b in bridges}
    rows = (await ctx.db.scalars(select(NetworkDevice).where(NetworkDevice.bridge_id.in_(list(names)),
                                                             NetworkDevice.hidden.is_(False)))).all()
    items = [nw.device_dict(r, names[r.bridge_id]) for r in rows]
    f = str(a.get("filter") or "").strip().lower()
    q = str(a.get("q") or a.get("soeg") or "").strip().lower()
    if f in ("online", "tændt"):
        items = [d for d in items if d["online"]]
    elif f in ("offline", "slukket"):
        items = [d for d in items if not d["online"]]
    elif f in ("controllable", "styrbar", "styrbare"):
        items = [d for d in items if d["controllable"]]
    elif f in nw.CATEGORIES:
        items = [d for d in items if d["category"] == f]
    if q:
        items = [d for d in items if q in f"{d['name']} {d['category_label']} {d['manufacturer']} {d['model']} {d['ip']}".lower()]
    out = [{"id": d["id"], "name": d["name"], "type": d["category_label"], "network": d["bridge"], "online": d["online"],
            "brand": d["manufacturer"], "model": d["model"], "ip": d["ip"], "state": d["state"],
            "actions": [x["label"] + (" (kræver godkendelse)" if x["needs_approval"] else "") for x in nw.actions_for(d)
                        if x["permitted"]] or ["kan kun ses"]} for d in items[:60]]
    return {"ok": True, "count": len(items), "devices": out, "note": "Kun enheder, broerne faktisk har fundet."}


async def _scan(ctx: ToolContext, a: dict):
    from app.db.tenant import tenant_of
    bridges = _match_bridge(await _bridges(ctx.db), a.get("netvaerk") or a.get("network") or "")
    if not bridges:
        return {"ok": False, "error": "Ingen netværksbro fundet. Bed brugeren tilføje en under Enheder → Broer."}
    res = []
    for b in bridges:
        if nw.is_cloud(b):
            from app.services import device_cloud as DC
            try:
                r = await nw.refresh_cloud(ctx.db, b)
                res.append({"network": b.name, "status": "færdig", "found": r["found"]})
            except DC.CloudError as e:
                res.append({"network": b.name, "status": "fejlede", "error": str(e)})
            continue
        if not nw.bridge_online(b):
            res.append({"network": b.name, "status": "offline"})
            continue
        act = await dv.enqueue(ctx.db, b, "net_scan", {"seconds": 4}, requested_by=f"agent:{ctx.agent}")
        done = await dv.wait_for(tenant_of(ctx.db), act.id, 25)
        if not done or done.status in ("queued", "running"):
            res.append({"network": b.name, "status": "svarede ikke i tide"})
        elif done.status != "done":
            res.append({"network": b.name, "status": "fejlede", "error": done.error})
        else:
            res.append({"network": b.name, "status": "færdig", "found": (done.result or {}).get("count", 0),
                        "summary": str((done.result or {}).get("text", ""))[:1500]})
    return {"ok": any(r["status"] == "færdig" for r in res), "scans": res}


async def _control(ctx: ToolContext, a: dict):
    from app.db.models import Device, NetworkDevice
    from app.db.tenant import tenant_of
    want = str(a.get("enhed") or a.get("device") or "").strip()
    command = str(a.get("kommando") or a.get("command") or "").strip().lower()
    if not want or not command:
        return {"ok": False, "error": "Angiv enhed (id eller navn) og kommando"}
    bridges = {b.id: b for b in await _bridges(ctx.db)}
    rows = (await ctx.db.scalars(select(NetworkDevice).where(NetworkDevice.bridge_id.in_(list(bridges) or [0]),
                                                             NetworkDevice.hidden.is_(False)))).all()
    hits = [r for r in rows if want.isdigit() and r.id == int(want)] or \
        [r for r in rows if nw.display_name(r).lower() == want.lower()] or \
        [r for r in rows if want.lower() in nw.display_name(r).lower()]
    if not hits:
        return {"ok": False, "error": f"Ingen enhed hedder “{want}”. Brug network_devices for at se, hvad der findes."}
    if len(hits) > 1:
        return {"ok": False, "error": "Flere enheder passer: " + ", ".join(f"{nw.display_name(r)} (id {r.id})" for r in hits[:8])}
    nd = hits[0]
    b: Device = bridges[nd.bridge_id]
    if not nw.bridge_online(b):
        return {"ok": False, "error": f"Broen “{b.name}” er offline"}
    try:
        act, status = await nw.request_command(ctx.db, nd, b, command, value=a.get("vaerdi", a.get("value")),
                                               url=str(a.get("url") or ""), radio=str(a.get("radio") or ""),
                                               actor=f"agent:{ctx.agent}")
    except (PermissionError, ValueError) as e:
        return {"ok": False, "error": str(e)}
    if status == "awaiting_approval":
        return {"ok": False, "awaiting_approval": True, "command_id": act.id,
                "error": "Følsom handling: den venter på brugerens godkendelse under Enheder → Godkendelser. Den er IKKE udført."}
    done = await dv.wait_for(tenant_of(ctx.db), act.id, 20)
    if not done or done.status in ("queued", "running"):
        return {"ok": False, "command_id": act.id, "error": "Broen har ikke meldt resultatet endnu – sig til brugeren, at det ikke er bekræftet"}
    res = {k: v for k, v in (done.result or {}).items() if k not in ("image", "audio")}
    return {"ok": done.status == "done", "command_id": done.id, "device": nw.display_name(nd), "result": res,
            "error": done.error or None}


def register_network_tools(registry) -> None:
    registry.register(Tool(
        "network_devices", "Vis enheder, som brugerens netværksbroer har fundet (TV, højttalere, printere, lys, kameraer …) "
        "med type, online-status og hvad Jarvis faktisk kan gøre med dem. filter: online | offline | styrbare | en type "
        f"({', '.join(nw.CATEGORIES)}). netvaerk: broens navn (fx 'Kontor').",
        {"filter": "valgfri", "q": "søgeord (valgfri)", "netvaerk": "broens navn (valgfri)"}, Risk.READ, _devices))
    registry.register(Tool(
        "network_scan", "Bed netværksbroen (eller alle broer) søge efter enheder nu og opdatere registret.",
        {"netvaerk": "broens navn (valgfri)"}, Risk.READ, _scan))
    registry.register(Tool(
        "network_control", "Styr en enhed i registret: " + ", ".join(f"{k} ({v})" for k, v in nw.COMMAND_LABEL.items())
        + ". Kun hvad enheden kan og har tilladelse til. Følsomme handlinger venter på brugerens godkendelse; "
        "låse og alarmer kan aldrig låses op/slås fra. Sig først, at noget er gjort, når resultatet er ok.",
        {"enhed": "id eller navn", "kommando": "fx off, volume, play_url", "vaerdi": "tal ved volume/set (valgfri)",
         "url": "https-adresse ved play_url (valgfri)", "radio": "radiokanal ved play_url (valgfri)"},
        Risk.WRITE_LOCAL, _control,
        summary=lambda a: f"{a.get('enhed') or a.get('device')}: {nw.COMMAND_LABEL.get(str(a.get('kommando') or a.get('command')), a.get('kommando'))}"))
