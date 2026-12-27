"""Dagsplanlæggeren: lægger opgaver i de huller, kalenderen har. Rene funktioner, ingen AI.

Faste aftaler flyttes aldrig. Før en aftale et andet sted holdes der tid til transport, efter længere arbejde en pause og ved middagstid
en frokost. Varigheden står på opgaven eller i titlen ("30 min"); ellers bruges et skøn, og det siges."""
from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta
from statistics import median

from app.personal.context import norm
from app.personal.insights import ONLINE, _timed, when

DEFAULT = {"from": "08:00", "to": "17:00", "weekend": False}
GUESS, CHUNK, SMALLEST, TRAVEL, REST = 45, 120, 15, 30, 15       # minutter
AIR = 0.75                                                       # ting uden frist fylder højst så meget af dagens ledige tid
_SMALL = {"til", "og", "om", "for", "med", "ved", "den", "det", "der", "min", "mit", "mine", "fra", "timer", "time"}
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


def travel_of(place: str, h: dict | None) -> int:
    """Minutter til stedet: brugerens egen køretid, hvis adressen er kendt, ellers et fast skøn."""
    if not place or ONLINE.search(place):
        return 0
    return int(((h or {}).get("travel") or {}).get(norm(place), TRAVEL))


def peak_of(tasks: list[dict], tz) -> tuple[int, int] | None:
    """De tre timer, hvor brugeren plejer at få de lange opgaver lavet. Kræver mindst otte målte, og at halvdelen ligger der."""
    starts = []
    for t in tasks or []:
        if isinstance(t, dict) and t.get("done") and isinstance(t.get("doneAt"), (int, float)) and isinstance(t.get("brugt"), (int, float)) and t["brugt"] >= 40:
            starts.append(datetime.fromtimestamp(t["doneAt"] / 1000 - t["brugt"] * 60, tz).hour)
    if len(starts) < 8:
        return None
    a = max(range(5, 21), key=lambda h: (sum(1 for s in starts if h <= s < h + 3), -h))
    return (a, a + 3) if sum(1 for s in starts if a <= s < a + 3) * 2 >= len(starts) else None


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
        go = timedelta(minutes=travel_of(str(x.get("location") or ""), hours))
        s, e = s - go, e + go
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


def _words(t) -> set[str]:
    return {w for w in norm(t).split() if len(w) > 2 and not w.isdigit() and w not in _SMALL}


def history_of(tasks: list[dict]) -> list[tuple[set[str], int]]:
    """Hvor lang tid lignende ting har taget: målt tid (brugt) først, ellers det, brugeren selv har skrevet."""
    out = []
    for t in tasks or []:
        if isinstance(t, dict):
            n = t.get("brugt") if t.get("done") else t.get("minutter")
            w = _words(t.get("title") or t.get("text"))
            if w and isinstance(n, (int, float)) and 5 <= n <= 960:
                out.append((w, int(n)))
    return out


def estimate(t: dict, history=()) -> tuple[int, str]:
    """→ (minutter, grundlag). Grundlag: "sat" (brugeren), "lignende" (målt på mindst to lignende) eller "skoen"."""
    n, guess = minutes_of(t)
    if not guess:
        return n, "sat"
    w = _words(t.get("title") or t.get("text"))
    near = [m for h, m in history if w and len(w & h) / len(w | h) >= 0.5]
    return (max(SMALLEST, round(median(near) / 5) * 5), "lignende") if len(near) >= 2 else (n, "skoen")


def _title(t: dict) -> str:
    return str(t.get("title") or t.get("text"))[:160]


