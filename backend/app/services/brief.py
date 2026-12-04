"""Ren logik til morgenbrief og påmindelser (ingen database – testes isoleret)."""
from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import get_settings


def _due(t: dict) -> datetime | None:
    v = t.get("due")
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=ZoneInfo(get_settings().timezone))


def brief_text(tasks: list[dict], jobs: list[dict], invoices: list[dict], now: datetime) -> str | None:
    """Én sætning med det vigtigste i dag – None hvis der intet er at sige (så sendes intet)."""
    tz = ZoneInfo(get_settings().timezone)
    today = now.astimezone(tz).date()
    open_ = [t for t in tasks if not t.get("done")]
    overdue = [t for t in open_ if (d := _due(t)) and d.astimezone(tz).date() < today]
    due_today = [t for t in open_ if (d := _due(t)) and d.astimezone(tz).date() == today]
    shifts = [j for j in jobs if str(j.get("dato", "")) == today.isoformat() and j.get("status") != "faktureret"]
    unpaid = [i for i in invoices if i.get("status") != "betalt"]
    parts = []
    if overdue:
        parts.append(f"{len(overdue)} {'opgave er' if len(overdue) == 1 else 'opgaver er'} overskredet")
    if due_today:
        parts.append(f"{len(due_today)} forfalder i dag")
    if shifts:
        parts.append(f"{len(shifts)} {'vagt' if len(shifts) == 1 else 'vagter'} i kalenderen")
    if unpaid:
        parts.append(f"{len(unpaid)} ubetalt{' faktura' if len(unpaid) == 1 else 'e fakturaer'}")
    if not parts:
        return None
    s = parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " og " + parts[-1]
    return s[0].upper() + s[1:] + "."


def due_reminders(tasks: list[dict], already: set[str], now: datetime, window: timedelta = timedelta(hours=24)) -> list[dict]:
    """Opgaver hvis frist netop er passeret (inden for vinduet) og som ikke er sendt før."""
    out = []
    for t in tasks:
        d = _due(t)
        tid = str(t.get("id", ""))
        if t.get("done") or not d or not tid or tid in already:
            continue
        if now - window <= d <= now:
            out.append(t)
    return out


