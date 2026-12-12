"""Betingede rutiner: "kør kun, hvis …" på data fra en webhook (fx Shopify-ordre, Zapier, formular).

Rutinens config["when"] = {"match": "all"|"any", "rules": [{"field": "ordre.total", "op": ">", "value": "1000"}, …]}.
Felter er stier i webhook-data (punktum mellem niveauer, tal for lister: "linjer.0.navn"). Rene funktioner – ingen
kode køres, kun faste sammenligninger. Uden regler køres rutinen altid.
"""
from __future__ import annotations

import re
from typing import Any

OPS = {"=": "er", "!=": "er ikke", ">": "er større end", "<": "er mindre end", ">=": "er mindst", "<=": "er højst",
       "contains": "indeholder", "!contains": "indeholder ikke", "exists": "findes", "!exists": "findes ikke"}
MAX_RULES = 10


def get_path(data: Any, path: str) -> tuple[bool, Any]:
    """Slå "a.b.0.c" op i data (dict/list, også JSON-tekst øverst). → (fundet, værdi)."""
    cur = data
    for part in [p for p in str(path or "").split(".") if p != ""]:
        if isinstance(cur, dict):
            if part in cur:
                cur = cur[part]
                continue
            low = {str(k).lower(): v for k, v in cur.items()}
            if part.lower() in low:
                cur = low[part.lower()]
                continue
            return False, None
        if isinstance(cur, list) and re.fullmatch(r"-?\d+", part) and -len(cur) <= int(part) < len(cur):
            cur = cur[int(part)]
            continue
        return False, None
    return True, cur


def _num(v: Any) -> float | None:
    """Tal fra "1.234,50 kr", "1234.5", 1234 → float. Dansk og engelsk skrivemåde."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = re.sub(r"[^\d,.\-]", "", str(v or ""))
    if not s or s in "-.,":
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".") if len(s.split(",")[-1]) != 3 else s.replace(",", "")
    elif re.fullmatch(r"-?\d{1,3}(\.\d{3})+", s):      # dansk tusindtal: 1.500 / 12.000.000
        s = s.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return None


def check_rule(data: Any, rule: dict) -> bool:
    op = rule.get("op", "=")
    found, val = get_path(data, rule.get("field", ""))
    if op == "exists":
        return found and val not in (None, "")
    if op == "!exists":
        return not found or val in (None, "")
    if not found:
        return op in ("!=", "!contains")
    want = rule.get("value", "")
    if op in ("contains", "!contains"):
        hay = " ".join(map(str, val)) if isinstance(val, list) else str(val)
        hit = str(want).lower() in hay.lower()
        return hit if op == "contains" else not hit
    a, b = _num(val), _num(want)
    if op in (">", "<", ">=", "<="):
        if a is None or b is None:
            return False
        return {">": a > b, "<": a < b, ">=": a >= b, "<=": a <= b}[op]
    same = (a == b) if (a is not None and b is not None) else str(val).strip().lower() == str(want).strip().lower()
    return same if op == "=" else not same


def normalize(when: Any) -> dict | None:
    """Rens brugerens regler (fra appen). Ugyldige regler droppes; ingen regler → None."""
    if not isinstance(when, dict):
        return None
    rules = []
    for r in (when.get("rules") or [])[:MAX_RULES]:
        if not isinstance(r, dict) or r.get("op") not in OPS or not str(r.get("field", "")).strip():
            continue
        rules.append({"field": str(r["field"]).strip()[:120], "op": r["op"], "value": str(r.get("value", ""))[:200]})
    return {"match": "any" if when.get("match") == "any" else "all", "rules": rules} if rules else None


def passes(when: Any, data: Any) -> bool:
    w = normalize(when)
    if not w:
        return True
    hits = [check_rule(data, r) for r in w["rules"]]
    return any(hits) if w["match"] == "any" else all(hits)


def describe(when: Any) -> str:
    """'ordre.total er større end 1000 og kunde.land er DK' – til listen i appen og loggen."""
    w = normalize(when)
    if not w:
        return ""
    parts = [f"{r['field']} {OPS[r['op']]}" + ("" if r["op"] in ("exists", "!exists") else f" {r['value']}") for r in w["rules"]]
    return (" eller " if w["match"] == "any" else " og ").join(parts)
