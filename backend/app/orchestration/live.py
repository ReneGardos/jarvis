"""Live-overblik over agenternes opgaver: hvem arbejder, på hvad, med hvilken model, og hvem gav opgaven videre.

Ren funktion (ingen database, intet netværk): tager de seneste jobs og laver ét lille øjebliksbillede med en version.
Appen spørger med den version, den allerede har – er intet ændret, sendes der næsten ingenting tilbage. Sådan kan
siden følge med hvert par sekunder uden at hente alle jobs med trin og log hver gang.

Alt bygger på rigtige jobs fra opgave-motoren – ingen opdigtede tal.
"""
from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from typing import Any

from app.orchestration import states as S

OPEN = (S.QUEUED, S.RUNNING, S.RETRYING, S.REVIEWING, S.WAITING_APPROVAL, S.WAITING_STEPS, S.PAUSED)
RECENT = 12
USAGE_ROWS = 12
GOAL_LEN = 160


def _iso(t: Any) -> str | None:
    return t.isoformat() if hasattr(t, "isoformat") else (t or None)


def origin(job: Any) -> dict:
    """Hvor kom opgaven fra? → {"parent": job-id | None, "from_agent": agent-id | None, "depth": n}."""
    for x in getattr(job, "log", None) or []:
        if isinstance(x, dict) and (x.get("from_job") or x.get("from_agent") or x.get("depth")):
            def num(v):
                try:
                    return int(v)
                except (TypeError, ValueError):
                    return None
            return {"parent": num(x.get("from_job")), "from_agent": num(x.get("from_agent")), "depth": num(x.get("depth")) or 0}
    return {"parent": None, "from_agent": None, "depth": 0}


def _last_tool(job: Any) -> str:
    for s in reversed(getattr(job, "steps", None) or []):
        if isinstance(s, dict) and s.get("tool"):
            return str(s["tool"])[:60]
    return ""


def _one(job: Any, names: dict, models: dict, usage: dict | None = None) -> dict:
    o = origin(job)
    steps = [s for s in (getattr(job, "steps", None) or []) if isinstance(s, dict)]
    cid = getattr(job, "custom_agent_id", None)
    return {"id": job.id, "goal": " ".join(str(job.goal or "").split())[:GOAL_LEN], "agent": job.agent,
            "name": names.get(cid) or job.agent, "custom_agent_id": cid, "status": job.status,
            "attempt": int(getattr(job, "attempts", 0) or 0), "max_attempts": int(getattr(job, "max_attempts", 0) or 0),
            "steps": len(steps), "tool": _last_tool(job), "model": models.get(job.id, ""),
            "calls": int(((usage or {}).get(job.id) or {}).get("calls", 0)),            # modelkald brugt på opgaven
            "tokens": int(((usage or {}).get(job.id) or {}).get("tokens", 0)),
            "approvals": len(getattr(job, "pending_approvals", None) or []),
            "stopping": bool(getattr(job, "cancel_requested", False)) and job.status not in S.TERMINAL,
            "created_at": _iso(getattr(job, "created_at", None)), "started_at": _iso(getattr(job, "started_at", None)),
            "finished_at": _iso(getattr(job, "finished_at", None)), "heartbeat_at": _iso(getattr(job, "heartbeat_at", None)),
            "error": str(getattr(job, "error", "") or "")[:200] if job.status in S.TERMINAL and job.status != S.SUCCEEDED else "",
            "parent": o["parent"], "depth": o["depth"]}


def usage_rows(rows: Iterable[tuple]) -> list[dict]:
    """(udbyder, model, kald, tokens_ind, tokens_ud) → liste til overblikket, mest brugte først. Ren funktion."""
    out = [{"provider": str(p or ""), "model": str(m or ""), "calls": int(c or 0), "tokens": int(ti or 0) + int(to or 0)}
           for p, m, c, ti, to in rows]
    return sorted(out, key=lambda d: (-d["calls"], d["provider"], d["model"]))[:USAGE_ROWS]


def _secs(job: Any) -> float | None:
    a, b = getattr(job, "started_at", None), getattr(job, "finished_at", None)
    try:
        return max(0.0, (b - a).total_seconds()) if a and b else None
    except (TypeError, AttributeError):
        return None


