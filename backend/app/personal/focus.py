"""Hvad er det bedste at gøre lige nu? Én ting, med grunden, og et par andre at vælge imellem. Rene funktioner, ingen AI.

Der regnes med frist, vigtighed, om nogen venter, penge, og om det kan nås, før næste aftale. Uden for arbejdstiden siger
Jarvis hellere, at det kan vente, end at han finder på noget."""
from __future__ import annotations

from datetime import datetime, timedelta

from app.personal import planner as PL
from app.personal.insights import ONLINE, _timed

MAX_WINDOW = 240
CALM_BELOW = 45                                # uden for arbejdstiden skal det mindst være så vigtigt
WAITS = {"mail_ubesvaret", "aftale_konflikt", "godkendelse_venter", "tilbud_opfoelgning", "venter_svar"}
MONEY = {"regning_forfalden", "faktura_forfalden", "regning_dobbelt", "saldo_lav"}
SKIP = {"opgaver_hober_sig_op", "uge_presset", "faerdighed_fejler"}      # handler om listen, ikke om én ting


def hm(n: int) -> str:
    """135 → "2 t 15 min"."""
    h, m = divmod(max(0, int(n)), 60)
    return " ".join(x for x in (f"{h} t" if h else "", f"{m} min" if m or not h else "") if x)


def window(events, now: datetime, tz) -> tuple[int, dict | None, dict | None]:
    """→ (minutter til næste aftale, næste aftale, den aftale, der er i gang)."""
    timed = _timed(events, tz)
    on = next((x for s, e, x in timed if s <= now < e), None)
    for s, e, x in timed:
        if s > now:
            place = str(x.get("location") or "")
            go = s - timedelta(minutes=PL.TRAVEL) if place and not ONLINE.search(place) else s
            left = max(0, int((go - now).total_seconds() // 60))
            return min(left, MAX_WINDOW), ({"title": str(x.get("title") or "Aftale")[:120], "start": s.astimezone(tz).isoformat(), "travel": go != s} if left <= MAX_WINDOW else None), on
    return MAX_WINDOW, None, on


def _task(t: dict) -> dict:
    s, why, left = 0, [], t["left"]
    if left is not None:
        s += 55 if left < 0 else 42 if left == 0 else 28 if left == 1 else max(4, 20 - 2 * left)
        why.append("Fristen er overskredet" if left < 0 else "Frist i dag" if left == 0 else "Frist i morgen" if left == 1 else f"Frist om {left} dage")
    if t["pri"] == 1:
        s += 14
        why.append("Du har sat den som vigtig")
    if t["missed"]:
        s += 8
        why.append("Den blev ikke klaret, da den stod i kalenderen")
    return {"type": "opgave", "id": t["id"], "title": t["title"], "minutes": t["need"], "basis": t["basis"], "score": s, "why": why}


def _rec(r: dict) -> dict:
    s, why = {"urgent": 50, "important": 26}.get(r["priority"], 6), []
    if r["priority"] == "urgent":
        why.append("Det haster")
    if r["kind"] in WAITS:
        s += 12
        why.append("Nogen venter på dig")
    if r["kind"] in MONEY:
        s += 8
        why.append("Der er penge på spil")
    prep = (r.get("action") or {}).get("type") == "job"
    return {"type": "anbefaling", "id": r["id"], "title": r["title"], "minutes": 2 if prep else 10, "basis": "skoen", "score": s, "why": why + (["Du skal kun sige ja"] if prep else [])}


def best(tasks: list[dict], recs: list[dict], events, now: datetime, tz, *, minutes: int | None = None, hours: dict | None = None) -> dict:
    """→ {window, until, on, calm, best, others, text}"""
    h, local = {**PL.DEFAULT, **(hours or {})}, now.astimezone(tz)
    free, until, on = window(events, now, tz)
    room = min(minutes, MAX_WINDOW) if minutes else free
    cands = [_task(t) for t in PL.open_tasks(tasks, _timed(events, tz), now, tz)[0]] + [_rec(r) for r in recs if r["kind"] not in SKIP]
    out = []
    for c in cands:
        if c["minutes"] > room:
            if c["type"] != "opgave" or c["minutes"] <= 60 or room < 25:      # kan hverken nås eller begyndes
                continue
            c["score"] -= 12
            c["why"].append(f"Du kan nå at komme i gang. Hele opgaven tager {hm(c['minutes'])}")
        elif c["minutes"] >= room * 0.6 and room < MAX_WINDOW:
            c["score"] += 6                                                   # udnytter hullet, i stedet for at splitte det
            c["why"].append("Den passer til den tid, du har")
        elif c["minutes"] <= 10:
            c["score"] += 6
            c["why"].append("Den er hurtigt overstået")
        out.append(c)
    out.sort(key=lambda c: (-c["score"], c["minutes"]))
    work = h["from"] <= local.strftime("%H:%M") < h["to"] and (local.weekday() < 5 or h["weekend"])
    calm = not work and not minutes and (not out or out[0]["score"] < CALM_BELOW)
    if not cands:
        text = "Du har ikke noget, der venter."
    elif calm:
        text = "Der er ikke noget, som ikke kan vente til næste arbejdsdag."
    elif not out:
        text = f"Der er ikke noget, du kan nå på {hm(room)}."
    else:
        text = f"{out[0]['title']}." + (f" {out[0]['why'][0]}." if out[0]["why"] else "")
    return {"window": room, "until": until, "on": {"title": str(on.get("title") or "Aftale")[:120]} if on else None, "calm": calm, "best": None if calm or not out else out[0], "others": out[1:4] if not calm else [], "text": text}


def headline(cap: dict, events, now: datetime, tz) -> str:
    """Dagen i to sætninger: hvor meget er bundet, hvor meget er ledigt, og går det op?"""
    today = now.astimezone(tz).date()
    n = sum(1 for s, e, _ in _timed(events, tz) if s.astimezone(tz).date() == today and e > now)
    d = cap["days"][0]
    a = f"{'Ingen aftaler' if not n else 'Én aftale' if n == 1 else f'{n} aftaler'} resten af dagen"
    if not d["free"] and not d["due"]:
        return f"{a}."
    a += f", {hm(d['free'])} ledig arbejdstid" if d["free"] else ", ingen ledig arbejdstid"
    if d["due"] > d["free"]:
        return f"{a}. Det, der har frist nu, tager {hm(d['due'])}, så der mangler {hm(d['due'] - d['free'])}."
    return f"{a}. " + (f"Det, der har frist nu, tager {hm(d['due'])}, så det kan nås." if d["due"] else "Intet har frist i dag.")
