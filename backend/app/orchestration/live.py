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


def snapshot(jobs: Iterable[Any], *, names: dict | None = None, models: dict | None = None,
             usage: dict | None = None, day: list[dict] | None = None) -> dict:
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
                    "tokens": sum(d["tokens"] for d in day or [])}}
    snap["version"] = version(snap)
    return snap


def version(snap: dict) -> str:
    """Kort fingeraftryk af indholdet – ens indhold giver ens version."""
    body = {k: v for k, v in snap.items() if k != "version"}
    return hashlib.sha1(json.dumps(body, sort_keys=True, ensure_ascii=False, default=str).encode()).hexdigest()[:16]
