"""Dags-, uge- og månedsrapport ud fra det, der er registreret. Ren funktion: ingen AI, og tomme afsnit udelades."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.personal import finance as F
from app.personal.insights import RANK, dk, plural, when

KINDS = {"dag": "Dagsoverblik", "uge": "Ugerapport", "maaned": "Månedsrapport"}


def period(kind: str, today: date) -> tuple[date, date]:
    """Dag: i dag. Uge: mandag til søndag. Måned: hele måneden. Slutdatoen er med."""
    if kind == "uge":
        a = today - timedelta(days=today.weekday())
        return a, a + timedelta(days=6)
    if kind == "maaned":
        a = today.replace(day=1)
        return a, F.add_months(a, 1) - timedelta(days=1)
    return today, today


def build(kind: str, docs: dict, *, recs=(), events=(), jobs=(), now: datetime, timezone_name: str = "Europe/Copenhagen", missing=()) -> dict:
    if kind not in KINDS:
        raise ValueError("Ukendt rapport")
    tz = ZoneInfo(timezone_name)
    today = now.astimezone(tz).date()
    a, b = period(kind, today)
    inside = lambda d: d is not None and a <= d <= b  # noqa: E731
    local = lambda v: (w.astimezone(tz).date() if (w := when(v, tz)) else None)  # noqa: E731
    stamp = lambda ms: datetime.fromtimestamp(ms / 1000, tz).date() if isinstance(ms, (int, float)) and ms > 1e11 else None  # noqa: E731
    sections: list[dict] = []

    def add(title: str, items: list[str]) -> None:
        if items:
            sections.append({"title": title, "items": items[:12], "more": max(0, len(items) - 12)})

    open_ = sorted((r for r in recs if r.get("status", "open") == "open"), key=lambda r: RANK[r["priority"]])
    evs = sorted((e for e in events if (d := local(e.get("start"))) and max(a, today) <= d <= b), key=lambda e: str(e["start"]))
    label = lambda e: ("" if kind == "dag" else f"{dk(local(e['start']))} ") + ("" if e.get("all_day") else f"kl. {when(e['start'], tz).astimezone(tz):%H.%M} ") + str(e.get("title") or "Aftale")  # noqa: E731
    add("Aftaler" if kind == "dag" else "Kommende aftaler", [label(e) for e in evs])
    add("Kræver dig", [r["title"] for r in open_ if r["area"] == "pligt"])
    add("Mulige problemer", [r["title"] for r in open_ if r["area"] == "risiko"])
    tasks = [t for t in docs.get("tasks") or [] if isinstance(t, dict)]
    add("Opgaver med frist", [f"{t.get('title') or t.get('text')} ({dk(local(t.get('due')))})" for t in tasks if not t.get("done") and (d := local(t.get("due"))) and d <= b])
    bills = [x for x in docs.get("bills") or [] if isinstance(x, dict)]
    add("Regninger", [f"{x.get('kreditor')}: {F.kr(F.num(x.get('beloeb')))}, {dk(d)}" for x in bills if x.get("status") != "betalt" and (d := F.day(x.get("forfald"))) and d <= b])
    inv = [i for i in docs.get("business.invoices") or [] if isinstance(i, dict) and i.get("status") != "kladde" and inside(F.day(i.get("dato")))]
    visits = [j for j in docs.get("business.jobs") or [] if isinstance(j, dict) and j.get("status") != "aflyst" and inside(F.day(j.get("dato")))]
    firm = ([f"{plural(len(visits), 'vagt', 'vagter')}"] if visits else []) + ([f"Faktureret {F.kr(sum(F.invoice_total(i) for i in inv))} inkl. moms"] if inv else [])
    if kind != "dag":
        exp = [F.num(e.get("beloeb")) for e in docs.get("business.expenses") or [] if isinstance(e, dict) and inside(F.day(e.get("dato")))]
        firm += [f"Udgifter {F.kr(sum(exp))}"] if exp else []
    add("Firma", firm)
    done = [j for j in jobs if inside(local(j.get("finished_at"))) and j.get("status") == "succeeded"]
    working = [j for j in jobs if j.get("status") in ("queued", "running", "reviewing", "waiting_steps", "retrying")]
    add("Jarvis arbejder på", [str(j.get("goal") or "")[:100] for j in working])
    if kind != "dag":
        add("Klaret af dig", [str(t.get("title") or t.get("text")) for t in tasks if t.get("done") and inside(stamp(t.get("doneAt")))])
        paid = [x for x in bills if x.get("status") == "betalt" and inside(stamp(x.get("paidAt")))]
        add("Betalt", [f"{x.get('kreditor')}: {F.kr(F.num(x.get('beloeb')))}" for x in paid])
    add("Klaret af Jarvis", [str(j.get("goal") or "")[:100] for j in done])
    add("Muligheder", [r["title"] for r in open_ if r["area"] == "mulighed"])
    top = [{"title": r["title"], "advice": r["advice"], "id": r.get("id")} for r in open_[:3]]
    title = {"dag": f"Dagsoverblik {dk(today)}", "uge": f"Uge {today.isocalendar()[1]}", "maaned": f"Måneden {dk(a)} til {dk(b)}"}[kind]
    notes = [f"Ikke med: {m}" for m in missing]
    text = "\n".join([title, *(["", "Vigtigst:"] + [f"{n}. {t['title']}. {t['advice']}" for n, t in enumerate(top, 1)] if top else []),
                      *[x for s in sections for x in ("", s["title"] + ":", *[f"- {i}" for i in s["items"]], *([f"- og {s['more']} til"] if s["more"] else []))],
                      *(["", *notes] if notes else [])]) if sections or top else title + "\n\nDer er ikke noget at melde." + ("\n" + "\n".join(notes) if notes else "")
    return {"kind": kind, "title": title, "from": a.isoformat(), "to": b.isoformat(), "top": top, "sections": sections, "missing": list(missing), "text": text}


def brief_addition(recs: list[dict]) -> str:
    """Én sætning til morgenbriefen om det, de andre påmindelser ikke dækker."""
    new = [r for r in recs if r.get("status") == "open" and r["priority"] != "low" and r["kind"] not in ("regning_forfalden",)]
    if not new:
        return ""
    return f"Desuden: {new[0]['title']}" + (f" og {plural(len(new) - 1, 'ting', 'ting')} mere." if len(new) > 1 else ".")
