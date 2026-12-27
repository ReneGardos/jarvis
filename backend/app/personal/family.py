"""Familiens faste uge: hvem går til hvad, hvornår, og kører brugeren? Rene funktioner.

Ligger i samlingen `hjem` som {type: "aktivitet", navn, hvad, dag: 1-7, fra, til, koer, sted, aflyst: [datoer]}.
Kører brugeren selv, er tiden optaget, præcis som en aftale. Ellers vises den kun."""
from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta

_T = re.compile(r"([01]?\d|2[0-3]):([0-5]\d)")


def _time(v) -> time | None:
    m = _T.fullmatch(str(v or ""))
    return time(int(m[1]), int(m[2])) if m else None


def expand(rows, first: date, days: int, tz) -> list[dict]:
    """→ aftaler i samme form som kalenderens, med `busy`, for hver uge i perioden."""
    out = []
    for x in rows or ():
        a = _time(x.get("fra")) if isinstance(x, dict) and x.get("type") == "aktivitet" else None
        try:
            wd = int(x.get("dag") or 0) if a else 0
        except (TypeError, ValueError):
            wd = 0
        if not a or not 1 <= wd <= 7:
            continue
        b, off = _time(x.get("til")), set(x.get("aflyst") or [])
        for n in range(days):
            d = first + timedelta(days=n)
            if d.isoweekday() != wd or d.isoformat() in off:
                continue
            s = datetime.combine(d, a, tz)
            e = datetime.combine(d, b, tz) if b and b > a else s + timedelta(hours=1)
            out.append({"id": f"{x.get('id')}:{d.isoformat()}", "source": "familie", "account": "Familien", "title": f"{str(x.get('navn') or 'Familien')[:40]}: {str(x.get('hvad') or 'aktivitet')[:80]}",
                        "start": s.isoformat(), "end": e.isoformat(), "location": str(x.get("sted") or "")[:120], "busy": bool(x.get("koer"))})
    return sorted(out, key=lambda e: e["start"])
