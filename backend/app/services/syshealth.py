"""System-overblik (spec §39): rene funktioner, der vurderer serverens dele ud fra rigtige tal. Ingen database her."""
from __future__ import annotations

from datetime import datetime, timedelta

HEARTBEAT_LATE = timedelta(minutes=40)        # hjerteslaget kører hvert 15. minut – tre udeblivelser i træk er et problem
STALE_JOB = timedelta(minutes=5)              # en opgave, der "arbejder" uden livstegn så længe, er gået i stå
DEVICE_ONLINE = timedelta(minutes=5)


def heartbeat_status(last: dict | None, now: datetime) -> dict:
    """last: {"at": iso, "errors": [...]} fra hjerteslaget. → {tone, text, at}"""
    if not last or not last.get("at"):
        return {"tone": "warn", "text": "Hjerteslaget er ikke set endnu – baggrundsopgaver kører kun, mens appen er åben", "at": None}
    try:
        at = datetime.fromisoformat(str(last["at"]))
    except ValueError:
        return {"tone": "warn", "text": "Ukendt tidspunkt for sidste hjerteslag", "at": None}
    mins = max(0, int((now - at).total_seconds() // 60))
    errs = [e for e in (last.get("errors") or []) if e][:3]
    if now - at > HEARTBEAT_LATE:
        return {"tone": "bad", "text": f"Sidste hjerteslag for {mins} min. siden – baggrundsopgaver står stille", "at": at.isoformat()}
    if errs:
        return {"tone": "warn", "text": f"Kørte for {mins} min. siden med fejl i: {', '.join(errs)}", "at": at.isoformat()}
    return {"tone": "ok", "text": f"Kørte for {mins} min. siden", "at": at.isoformat()}


def tick_errors(out: dict) -> list[str]:
    """Hjerteslagets resultat → navnene på de dele, der fejlede."""
    names = {"reminders": "påmindelser", "proactive": "proaktive tjek", "company": "agent-firmaet", "maintenance": "vedligehold",
             "intel_purged": "oprydning", "plan_steps_run": "planer", "delegated_run": "uddelegerede opgaver",
             "device_clouds": "apparater i producenternes skyer", "selfdev": "selvudvikling", "jobagent": "jobagenten"}
    bad = []
    for k, v in (out or {}).items():
        vals = v if isinstance(v, list) else [v]
        if any(isinstance(x, str) and x.startswith("fejl") for x in vals):
            bad.append(names.get(k, k))
    return bad


def jobs_status(rows: list[dict], now: datetime) -> dict:
    """rows: [{status, heartbeat_at, finished_at}] (brugerens seneste opgaver). → tal + vurdering."""
    active = ("running", "retrying", "reviewing")
    working = [r for r in rows if r["status"] in active]
    stale = [r for r in working if not r.get("heartbeat_at") or now - r["heartbeat_at"] > STALE_JOB]
    queued = sum(1 for r in rows if r["status"] == "queued")
    waiting = sum(1 for r in rows if r["status"] == "waiting_approval")
    day = now - timedelta(hours=24)
    failed = sum(1 for r in rows if r["status"] in ("failed", "timed_out", "review_failed") and r.get("finished_at") and r["finished_at"] >= day)
    done = sum(1 for r in rows if r["status"] == "succeeded" and r.get("finished_at") and r["finished_at"] >= day)
    if stale:
        tone, text = "warn", f"{len(stale)} opgave(r) har ikke givet livstegn i over 5 min. – de genoptages automatisk"
    elif failed and failed >= max(3, done):
        tone, text = "warn", f"{failed} opgaver fejlede det seneste døgn (mod {done} færdige)"
    else:
        tone, text = "ok", f"{len(working)} arbejder · {queued} i kø · {done} færdige det seneste døgn"
    return {"tone": tone, "text": text, "working": len(working), "queued": queued, "waiting": waiting, "stale": len(stale),
            "failed_24h": failed, "done_24h": done}


def devices_status(rows: list[dict], now: datetime) -> dict:
    """rows: [{status, last_seen_at, name}] (brugerens forbundne computere)."""
    active = [r for r in rows if r.get("status") == "active"]
    if not active:
        return {"tone": "idle", "text": "Ingen computere forbundet", "online": 0, "total": 0}
    online = [r for r in active if r.get("last_seen_at") and now - r["last_seen_at"] <= DEVICE_ONLINE]
    tone = "ok" if online else "warn"
    names = ", ".join(r.get("name") or "computer" for r in online[:3])
    text = f"{len(online)} af {len(active)} online" + (f" ({names})" if names else " – tænd computeren og Jarvis-hjælperen")
    return {"tone": tone, "text": text, "online": len(online), "total": len(active)}
