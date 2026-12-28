"""Hvornår må Jarvis forstyrre, og hvad er nyt siden sidst? Rene funktioner.

Tre niveauer: haster → besked med det samme (også i stilletiden, hvis brugeren selv har sat tidspunktet), vigtigt → når
stilletiden er slut, lav → kun i overblikket. Det samme uændrede meldes aldrig to gange."""
from __future__ import annotations

from datetime import datetime, timedelta

QUIET_DEFAULT = {"on": True, "from": "22:00", "to": "06:00"}
MAX_PUSH_DAY = 4
# Kun det her giver en notifikation. Regninger, aftaler og frister har allerede deres egne påmindelser (proactive.py).
PUSH_KINDS = {"aftale_konflikt", "godkendelse_venter", "opgave_fejlet", "regning_dobbelt", "aftale_forbered", "dokument_frist", "rejse_mangler", "venter_svar", "dokument_aendret", "uge_presset", "saldo_lav"}
HIDDEN = {"rejected", "done", "accepted"}
KEEP_DAYS = 90


def _minutes(v, fallback: str) -> int:
    for x in (v, fallback):
        try:
            h, m = str(x).split(":")
            if 0 <= int(h) < 24 and 0 <= int(m) < 60:
                return int(h) * 60 + int(m)
        except ValueError:
            continue
    return 0


def quiet_of(prefs: dict | None) -> dict:
    q = ((prefs or {}).get("personal") or {}).get("quiet")
    return {**QUIET_DEFAULT, **(q if isinstance(q, dict) else {})}


def is_quiet(prefs: dict | None, local: datetime) -> bool:
    q = quiet_of(prefs)
    if not q["on"]:
        return False
    a, b, n = _minutes(q["from"], QUIET_DEFAULT["from"]), _minutes(q["to"], QUIET_DEFAULT["to"]), local.hour * 60 + local.minute
    return False if a == b else a <= n < b if a < b else n >= a or n < b


def reconcile(existing: dict[str, dict], found: list[dict], ok_sources: set[str], now: datetime) -> dict:
    """Sammenlign det, der er gemt, med det, der gælder nu. existing: {key: {status, fingerprint, source, snooze_until, last_seen}}.
    → {"new": [rec], "changed": [rec], "same": [key], "wake": [key], "resolved": [key], "purge": [key]}

    En kilde, der ikke svarede, må aldrig få noget til at se løst ud: kun kilder i ok_sources kan lukke en anbefaling."""
    out: dict = {k: [] for k in ("new", "changed", "same", "wake", "resolved", "purge")}
    keys = set()
    for r in found:
        keys.add(r["key"])
        old = existing.get(r["key"])
        if not old:
            out["new"].append(r)
        elif old["fingerprint"] != r["fingerprint"]:
            out["changed"].append(r)
        elif old["status"] == "resolved" or (old["status"] == "snoozed" and old.get("snooze_until") and old["snooze_until"] <= now):
            out["wake"].append(r["key"])
        else:
            out["same"].append(r["key"])
    for k, old in existing.items():
        if k in keys:
            continue
        if old["status"] in ("open", "snoozed", "accepted") and old["source"] in ok_sources:
            out["resolved"].append(k)
        elif old["status"] in ("resolved", "rejected", "done") and old.get("last_seen") and now - old["last_seen"] > timedelta(days=KEEP_DAYS):
            out["purge"].append(k)
    return out


def to_push(rows: list[dict], prefs: dict | None, local: datetime, sent_today: int) -> list[dict]:
    """Åbne anbefalinger, der ikke er meldt før. Højst MAX_PUSH_DAY om dagen, og ingen i stilletiden."""
    if is_quiet(prefs, local):
        return []
    order = {"urgent": 0, "important": 1}
    xs = [r for r in rows if r["status"] == "open" and not r.get("notified_at") and r["kind"] in PUSH_KINDS and r["priority"] in order]
    return sorted(xs, key=lambda r: order[r["priority"]])[:max(0, MAX_PUSH_DAY - sent_today)]
