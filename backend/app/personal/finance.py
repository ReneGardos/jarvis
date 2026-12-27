"""Privatøkonomi og firma hver for sig, regnet på det, der er registreret. Rene funktioner, intet gættes.

Privat = Regninger i appen. Firma = fakturaer og udgifter i Firma. Uden en bankforbindelse kendes saldo og løn ikke, og det
siges i `mangler` i stedet for at blive udeladt i stilhed."""
from __future__ import annotations

from datetime import date, timedelta
from statistics import median

from app.personal.context import name_key

CADENCES = (("måned", 26, 35, 1), ("kvartal", 80, 100, 3), ("halvår", 170, 195, 6), ("år", 350, 380, 12))


def day(v) -> date | None:
    try:
        return date.fromisoformat(str(v)[:10])
    except (TypeError, ValueError):
        return None


def num(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def kr(n: float) -> str:
    return f"{round(n):,}".replace(",", ".") + " kr."


def add_months(d: date, n: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    for dd in (d.day, 30, 29, 28):
        try:
            return date(y, m + 1, dd)
        except ValueError:
            continue
    return date(y, m + 1, 28)


def invoice_total(i: dict) -> float:
    return sum(num(x.get("antal")) * num(x.get("pris")) for x in i.get("linjer") or [] if isinstance(x, dict)) * 1.25


def recurring(bills: list[dict]) -> list[dict]:
    """Faste betalinger: samme kreditor med jævne mellemrum. Mindst tre gange, for årlige mindst to."""
    groups: dict[str, list[tuple[date, dict]]] = {}
    for b in bills or []:
        d, k = day(b.get("forfald")), name_key(b.get("kreditor"))
        if d and k and k != "regning":
            groups.setdefault(k, []).append((d, b))
    out = []
    for k, xs in groups.items():
        xs.sort(key=lambda x: x[0])
        uniq = [x for i, x in enumerate(xs) if i == 0 or (x[0] - xs[i - 1][0]).days > 5]      # to regninger samme uge er ikke et mønster
        gaps = [(b[0] - a[0]).days for a, b in zip(uniq, uniq[1:])]
        if not gaps:
            continue
        mid = median(gaps)
        c = next((c for c in CADENCES if c[1] <= mid <= c[2]), None)
        if not c or (len(uniq) < 3 and c[0] != "år") or any(abs(g - mid) > mid * 0.25 for g in gaps):
            continue
        last, prev = uniq[-1], uniq[-2]
        amount, before = num(last[1].get("beloeb")), num(prev[1].get("beloeb"))
        out.append({"key": k, "kreditor": str(last[1].get("kreditor")), "hver": c[0], "beloeb": amount, "foer": before, "seneste": last[0].isoformat(),
                    "naeste": add_months(last[0], c[3]).isoformat(), "pr_maaned": round(amount / c[3], 2), "antal": len(uniq), "ids": [str(x[1].get("id")) for x in uniq]})
    return sorted(out, key=lambda x: -x["pr_maaned"])


def duplicates(bills: list[dict]) -> list[tuple[dict, dict]]:
    """Samme kreditor og beløb med højst 10 dage imellem, hvor mindst én er ubetalt. Kan være den samme regning to gange."""
    xs = [b for b in bills or [] if num(b.get("beloeb")) > 0 and name_key(b.get("kreditor")) not in ("", "regning")]
    out = []
    for i, a in enumerate(xs):
        for b in xs[i + 1:]:
            da, db = day(a.get("forfald")), day(b.get("forfald"))
            if (name_key(a["kreditor"]) == name_key(b["kreditor"]) and num(a["beloeb"]) == num(b["beloeb"]) and da and db and abs((da - db).days) <= 10
                    and not (a.get("status") == b.get("status") == "betalt")):
                out.append((a, b))
    return out


def overview(docs: dict, today: date) -> dict:
    bills = [b for b in docs.get("bills") or [] if isinstance(b, dict)]
    open_ = sorted((b for b in bills if b.get("status") != "betalt" and day(b.get("forfald"))), key=lambda b: b["forfald"])
    row = lambda b: {"id": b.get("id"), "kreditor": b.get("kreditor"), "beloeb": num(b.get("beloeb")), "forfald": b.get("forfald")}  # noqa: E731
    subs = recurring(bills)
    first = today.replace(day=1)
    forecast = []
    for n in range(3):
        a, b = add_months(first, n), add_months(first, n + 1)
        known = [x for x in open_ if a <= day(x["forfald"]) < b]
        have = {name_key(x.get("kreditor")) for x in bills if day(x.get("forfald")) and a <= day(x["forfald"]) < b}
        expected = [s for s in subs if s["key"] not in have and any(a <= d < b for d in _dates(s, b))]
        forecast.append({"maaned": a.isoformat()[:7], "registreret": round(sum(num(x["beloeb"]) for x in known), 2),
                         "forventet": round(sum(s["beloeb"] for s in expected), 2), "forventede": [s["kreditor"] for s in expected]})
    inv = [i for i in docs.get("business.invoices") or [] if isinstance(i, dict)]
    exp = [e for e in docs.get("business.expenses") or [] if isinstance(e, dict)]
    this = lambda x: (d := day(x.get("dato"))) is not None and first <= d <= today  # noqa: E731
    out = {"privat": {"forfaldne": [row(b) for b in open_ if day(b["forfald"]) < today], "naeste_30_dage": [row(b) for b in open_ if today <= day(b["forfald"]) <= today + timedelta(days=30)],
                      "faste": subs, "faste_pr_maaned": round(sum(s["pr_maaned"] for s in subs), 2),
                      "maaneden": {"i_alt": round(sum(num(b.get("beloeb")) for b in bills if (d := day(b.get("forfald"))) and d.isoformat()[:7] == today.isoformat()[:7]), 2),
                                   "betalt": round(sum(num(b.get("beloeb")) for b in bills if b.get("status") == "betalt" and (d := day(b.get("forfald"))) and d.isoformat()[:7] == today.isoformat()[:7]), 2)}},
           "prognose": forecast,
           "mangler": ["Saldo, løn og kortkøb: der er ingen bank forbundet, så Jarvis kender dem ikke."]}
    if inv or exp:
        out["firma"] = {"faktureret": round(sum(invoice_total(i) for i in inv if i.get("status") != "kladde" and this(i)), 2),
                        "tilgode": round(sum(invoice_total(i) for i in inv if i.get("status") == "sendt"), 2),
                        "udgifter": round(sum(num(e.get("beloeb")) for e in exp if this(e)), 2)}
    return out


def _dates(s: dict, until: date) -> list[date]:
    step = next(c[3] for c in CADENCES if c[0] == s["hver"])
    d, out = day(s["naeste"]), []
    while d and d < until and len(out) < 24:
        out.append(d)
        d = add_months(d, step)
    return out


def as_text(o: dict) -> str:
    p = o["privat"]
    lines = [f"Forfaldne regninger: {len(p['forfaldne'])} ({kr(sum(b['beloeb'] for b in p['forfaldne']))})",
             f"Næste 30 dage: {len(p['naeste_30_dage'])} ({kr(sum(b['beloeb'] for b in p['naeste_30_dage']))})",
             f"Faste betalinger: {len(p['faste'])}, cirka {kr(p['faste_pr_maaned'])} om måneden"]
    lines += [f"- {s['kreditor']}: {kr(s['beloeb'])} hver {s['hver']}, næste cirka {s['naeste']} (forudsigelse)" for s in p["faste"][:12]]
    lines += [f"{f['maaned']}: {kr(f['registreret'])} registreret, {kr(f['forventet'])} forventet (forudsigelse)" for f in o["prognose"]]
    if o.get("firma"):
        f = o["firma"]
        lines.append(f"Firma denne måned: faktureret {kr(f['faktureret'])} inkl. moms, tilgode {kr(f['tilgode'])}, udgifter {kr(f['udgifter'])}")
    return "\n".join([*lines, *[f"Mangler: {m}" for m in o["mangler"]]])
