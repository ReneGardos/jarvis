"""Ren logik til morgenbrief og påmindelser (ingen database – testes isoleret)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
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


def brief_text(tasks: list[dict], jobs: list[dict], invoices: list[dict], now: datetime,
               events: list[dict] | None = None, bills: list[dict] | None = None) -> str | None:
    """Én sætning med det vigtigste i dag – None hvis der intet er at sige (så sendes intet)."""
    tz = ZoneInfo(get_settings().timezone)
    today = now.astimezone(tz).date()
    todays = [e for e in (events or []) if (d := _when(e.get("start"))) and d.astimezone(tz).date() == today]
    bills_due = [b for b in (bills or []) if b.get("status") != "betalt" and str(b.get("forfald") or "")[:10] and str(b.get("forfald"))[:10] <= today.isoformat()]
    open_ = [t for t in tasks if not t.get("done")]
    overdue = [t for t in open_ if (d := _due(t)) and d.astimezone(tz).date() < today]
    due_today = [t for t in open_ if (d := _due(t)) and d.astimezone(tz).date() == today]
    shifts = [j for j in jobs if str(j.get("dato", "")) == today.isoformat() and j.get("status") != "faktureret"]
    unpaid = [i for i in invoices if i.get("status") != "betalt"]
    parts = []
    if todays:
        first = next((e for e in todays if not e.get("all_day")), None)
        when = f" – første kl. {_when(first['start']).astimezone(tz).strftime('%H.%M')} {str(first.get('title') or '')[:40]}".rstrip() if first else ""
        parts.append(f"{len(todays)} {'aftale' if len(todays) == 1 else 'aftaler'} i dag{when}")
    if bills_due:
        parts.append(f"{len(bills_due)} {'regning' if len(bills_due) == 1 else 'regninger'} skal betales")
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




def _when(v) -> datetime | None:
    """Starttid (ISO, med eller uden tidszone; heldagsdato yyyy-mm-dd = kl. 0 lokal tid)."""
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=ZoneInfo(get_settings().timezone))


def bill_reminders(bills: list[dict], already: set[str], now: datetime) -> list[dict]:
    """Ubetalte regninger, der forfalder i dag eller i morgen (eller er forfaldne) – én påmindelse pr. regning pr. dag.
    Returnerer [{key, title, body}]."""
    tz = ZoneInfo(get_settings().timezone)
    today = now.astimezone(tz).date()
    out = []
    for b in bills or []:
        due = str(b.get("forfald") or "")[:10]
        if b.get("status") == "betalt" or not due or not b.get("id"):
            continue
        try:
            d = datetime.fromisoformat(due).date()
        except ValueError:
            continue
        days = (d - today).days
        if days > 1 or days < -3:                      # kun i morgen, i dag og op til 3 dage forfalden
            continue
        key = f"{b['id']}:{today.isoformat()}"
        if key in already:
            continue
        amount = f"{float(b.get('beloeb') or 0):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") + " kr." if b.get("beloeb") else ""
        when = "i morgen" if days == 1 else "i dag" if days == 0 else f"for {-days} {'dag' if days == -1 else 'dage'} siden"
        title = "Regning forfalder " + when if days >= 0 else "Regning er forfalden"
        body = " – ".join(x for x in [str(b.get("kreditor") or "Regning")[:80], amount] if x).rstrip(".") + ". Betal i din bankapp."
        out.append({"key": key, "title": title, "body": body, "id": str(b["id"])})
    return out


def event_reminders(events: list[dict], already: set[str], now: datetime, ahead: timedelta = timedelta(minutes=45)) -> list[dict]:
    """Aftaler, der starter inden for `ahead` (ikke heldagsaftaler) og ikke er påmindet før. Returnerer [{key, title, body}]."""
    tz = ZoneInfo(get_settings().timezone)
    out = []
    for e in events or []:
        if e.get("all_day"):
            continue
        d = _when(e.get("start"))
        if not d or not (now < d <= now + ahead):
            continue
        key = f"{e.get('source', '')}:{e.get('id') or e.get('title')}:{d.isoformat()}"
        if key in already:
            continue
        mins = max(1, int((d - now).total_seconds() // 60))
        body = f"Kl. {d.astimezone(tz).strftime('%H.%M')}" + (f" · {str(e.get('location'))[:80]}" if e.get("location") else "") + (f" · {e['account']}" if e.get("account") else "")
        out.append({"key": key, "title": f"Om {mins} min: {str(e.get('title') or 'Aftale')[:80]}", "body": body})
    return out


def price_alerts(alerts: list[dict], prices: dict[str, float], already: set[str]) -> list[dict]:
    """Kursalarmer (synkroniseret fra appens Trader), der er udløst af de kendte kurser – én besked pr. alarm.
    Ren funktion. Returnerer [{key, title, body}]. En alarm, appen allerede har markeret som ramt, springes over."""
    out = []
    for a in alerts or []:
        try:
            limit = float(a.get("graense"))
        except (TypeError, ValueError):
            continue
        sym = str(a.get("key") or "")
        way = "under" if a.get("retning") == "under" else "over"
        price = prices.get(sym)
        if a.get("ramt") or not sym or limit <= 0 or not price or price <= 0:
            continue
        if (way == "over" and price < limit) or (way == "under" and price > limit):
            continue
        key = f"{sym}|{way}|{limit:g}"
        if key in already:
            continue
        num = lambda x: f"{x:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")  # noqa: E731 – dansk talformat
        name = str(a.get("navn") or sym)[:60]
        out.append({"key": key, "title": "Kursalarm",
                    "body": f"{name} er {way} {num(limit)} (seneste lukkekurs {num(price)}). Ikke rådgivning."})
    return out


def market_moves(quotes: list[dict], already: set[str], day: str, stock_pct: float = 3.0, crypto_pct: float = 6.0) -> list[dict]:
    """Store bevægelser på brugerens liste i løbet af dagen – én besked pr. papir pr. retning pr. dag. Ren funktion.
    quotes: [{key, navn, type, kurs, aendring_pct}]. Returnerer [{key, title, body}]."""
    out = []
    for q in quotes or []:
        ch = q.get("aendring_pct")
        if not isinstance(ch, (int, float)) or not q.get("key"):
            continue
        tid = q.get("tid")
        if tid and datetime.fromtimestamp(int(tid), timezone.utc).strftime("%Y-%m-%d") != day:
            continue                                       # børsen har ikke handlet i dag (weekend, helligdag, før åbning): bevægelsen er gammel
        limit = crypto_pct if q.get("type") == "krypto" else stock_pct
        if abs(ch) < limit:
            continue
        key = f"{day}|{q['key']}|{'op' if ch > 0 else 'ned'}"
        if key in already:
            continue
        num = lambda x: f"{x:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")  # noqa: E731 – dansk talformat
        name = str(q.get("navn") or q["key"])[:60]
        out.append({"key": key, "title": f"{name} {'stiger' if ch > 0 else 'falder'} {num(abs(ch))} %",
                    "body": f"Kurs {num(float(q.get('kurs') or 0))} {q.get('valuta') or ''} – {'op' if ch > 0 else 'ned'} {num(abs(ch))} % siden sidste lukning. Åbn Investering for nyheder og graf. Ikke rådgivning.".replace("  ", " ")})
    return out
