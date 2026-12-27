"""Jarvis lærer af dine svar: det, du bliver ved med at sige nej tak til, kommer længere ned og forsvinder til sidst.

Kun rækkefølgen ændres. Det, der haster, bliver aldrig skjult, og rettigheder kan ikke læres. Man kan altid begynde forfra."""
from __future__ import annotations

DOWN = {"important": "low"}
MIN_DOWN, MIN_HIDE = 3, 6
# Pligter med penge eller andres tid på spil kan flyttes ned, men ikke skjules
NEVER_HIDE = {"regning_forfalden", "godkendelse_venter", "opgave_fejlet", "dokument_frist", "aftale_konflikt", "saldo_lav"}


def tally(log: list[tuple[str, str]]) -> dict[str, dict]:
    """log = [(handling, nøgle)] i rækkefølge. Kun det seneste svar på hver sag tæller, og et fortrudt svar tæller ikke."""
    last: dict[str, str] = {}
    for what, key in log:
        last[key] = what
    out: dict[str, dict] = {}
    for key, what in last.items():
        c = out.setdefault(key.split(":", 1)[0], {"ja": 0, "nej": 0})
        if what in ("accept", "done"):
            c["ja"] += 1
        elif what == "reject":
            c["nej"] += 1
    return out


def verdict(kind: str, c: dict | None) -> str:
    """"" (uændret), "ned" eller "skjul"."""
    if not c or c["nej"] < MIN_DOWN or c["nej"] < 3 * max(1, c["ja"]):
        return ""
    return "skjul" if c["nej"] >= MIN_HIDE and not c["ja"] and kind not in NEVER_HIDE else "ned"


def adjust(found: list[dict], tal: dict[str, dict]) -> tuple[list[dict], list[str]]:
    """→ (anbefalinger, skjulte slags). Aftrykket røres ikke, så en flyttet sag ikke ligner en ny."""
    out, hidden = [], []
    for r in found:
        v = verdict(r["kind"], tal.get(r["kind"]))
        if v == "skjul" and r["priority"] != "urgent":
            hidden.append(r["kind"])
            continue
        if v and r["priority"] in DOWN:
            c = tal[r["kind"]]
            r = {**r, "priority": DOWN[r["priority"]], "learned": f"Står længere nede, fordi du har sagt nej tak til {c['nej']} af {c['nej'] + c['ja']} af den slags."}
        out.append(r)
    return out, sorted(set(hidden))
