"""Privatøkonomi og firma hver for sig, regnet på det, der er registreret. Rene funktioner, intet gættes.

Privat = Regninger i appen og bankkontoen, hvis den er forbundet. Firma = fakturaer og udgifter i Firma. Det, der ikke kendes,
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


def from_bank(accounts: list[dict], rows: list[dict], today: date) -> dict:
    """Saldo, ind og ud denne måned, faste betalinger og usædvanlige udgifter fra bankens posteringer (kun kroner)."""
    dkk = [r for r in rows if str(r.get("valuta") or "DKK") == "DKK" and day(r.get("dato"))]
    out = [r for r in dkk if num(r.get("beloeb")) < 0]
    who = lambda r: str(r.get("modpart") or r.get("tekst") or "").strip()  # noqa: E731
    month = [r for r in dkk if day(r["dato"]).isoformat()[:7] == today.isoformat()[:7]]
    fixed = recurring([{"id": n, "kreditor": who(r), "beloeb": -num(r["beloeb"]), "forfald": r["dato"]} for n, r in enumerate(out)])
    known, normal = {s["key"] for s in fixed}, median([-num(r["beloeb"]) for r in out]) if out else 0
    seen = {name_key(who(r)) for r in out if (today - day(r["dato"])).days > 14}
    odd = [{"hvem": who(r) or "Ukendt", "beloeb": -num(r["beloeb"]), "dato": r["dato"]} for r in out
           if (today - day(r["dato"])).days <= 14 and -num(r["beloeb"]) >= max(1000, 4 * normal) and name_key(who(r)) not in known | seen] if len(out) >= 20 else []
    income = recurring([{"id": n, "kreditor": who(r), "beloeb": num(r["beloeb"]), "forfald": r["dato"]} for n, r in enumerate(dkk) if num(r["beloeb"]) > 0])
    loose = [r for r in out if name_key(who(r)) not in known and -num(r["beloeb"]) < max(1000, 4 * normal)]
    span = max(1, (today - min((day(r["dato"]) for r in out), default=today)).days)
    konti = [{"konto": a.get("konto"), "saldo": num(a.get("saldo")), "valuta": a.get("valuta") or "DKK", "dato": a.get("dato")} for a in accounts]
    return {"konti": konti, "saldo": round(sum(k["saldo"] for k in konti if k["valuta"] == "DKK"), 2), "ind": round(sum(num(r["beloeb"]) for r in month if num(r["beloeb"]) > 0), 2),
            "ud": round(-sum(num(r["beloeb"]) for r in month if num(r["beloeb"]) < 0), 2), "faste": fixed, "usaedvanlige": odd[:5],
            "ind_faste": income, "dagligt": round(-sum(num(r["beloeb"]) for r in loose) / span, 2) if span >= 28 else None}


def overview(docs: dict, today: date, bank: dict | None = None, bank_error: str = "", spend: list[dict] | None = None) -> dict:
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
           "mangler": []}
    if bank:
        due = sum(b["beloeb"] for b in out["privat"]["forfaldne"] + out["privat"]["naeste_30_dage"])
        out["bank"] = {**bank, "efter_regninger": round(bank["saldo"] - due, 2)}
    else:
        out["mangler"].append(f"Saldo, løn og kortkøb: {bank_error}" if bank_error else "Saldo, løn og kortkøb: der er ingen bank forbundet, så Jarvis kender dem ikke.")
    if spend is not None:
        out["kategorier"] = spend
    if inv or exp:
        out["firma"] = {"faktureret": round(sum(invoice_total(i) for i in inv if i.get("status") != "kladde" and this(i)), 2),
                        "tilgode": round(sum(invoice_total(i) for i in inv if i.get("status") == "sendt"), 2),
                        "udgifter": round(sum(num(e.get("beloeb")) for e in exp if this(e)), 2)}
    return out


def cashflow(bills: list[dict], today: date, start: float, *, fixed=(), income=(), daily: float | None = None, days: int = 60) -> dict:
    """Saldoen dag for dag, ud fra kendte regninger, faste betalinger og fast indkomst. → {start, dage, lavest, poster, dagligt}
    dagligt er det almindelige småforbrug målt i banken. Kendes det ikke, er kurven for pæn, og det siger `usikkert`."""
    end, posts = today + timedelta(days=days), []

    def add(d: date, who, amount: float, kind: str) -> None:
        posts.append({"dato": max(d, today).isoformat(), "hvem": str(who or "Ukendt")[:80], "beloeb": round(amount, 2), "slags": kind})
    known = [b for b in bills or [] if isinstance(b, dict) and day(b.get("forfald"))]
    for b in known:
        if b.get("status") != "betalt" and day(b["forfald"]) <= end:
            add(day(b["forfald"]), b.get("kreditor"), -num(b.get("beloeb")), "regning")
    own = recurring(known)
    seen = {s["key"] for s in own}
    for s in [*own, *[f for f in fixed if f["key"] not in seen]]:
        have = [day(b["forfald"]) for b in known if name_key(b.get("kreditor")) == s["key"]]
        for d in _dates(s, end + timedelta(days=1)):
            if d >= today - timedelta(days=5) and not any(abs((h - d).days) <= 10 for h in have):      # står den allerede som regning, tælles den ikke to gange
                add(d, s["kreditor"], -s["beloeb"], "forventet")
    for s in income:
        for d in _dates(s, end + timedelta(days=1)):
            if d > today:
                add(d, s["kreditor"], s["beloeb"], "indkomst")
    posts.sort(key=lambda p: (p["dato"], p["beloeb"]))
    curve, bal = [], float(start)
    for n in range(days + 1):
        d = (today + timedelta(days=n)).isoformat()
        bal += sum(p["beloeb"] for p in posts if p["dato"] == d) - (num(daily) if n else 0)
        curve.append({"dato": d, "saldo": round(bal)})
    low = min(curve, key=lambda c: c["saldo"])
    unsure = [*([] if daily is not None else ["Dagligt forbrug er ikke regnet med."]), *([] if income else ["Jeg kender ingen fast indkomst."])]
    return {"start": round(float(start)), "dage": curve, "lavest": low, "poster": posts, "dagligt": round(daily) if daily is not None else None, "usikkert": unsure}


def afford(flow: dict, amount: float, on: date, buffer: float = 1000) -> dict:
    """Hvad sker der med saldoen, hvis der bruges `amount` den dag? → {svar: "plads"|"stramt"|"ikke", lavest, tidligst, tekst}"""
    after = [c for c in flow["dage"] if c["dato"] >= on.isoformat()] or flow["dage"][-1:]
    low = min(after, key=lambda c: c["saldo"])
    rest = low["saldo"] - amount
    svar = "plads" if rest >= buffer else "stramt" if rest >= 0 else "ikke"
    later = None
    if svar != "plads":
        floor = float("inf")
        for c in reversed(flow["dage"]):                      # den første dag, hvor der er plads hele vejen frem
            floor = min(floor, c["saldo"])
            if floor - amount < buffer:
                break
            later = c["dato"]
    d = day(low["dato"])
    text = {"plads": f"Ja, det ser ud til at gå. Når {kr(amount)} er brugt, er det laveste, din saldo kommer ned på, {kr(rest)}, omkring {d.day}/{d.month}.",
            "stramt": f"Det bliver stramt. Når {kr(amount)} er brugt, er der kun {kr(rest)} tilbage omkring {d.day}/{d.month}.",
            "ikke": f"Nej, ikke uden at gå i minus. Du kommer til at mangle {kr(-rest)} omkring {d.day}/{d.month}."}[svar]
    if later and later > on.isoformat():
        x = day(later)
        text += f" Fra {x.day}/{x.month} er der bedre plads."
    return {"svar": svar, "beloeb": amount, "dato": on.isoformat(), "lavest": {"dato": low["dato"], "saldo": round(rest)}, "tidligst": later, "tekst": text, "usikkert": flow["usikkert"]}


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
    if o.get("bank"):
        b = o["bank"]
        lines += [f"Saldo: {kr(b['saldo'])}. Efter kendte regninger de næste 30 dage: {kr(b['efter_regninger'])}", f"Denne måned: ind {kr(b['ind'])}, ud {kr(b['ud'])}"]
        lines += [f"- Fast i banken: {s['kreditor']}, {kr(s['beloeb'])} hver {s['hver']}" for s in b["faste"][:12]] + [f"- Usædvanlig udgift: {x['hvem']}, {kr(x['beloeb'])} den {x['dato']}" for x in b["usaedvanlige"]]
    if o.get("firma"):
        f = o["firma"]
        lines.append(f"Firma denne måned: faktureret {kr(f['faktureret'])} inkl. moms, tilgode {kr(f['tilgode'])}, udgifter {kr(f['udgifter'])}")
    if o.get("flow"):
        w = o["flow"]["lavest"]
        lines.append(f"Laveste saldo de næste 60 dage: {kr(w['saldo'])} den {w['dato']} (forudsigelse). {' '.join(o['flow']['usikkert'])}")
    lines += [f"{c['navn']}: {kr(c['brugt'])} brugt" + (f" af {kr(c['graense'])}" if c["graense"] else "") for c in o.get("kategorier") or []]
    return "\n".join([*lines, *[f"Mangler: {m}" for m in o["mangler"]]])
