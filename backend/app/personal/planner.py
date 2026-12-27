"""Dagsplanlæggeren: lægger opgaver i de huller, kalenderen har. Rene funktioner, ingen AI.

Faste aftaler flyttes aldrig. Før en aftale et andet sted holdes der tid til transport, efter længere arbejde en pause og ved middagstid
en frokost. Varigheden står på opgaven eller i titlen ("30 min"); ellers bruges et skøn, og det siges."""
from __future__ import annotations

import re
from datetime import datetime, time, timedelta

from app.personal.insights import ONLINE, _timed, when

DEFAULT = {"from": "08:00", "to": "17:00", "weekend": False}
GUESS, CHUNK, SMALLEST, TRAVEL, REST = 45, 120, 15, 30, 15       # minutter
_DUR = re.compile(r"(\d+(?:[.,]\d+)?)\s*(min(?:utter)?|timer?|t)\b", re.I)


def minutes_of(t: dict) -> tuple[int, bool]:
    """→ (minutter, er det et skøn?)"""
    for v in (t.get("minutter"), t.get("estimate_minutes")):
        if isinstance(v, (int, float)) and 5 <= v <= 960:
            return int(v), False
    m = _DUR.search(str(t.get("title") or t.get("text") or ""))
    if m:
        n = float(m[1].replace(",", ".")) * (1 if m[2].lower().startswith("min") else 60)
        if 5 <= n <= 960:
            return int(n), False
    return GUESS, True


def _clock(v: str, fallback: str) -> time:
    try:
        return time.fromisoformat(v)
    except (TypeError, ValueError):
        return time.fromisoformat(fallback)


def _gaps(day, events, hours: dict, now: datetime, tz) -> list[list[datetime]]:
    """Ledige tidsrum den dag, når aftaler, transport og frokost er trukket fra."""
    a = datetime.combine(day, _clock(hours["from"], DEFAULT["from"]), tz)
    b = datetime.combine(day, _clock(hours["to"], DEFAULT["to"]), tz)
    if day == now.astimezone(tz).date():
        n = now.astimezone(tz) + timedelta(minutes=5)
        a = max(a, n.replace(second=0, microsecond=0) + timedelta(minutes=-n.minute % 15))
    busy = []
    for s, e, x in events:
        s, e = s.astimezone(tz), e.astimezone(tz)
        place = str(x.get("location") or "")
        if place and not ONLINE.search(place):
            s, e = s - timedelta(minutes=TRAVEL), e + timedelta(minutes=TRAVEL)
        busy.append((s, e))
    noon = datetime.combine(day, time(12), tz)
    if a < noon and not any(s < noon + timedelta(minutes=30) and e > noon for s, e in busy):
        busy.append((noon, noon + timedelta(minutes=30)))
    out, cur = [], a
    for s, e in sorted(busy):
        if e <= cur:
            continue
        if s >= b:
            break
        if s > cur:
            out.append([cur, s])
        cur = max(cur, e)
    if cur < b:
        out.append([cur, b])
    return [g for g in out if (g[1] - g[0]).total_seconds() >= SMALLEST * 60]