def _booked(events_timed, now: datetime) -> tuple[dict[str, int], set[str]]:
    """→ ({titel: minutter, der allerede står i kalenderen fremover}, titler, hvis tid er gået)."""
    ahead, gone = {}, set()
    for s, e, x in events_timed:
        k = norm(x.get("title"))
        if e > now:
            ahead[k] = ahead.get(k, 0) + int((e - max(s, now)).total_seconds() // 60)
        else:
            gone.add(k)
    return ahead, gone - set(ahead)


def _workdays(today, days: int, h: dict):
    for n in range(days):
        d = today + timedelta(days=n)
        if not n or d.weekday() < 5 or h["weekend"]:
            yield d


def _on(timed, d, tz):
    return [x for x in timed if x[0].astimezone(tz).date() <= d <= x[1].astimezone(tz).date()]


def open_tasks(tasks: list[dict], timed, now: datetime, tz, *, minutes: dict | None = None, skip=()) -> tuple[list[dict], list[dict]]:
    """De opgaver, der stadig mangler tid. → (opgaver med need, left, basis …, dem, der allerede har plads i kalenderen)"""
    today, history = now.astimezone(tz).date(), history_of(tasks)
    ahead, gone = _booked(timed, now)
    todo, booked = [], []
    for t in tasks or []:
        if not isinstance(t, dict) or t.get("done") or t.get("status") == "done" or not (t.get("title") or t.get("text")) or str(t.get("id")) in skip:
            continue
        need, basis = estimate(t, history)
        own = (minutes or {}).get(str(t.get("id")))
        if own:
            need, basis = own, "sat"
        k = norm(_title(t))
        if ahead.get(k):                                      # lagt i kalenderen før: planlæg kun det, der mangler
            booked.append({"id": str(t.get("id")), "title": _title(t)})
            need -= ahead[k]
            if need < SMALLEST:
                continue
        due = when(t.get("due"), tz)
        try:
            pri = min(3, max(1, int(t.get("priority") or 2)))
        except (TypeError, ValueError):
            pri = 2
        todo.append({"id": str(t.get("id")), "title": _title(t), "need": need, "basis": basis, "due": due.astimezone(tz).date() if due else None, "pri": pri, "missed": k in gone,
                     "left": (due.astimezone(tz).date() - today).days if due else None})
    if len(todo) > 40:                                       # lange ønskelister uden frist fylder ikke dagen op
        todo = [t for t in todo if t["due"]]
    return todo, booked


def reason(t: dict) -> str:
    left = t["left"]
    why = "Ingen frist" if left is None else "Fristen er overskredet" if left < 0 else "Frist i dag" if left == 0 else "Frist i morgen" if left == 1 else f"Frist om {left} dage"
    return why + (". Den blev ikke klaret, da den stod i kalenderen" if t["missed"] else "")


def _pick(spans: list[list], want: int, need: int, urgent: bool, last_day, peak=None) -> list | None:
    """Det bedste hul: den første dag, der har plads. Små ting i små huller, så de store står frie. Lange ting helst om formiddagen."""
    fits = [g for g in spans if (g[1] - g[0]).total_seconds() / 60 >= want and (last_day is None or g[0].date() <= last_day)]
    if not fits:
        return None
    day = [g for g in fits if g[0].date() == fits[0][0].date()]
    if urgent:
        return day[0]
    if want <= 30:
        return min(day, key=lambda g: ((g[1] - g[0]).total_seconds(), g[0]))
    if need >= 60:
        a, b = peak or (0, 12)
        return next((g for g in day if g[0].hour < b and g[1].hour + (g[1].minute > 0) > a), day[0])
    return day[0]


def _place(todo: list[dict], base: list[list], room: dict, peak=None) -> tuple[list[dict], list[dict]]:
    spans, used, blocks, unplaced = [list(g) for g in base], {}, [], []
    for t in todo:
        need, part = t["need"], 0
        while need > 0:
            want, late = min(need, CHUNK), False
            pool = spans if t["due"] else [g for g in spans if used.get(g[0].date(), 0) + want <= AIR * room[g[0].date()]]
            cut = t["due"] if t["left"] is not None and t["left"] >= 0 else None
            g = _pick(pool, want, t["need"], t["left"] is not None and t["left"] <= 0, cut, peak)
            if not g and t["need"] > CHUNK // 2:              # en stor opgave må deles i mindre stykker
                g = _pick(pool, 30, t["need"], False, cut)
                want = min(want, int((g[1] - g[0]).total_seconds() // 60)) if g else want
            if not g and cut:                                 # hellere for sent end glemt, men så bliver det sagt
                g, late = _pick(pool, want, t["need"], False, None), True
            if not g:
                break
            part += 1
            end = g[0] + timedelta(minutes=want)
            blocks.append({"id": t["id"], "title": t["title"], "start": g[0].isoformat(), "end": end.isoformat(), "part": part, "why": reason(t), "guess": t["basis"] != "sat", "basis": t["basis"], "late": late,
                           "minutes": t["need"]})
            need -= want
            used[g[0].date()] = used.get(g[0].date(), 0) + want
            g[2] += want
            g[0] = end
            if g[2] >= 90:                                    # pause efter halvanden times arbejde i træk
                g[0], g[2] = end + timedelta(minutes=REST), 0
            spans = [x for x in spans if (x[1] - x[0]).total_seconds() >= SMALLEST * 60]
        if need > 0:
            unplaced.append({"id": t["id"], "title": t["title"], "minutes": need, "why": reason(t), "left": t["left"]})
    return blocks, unplaced


def plan(tasks: list[dict], events, now: datetime, tz, *, days: int = 1, hours: dict | None = None, minutes: dict | None = None, skip=()) -> dict:
    """→ {blocks, events, unplaced, booked, …}. minutes = brugerens egne tider {id: minutter}, skip = ting, der ikke skal med."""
    h, days = {**DEFAULT, **(hours or {})}, max(1, min(days, 7))
    today, timed = now.astimezone(tz).date(), _timed(events, tz)
    base = [[g[0], g[1], 0] for d in _workdays(today, days, h) for g in _gaps(d, _on(timed, d, tz), h, now, tz)]
    room: dict = {}
    for a, b, _ in base:
        room[a.date()] = room.get(a.date(), 0) + (b - a).total_seconds() / 60
    last = today + timedelta(days=days - 1)
    todo, booked = open_tasks(tasks, timed, now, tz, minutes=minutes, skip=skip)
    left = lambda t: 999 if t["left"] is None else t["left"]  # noqa: E731
    # To rækkefølger prøves: efter vigtighed og rent efter frist. Den, der bryder færrest frister, vinder.
    orders = (sorted(todo, key=lambda t: ((0 if left(t) < 0 else 30 if t["left"] is None else 1 + left(t)) + 2 * t["pri"], left(t))), sorted(todo, key=lambda t: (left(t), t["pri"])))
    peak = peak_of(tasks, tz)
    tries = [_place(o, base, room, peak) for o in orders]

    def broken(r) -> int:
        blocks, un = r
        return sum(u["minutes"] for u in un if u["left"] is not None and u["left"] <= (last - today).days) + sum(30 for b in blocks if b["late"])
    blocks, unplaced = min(tries, key=broken)
    blocks.sort(key=lambda b: b["start"])
    parts = {b["id"]: sum(1 for x in blocks if x["id"] == b["id"]) for b in blocks}
    for b in blocks:
        b["parts"] = parts[b["id"]]
    for u in unplaced:
        u["late"] = u.pop("left") is not None and next(t["left"] for t in todo if t["id"] == u["id"]) <= (last - today).days
    shown = [{"id": str(x.get("id")), "title": str(x.get("title") or "Aftale")[:160], "start": s.astimezone(tz).isoformat(), "end": e.astimezone(tz).isoformat(), "location": str(x.get("location") or "")[:120]}
             for s, e, x in timed if e > now and today <= s.astimezone(tz).date() <= last]
    return {"blocks": blocks, "events": shown, "unplaced": unplaced, "booked": booked, "guessed": sum(1 for t in todo if t["basis"] == "skoen"), "hours": {k: h[k] for k in DEFAULT}, "peak": list(peak) if peak else None, "days": days}


def capacity(tasks: list[dict], events, now: datetime, tz, *, days: int = 14, hours: dict | None = None) -> dict:
    """Går det op? For hver dag: hvor meget tid er der ledig indtil da, og hvor meget skal være færdigt inden.
    → {"days": [{date, free, busy, due}], "short": None eller {date, minutes, tasks, guessed}}. Regner uden pauser, så det er det bedste tilfælde."""
    h, today, timed = {**DEFAULT, **(hours or {})}, now.astimezone(tz).date(), _timed(events, tz)
    todo = [t for t in open_tasks(tasks, timed, now, tz)[0] if t["due"]]
    work = set(_workdays(today, days, h))
    rows, free_sum, need_sum, short = [], 0, 0, None
    for n in range(days):
        d = today + timedelta(days=n)
        free = int(sum((b - a).total_seconds() for a, b in _gaps(d, _on(timed, d, tz), h, now, tz)) // 60) if d in work else 0
        busy = int(sum((min(e.astimezone(tz), datetime.combine(d, time.max, tz)) - max(s.astimezone(tz), datetime.combine(d, time.min, tz))).total_seconds() for s, e, _ in _on(timed, d, tz)) // 60)
        due = [t for t in todo if t["due"] == d or (n == 0 and t["due"] < today)]
        free_sum, need_sum = free_sum + free, need_sum + sum(t["need"] for t in due)
        rows.append({"date": d.isoformat(), "free": free, "busy": busy, "due": sum(t["need"] for t in due)})
        if not short and need_sum - free_sum >= 30:
            before = [t for t in todo if t["due"] <= d]
            short = {"date": d.isoformat(), "minutes": need_sum - free_sum, "guessed": sum(1 for t in before if t["basis"] != "sat"),
                     "tasks": [{"id": t["id"], "title": t["title"], "minutes": t["need"]} for t in sorted(before, key=lambda t: -t["need"])]}
    return {"days": rows, "short": short}


def rebalance(tasks: list[dict], events, now: datetime, tz, *, days: int = 14, hours: dict | None = None, most: int = 4) -> dict | None:
    """Ugen går ikke op: hvad er det mindste, der skal flyttes, for at den gør? Det mindst vigtige først, og kun til en dag med plads.
    → {"moves": [{id, title, minutes, from, to}], "solved": bool} eller None, hvis den går op i forvejen."""
    rows = [dict(t) for t in tasks or [] if isinstance(t, dict)]
    cap = capacity(rows, events, now, tz, days=days, hours=hours)
    if not cap["short"]:
        return None
    moves, today, timed = [], now.astimezone(tz).date(), _timed(events, tz)
    while cap["short"] and len(moves) < most:
        s, last = cap["short"], date.fromisoformat(cap["short"]["date"])
        done = {m["id"] for m in moves}
        todo = [t for t in open_tasks(rows, timed, now, tz)[0] if t["due"] and t["due"] <= last and t["id"] not in done]
        best = None
        # Mindst vigtigt først. Blandt dem den mindste, der løser det alene, ellers den største.
        for t in sorted(todo, key=lambda t: (-t["pri"], t["need"] < s["minutes"], t["need"] if t["need"] >= s["minutes"] else -t["need"])):
            row = next(r for r in rows if str(r.get("id")) == t["id"])
            old = row.get("due")
            for n in range(max(1, (last - today).days + 1), days):
                d = today + timedelta(days=n)
                if not cap["days"][n]["free"]:
                    continue
                row["due"] = d.isoformat()
                after = capacity(rows, events, now, tz, days=days, hours=hours)
                if not after["short"] or after["short"]["date"] > s["date"] or (after["short"]["date"] == s["date"] and after["short"]["minutes"] < s["minutes"]):
                    # hellere en dag, hvor det hele går op, end bare den næste
                    if best is None or (best[2]["short"] and not after["short"]):
                        best = (t, d, after)
                    if not after["short"]:
                        break
            row["due"] = old
            if best:
                break
        if not best:
            break
        t, d, cap = best
        next(r for r in rows if str(r.get("id")) == t["id"])["due"] = d.isoformat()
        moves.append({"id": t["id"], "title": t["title"], "minutes": t["need"], "from": t["due"].isoformat(), "to": d.isoformat()})
    return {"moves": moves, "solved": not cap["short"]} if moves else {"moves": [], "solved": False}


def closing(tasks: list[dict], events, now: datetime, tz, hours: dict | None = None) -> dict:
    """Luk dagen: hvad blev klaret, hvad blev ikke, og hvornår er der plads til det? → {done, minutes, left, first}"""
    today = now.astimezone(tz).date()
    done = [t for t in tasks or [] if isinstance(t, dict) and t.get("done") and isinstance(t.get("doneAt"), (int, float)) and datetime.fromtimestamp(t["doneAt"] / 1000, tz).date() == today]
    dawn = datetime.combine(today + timedelta(days=1), time.min, tz)
    p = plan(tasks, events, dawn, tz, days=7, hours=hours)
    days = {b["id"]: b["start"][:10] for b in reversed(p["blocks"])}
    left = [t for t in open_tasks(tasks, _timed(events, tz), now, tz)[0] if t["due"] and t["due"] <= today]
    first = min((x for x in p["events"] if x["start"][:10] == dawn.date().isoformat()), key=lambda x: x["start"], default=None)
    return {"done": [{"id": str(t.get("id")), "title": _title(t), "minutes": t.get("brugt")} for t in done], "minutes": sum(int(t["brugt"]) for t in done if isinstance(t.get("brugt"), (int, float))),
            "left": [{"id": t["id"], "title": t["title"], "minutes": t["need"], "to": days.get(t["id"]) or (today + timedelta(days=1)).isoformat(), "room": t["id"] in days} for t in left], "first": first}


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
