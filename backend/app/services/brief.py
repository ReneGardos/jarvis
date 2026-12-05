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




def _d(v):
    from datetime import date as _date
    try:
        return _date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def watch_findings(customers: list[dict], employees: list[dict], jobs: list[dict], invoices: list[dict],
                   now: datetime, frist: int = 8) -> list[dict]:
    """Samme 'watchers' som appens proaktive motor (lite/proactive.js), til push når appen er lukket.
    Serveren ændrer aldrig brugerens data – den siger kun til, og appen gør arbejdet, når den åbnes.
    Returnerer [{id, text}] med stabile id'er (bruges til at sende hver sag én gang)."""
    tz = ZoneInfo(get_settings().timezone)
    today = now.astimezone(tz).date()
    name = {str(c.get("id")): c.get("navn") or "kunden" for c in customers}
    total = lambda i: sum(float(l.get("antal") or 0) * float(l.get("pris") or 0) for l in i.get("linjer") or []) * 1.25
    kr = lambda n: f"{round(n):,}".replace(",", ".") + " kr."
    out: list[dict] = []
    soon = [j for j in jobs if j.get("status") == "planlagt" and not j.get("medarbejder")
            and (d := _d(j.get("dato"))) and today <= d <= today + timedelta(days=3)]
    if soon and employees:
        out.append({"id": f"assign:{today}", "text": f"{len(soon)} besøg de næste dage mangler en medarbejder – åbn Jarvis, så fordeler den dem."})
    first = today.replace(day=1)
    prev = (first - timedelta(days=1)).strftime("%Y-%m")
    unbilled = [j for j in jobs if j.get("status") == "udført" and str(j.get("dato", "")).startswith(prev)]
    if unbilled:
        out.append({"id": f"invmonth:{prev}", "text": f"{len(unbilled)} udførte besøg i {prev} er ikke faktureret – Jarvis laver kladderne, når du åbner appen."})
    for i in invoices:
        if i.get("status") != "sendt" or not (d := _d(i.get("dato"))):
            continue
        over = (today - d).days - frist
        if over >= 3:
            out.append({"id": f"remind:{i.get('nr')}:{over // 7}",
                        "text": f"Faktura #{i.get('nr')} til {name.get(str(i.get('kunde')), 'kunden')} ({kr(total(i))}) er {over} dage over forfald. Jarvis har en rykker klar."})
    tomorrow = today + timedelta(days=1)
    n = sum(1 for j in jobs if _d(j.get("dato")) == tomorrow and j.get("status") == "planlagt")
    if n:
        out.append({"id": f"route:{tomorrow}", "text": f"I morgen: {n} besøg. Ruten er klar i Jarvis."})
    return out