def plan(tasks: list[dict], events, now: datetime, tz, *, days: int = 1, hours: dict | None = None) -> dict:
    """→ {blocks: [{id, title, start, end, part, why, guess}], events, unplaced: [{id, title, why}], notes}"""
    h = {**DEFAULT, **(hours or {})}
    today = now.astimezone(tz).date()
    timed = _timed(events, tz)
    spans, d = [], today
    for n in range(max(1, min(days, 7))):
        d = today + timedelta(days=n)
        if n and d.weekday() >= 5 and not h["weekend"]:
            continue
        spans += [[g[0], g[1], 0] for g in _gaps(d, [x for x in timed if x[0].astimezone(tz).date() <= d <= x[1].astimezone(tz).date()], h, now, tz)]
    last = today + timedelta(days=max(1, min(days, 7)) - 1)
    todo = []
    for t in tasks or []:
        if not isinstance(t, dict) or t.get("done") or t.get("status") == "done" or not (t.get("title") or t.get("text")):
            continue
        due = when(t.get("due"), tz)
        left = (due.astimezone(tz).date() - today).days if due else None
        if left is None and len(tasks) > 40:                 # lange ønskelister uden frist fylder ikke dagen op
            continue
        todo.append(((0 if left is not None and left < 0 else 1 + left if left is not None else 30) + 2 * int(t.get("priority") or 2), left if left is not None else 999, t, due))
    todo.sort(key=lambda x: (x[0], x[1]))
    blocks, unplaced, guessed = [], [], 0
    for _, left, t, due in todo:
        need, guess = minutes_of(t)
        guessed += guess
        why = ("Fristen er overskredet" if left < 0 else "Frist i dag" if left == 0 else "Frist i morgen" if left == 1 else f"Frist om {left} dage") if due else "Ingen frist"
        part, total = 0, need
        while need > 0:
            want = min(need, CHUNK)
            g = next((g for g in spans if (g[1] - g[0]).total_seconds() / 60 >= want), None)
            if not g and total > CHUNK // 2:                  # en stor opgave må deles i mindre stykker
                g = next((g for g in spans if (g[1] - g[0]).total_seconds() / 60 >= 30), None)
                want = min(want, int((g[1] - g[0]).total_seconds() // 60)) if g else want
            if not g:
                break
            part += 1
            end = g[0] + timedelta(minutes=want)
            blocks.append({"id": str(t.get("id")), "title": str(t.get("title") or t.get("text"))[:160], "start": g[0].isoformat(), "end": end.isoformat(), "part": part, "why": why, "guess": guess})
            need -= want
            g[2] += want
            g[0] = end
            if g[2] >= 90:                                    # pause efter halvanden times arbejde i træk
                g[0], g[2] = end + timedelta(minutes=REST), 0
            spans = [x for x in spans if (x[1] - x[0]).total_seconds() >= SMALLEST * 60]
        if need > 0:
            unplaced.append({"id": str(t.get("id")), "title": str(t.get("title") or t.get("text"))[:160], "minutes": need, "late": left <= (last - today).days, "why": why})
    blocks.sort(key=lambda b: b["start"])
    parts = {b["id"]: sum(1 for x in blocks if x["id"] == b["id"]) for b in blocks}
    for b in blocks:
        b["parts"] = parts[b["id"]]
    shown = [{"id": str(x.get("id")), "title": str(x.get("title") or "Aftale")[:160], "start": s.astimezone(tz).isoformat(), "end": e.astimezone(tz).isoformat(), "location": str(x.get("location") or "")[:120]}
             for s, e, x in timed if e > now and today <= s.astimezone(tz).date() <= last]
    return {"blocks": blocks, "events": shown, "unplaced": unplaced, "guessed": guessed, "hours": h, "days": days}


def clashes(blocks: list[dict], events, tz) -> list[str]:
    """Titlerne på de blokke, der nu rammer en aftale (kalenderen kan være ændret, siden planen blev vist)."""
    timed = _timed(events, tz)
    return [b["title"] for b in blocks if any(s < when(b["end"], tz) and e > when(b["start"], tz) for s, e, _ in timed)]


def timeline(docs: dict, events, now: datetime, tz, *, days: int = 14, deadlines=()) -> list[dict]:
    """Alt med en dato, i rækkefølge og uden gentagelser: aftaler, vagter, frister, regninger, dokumentfrister og rejser."""
    today = now.astimezone(tz).date()
    end, out = today + timedelta(days=days), []

    def add(kind: str, title, at, go: str, sub: str = "") -> None:
        d = when(at, tz)
        if d and today <= d.astimezone(tz).date() <= end:
            has = len(str(at)) > 10 and d.astimezone(tz).strftime("%H:%M") != "00:00"
            out.append({"kind": kind, "title": str(title or kind)[:160], "date": d.astimezone(tz).date().isoformat(), "time": d.astimezone(tz).strftime("%H.%M") if has else "", "go": go, "sub": str(sub or "")[:120]})
    rows = lambda k: [x for x in docs.get(k) or [] if isinstance(x, dict)]  # noqa: E731
    for e in events or ():
        add("Aftale", e.get("title"), e.get("start"), "indbakke", e.get("location"))
    kunder = {c.get("id"): c.get("navn") for c in rows("business.customers")}
    for j in rows("business.jobs"):
        if j.get("status") not in ("aflyst", "faktureret", "udført"):
            t = re.fullmatch(r"(\d{1,2})[:.](\d{2})", str(j.get("tid") or ""))
            add("Vagt", f"Vagt hos {kunder.get(j.get('kunde')) or 'kunden'}", f"{j.get('dato')}T{int(t[1]):02}:{t[2]}" if t else j.get("dato"), "firma")
    for t in rows("tasks"):
        if not t.get("done"):
            add("Frist", t.get("title") or t.get("text"), t.get("due"), "tasks")
    for b in rows("bills"):
        if b.get("status") != "betalt":
            add("Regning", b.get("kreditor"), str(b.get("forfald") or "")[:10], "bills", f"{b.get('beloeb') or ''} kr." if b.get("beloeb") else "")
    for d in deadlines:
        add("Dokument", d["title"], d["date"], "docs", d.get("doc"))
    for x in rows("hjem"):
        if x.get("type") == "rejse":
            add("Rejse", x.get("navn"), x.get("fra"), "stab")
    seen, uniq = set(), []
    for x in sorted(out, key=lambda x: (x["date"], x["time"] or "99")):
        k = (x["date"], x["time"], x["title"].strip().lower())
        if k not in seen:
            seen.add(k)
            uniq.append(x)
    return uniq[:120]