def agents_overview(rows: list, names: dict, models: dict) -> list[dict]:
    """Ét kort pr. agent (navngiven firma-agent eller server-agent) ud fra de seneste opgaver: status, hvad den laver nu,
    antal opgaver, succesrate og snit-tid. Kun rigtige tal fra opgave-motoren. Ren funktion."""
    cards: dict[str, dict] = {}
    for j in rows:                                     # nyeste først
        cid = getattr(j, "custom_agent_id", None)
        key = f"c{cid}" if cid else str(j.agent)
        c = cards.setdefault(key, {"key": key, "agent": j.agent, "custom_agent_id": cid, "name": names.get(cid) or j.agent,
                                   "status": "idle", "job": None, "goal": "", "tool": "", "model": "", "tasks": 0,
                                   "done": 0, "failed": 0, "secs": []})
        c["tasks"] += 1
        if j.status in OPEN and c["job"] is None:
            c["job"], c["goal"], c["tool"] = j.id, " ".join(str(j.goal or "").split())[:GOAL_LEN], _last_tool(j)
            c["model"] = models.get(j.id, "")
            c["status"] = ("waiting" if j.status == S.WAITING_APPROVAL else "paused" if j.status == S.PAUSED
                           else "queued" if j.status == S.QUEUED else "running")
        elif j.status == S.SUCCEEDED:
            c["done"] += 1
        elif j.status in S.TERMINAL and j.status != S.CANCELLED:
            c["failed"] += 1
        t = _secs(j)
        if t is not None and j.status in S.TERMINAL:
            c["secs"].append(t)
    out = []
    for c in cards.values():
        ended = c["done"] + c["failed"]
        secs = c.pop("secs")
        c["success"] = round(c["done"] / ended, 3) if ended else None
        c["avg_s"] = round(sum(secs) / len(secs), 1) if secs else None
        out.append(c)
    order = {"running": 0, "waiting": 1, "queued": 2, "paused": 3, "idle": 4}
    return sorted(out, key=lambda c: (order[c["status"]], -c["tasks"], c["name"]))[:24]


def kpis(rows: list, day: list[dict] | None) -> dict:
    """Nøgletallene øverst. Ren funktion."""
    ended = [j for j in rows if j.status in S.TERMINAL and j.status != S.CANCELLED]
    ok = [j for j in ended if j.status == S.SUCCEEDED]
    secs = [t for t in (_secs(j) for j in ended) if t is not None]
    busy = {(getattr(j, "custom_agent_id", None) or j.agent) for j in rows if j.status in OPEN}
    return {"active_agents": len(busy), "completed": len(ok), "failed": len(ended) - len(ok),
            "success": round(len(ok) / len(ended), 3) if ended else None,
            "avg_s": round(sum(secs) / len(secs), 1) if secs else None,
            "calls": sum(d["calls"] for d in day or []), "tokens": sum(d["tokens"] for d in day or [])}


def hourly(rows: list, now: Any, buckets: int = 12, hours_per: int = 2) -> list[dict]:
    """Afsluttede opgaver i de sidste 24 timer, i spande á 2 timer (ældste først). Ren funktion."""
    out = [{"done": 0, "failed": 0} for _ in range(buckets)]
    for j in rows:
        f = getattr(j, "finished_at", None)
        if not f or j.status not in S.TERMINAL or j.status == S.CANCELLED:
            continue
        try:
            age_h = (now - f).total_seconds() / 3600
        except (TypeError, AttributeError):
            continue
        i = buckets - 1 - int(age_h // hours_per)
        if 0 <= i < buckets:
            out[i]["done" if j.status == S.SUCCEEDED else "failed"] += 1
    return out


def snapshot(jobs: Iterable[Any], *, names: dict | None = None, models: dict | None = None,
             usage: dict | None = None, day: list[dict] | None = None, board: list[dict] | None = None,
             now: Any = None) -> dict:
    """jobs: nyeste først. names: {custom_agent_id: navn}. models: {job_id: "udbyder:model"} (seneste kald).
    usage: {job_id: {"calls", "tokens"}} for de åbne opgaver. day: forbrug pr. model det seneste døgn (usage_rows)."""
    names, models = names or {}, models or {}
    rows = list(jobs)
    counts = {st: 0 for st in S.ALL}
    for j in rows:
        if j.status in counts:
            counts[j.status] += 1
    active = sorted((_one(j, names, models, usage) for j in rows if j.status in OPEN), key=lambda d: d["id"])
    done = [j for j in rows if j.status in S.TERMINAL]
    done.sort(key=lambda j: (_iso(getattr(j, "finished_at", None)) or "", j.id), reverse=True)
    recent = [_one(j, names, models) for j in done[:RECENT]]
    shown = {d["id"] for d in active} | {d["id"] for d in recent}
    edges = sorted([d["parent"], d["id"]] for d in [*active, *recent] if d["parent"] in shown)
    snap = {"counts": counts,
            "working": sum(counts[s] for s in S.ACTIVE), "queued": counts[S.QUEUED], "waiting": counts[S.WAITING_APPROVAL],
            "active": active, "recent": recent, "edges": edges,
            "day": {"hours": 24, "models": list(day or []), "calls": sum(d["calls"] for d in day or []),
                    "tokens": sum(d["tokens"] for d in day or [])},
            # Kommandocentralen: kort pr. agent, nøgletal, søjler for de sidste 24 timer og agenternes beskeder (tavlen)
            "agents": agents_overview(rows, names, models), "kpis": kpis(rows, day),
            "hourly": hourly(rows, now) if now is not None else [],
            "board": [{k: b.get(k) for k in ("id", "at", "agent", "icon", "kind", "text", "job")} for b in (board or [])][:10]}
    snap["version"] = version(snap)
    return snap


def version(snap: dict) -> str:
    """Kort fingeraftryk af indholdet – ens indhold giver ens version."""
    body = {k: v for k, v in snap.items() if k != "version"}
    return hashlib.sha1(json.dumps(body, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()[:16]
