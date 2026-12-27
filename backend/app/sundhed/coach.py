"""Diskrete påmindelser, når appen er lukket. Samme regler som `indsigter` i lite/sundhed-regn.js, men kun de få, der er værd at sende. Rene funktioner."""
from __future__ import annotations

from datetime import date, timedelta

PAUSE_DAYS = 7          # samme emne højst én gang om ugen


def _num(v) -> float | None:
    try:
        return float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        return None


def _day(x: dict) -> date | None:
    try:
        return date.fromisoformat(str(x.get("dato"))[:10])
    except ValueError:
        return None


def trend(points: list[tuple[int, float]]) -> float | None:
    """kg pr. dag (ret linje)."""
    n = len(points)
    if n < 4:
        return None
    mx, my = sum(p[0] for p in points) / n, sum(p[1] for p in points) / n
    sxx = sum((p[0] - mx) ** 2 for p in points)
    return sum((p[0] - mx) * (p[1] - my) for p in points) / sxx if sxx else None


def findings(items: list[dict], today: date) -> list[dict]:
    """→ [{key, title, body}]. Tomt, når brugeren er under 18, gravid eller har oplyst en spiseforstyrrelse."""
    rows = [x for x in items or [] if isinstance(x, dict)]
    p = next((x for x in rows if x.get("id") == "profil"), None)
    if not p or {"spis", "gravid"} & set(p.get("saerligt") or []) or (_num(p.get("alder")) or 99) < 18:
        return []
    within = lambda x, n: (d := _day(x)) is not None and 0 <= (today - d).days <= n  # noqa: E731
    out = []
    w = sorted({_day(x): _num(x.get("vaegt")) for x in rows if x.get("slags") == "krop" and _num(x.get("vaegt")) and within(x, 28)}.items())
    if len(w) >= 4 and (w[-1][0] - w[0][0]).days >= 18:
        t = (trend([((d - w[0][0]).days, v) for d, v in w]) or 0) * 7
        if p.get("maal") in ("byg", "styrke", "fedttab", "konkurrence") and abs(t) < 0.08:
            out.append({"key": "vaegt", "title": "Din vægt har stået stille", "body": f"I {(w[-1][0] - w[0][0]).days // 7} uger. Skal Jarvis se på din madplan?"})
    s = [_num(x.get("timer")) for x in rows if x.get("slags") == "soevn" and within(x, 6)]
    s = [x for x in s if x is not None]
    if len([x for x in s if x < 6.5]) >= 3:
        out.append({"key": "soevn", "title": "Du har sovet lidt i denne uge", "body": "Skal Jarvis gøre næste træning lettere?"})
    pr = next((x for x in rows if x.get("id") == "program"), None)
    if pr:
        days = [_day(x) for x in rows if x.get("slags") == "traening" and _day(x)]
        start = _day({"dato": pr.get("start")})
        last = max(days) if days else start
        if last and (today - last).days in range(8, 22):
            out.append({"key": "pause", "title": "Du har ikke trænet i en uge", "body": "Skal ugen lægges om, så den passer bedre?"})
    return out


def pick(found: list[dict], sent: dict, today: date, details: bool) -> dict | None:
    """Højst én ad gangen og samme emne højst hver uge. Uden details afslører beskeden intet på en låst skærm."""
    for f in found:
        try:
            last = date.fromisoformat(sent.get(f["key"], ""))
        except ValueError:
            last = None
        if last is None or today - last >= timedelta(days=PAUSE_DAYS):
            return f if details else {**f, "title": "Health & Performance", "body": "Jarvis har et forslag til din plan."}
    return None


# ---------------- målinger udefra (Apple Sundhed via Genveje, andre apps) ----------------
FIELDS = {"soevn": ("soevn", "timer", 0.5, 24), "hvilepuls": ("soevn", "hvilepuls", 25, 140), "skridt": ("soevn", "skridt", 0, 150000), "aktivkcal": ("soevn", "aktivkcal", 0, 10000),
          "vaegt": ("krop", "vaegt", 25, 350), "fedt": ("krop", "fedt", 3, 70), "muskel": ("krop", "muskel", 10, 150)}


def ingest(items: list[dict], payload: dict, today: date, now_ms: int) -> tuple[list[dict], list[str]]:
    """Fletter en måling ind. Det, brugeren selv har skrevet, overskrives aldrig. → (ny liste, det der blev gemt)."""
    try:
        d = date.fromisoformat(str(payload.get("dato") or today.isoformat())[:10])
    except ValueError:
        d = today
    if not timedelta(days=-1) <= today - d <= timedelta(days=400):
        return items, []
    out, saved = [dict(x) if isinstance(x, dict) else x for x in items], []
    src = "".join(c for c in str(payload.get("kilde") or "Apple Sundhed") if c.isalnum() or c in " -")[:30]
    for field, (kind, key, lo, hi) in FIELDS.items():
        v = _num(payload.get(field))
        if v is None:
            continue
        if field == "soevn" and v > 24:          # Genveje kan sende minutter eller sekunder
            v = v / 3600 if v > 1440 else v / 60
        if not lo <= v <= hi:
            continue
        pid = f"{'s' if kind == 'soevn' else 'k'}:{d.isoformat()}"
        row = next((x for x in out if isinstance(x, dict) and x.get("id") == pid), None)
        if row is None:
            row = {"id": pid, "slags": kind, "dato": d.isoformat(), "kilde": src, "createdAt": now_ms}
            out.append(row)
        auto = row.get("auto") or []
        if row.get(key) not in (None, "") and key not in auto:
            continue
        row[key], row["auto"], row["updatedAt"] = round(v, 2), sorted({*auto, key}), now_ms
        saved.append(field)
    return out, saved
