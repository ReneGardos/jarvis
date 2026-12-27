"""To udgaver af det samme dokument: hvad er ændret? Rene funktioner, ingen AI.

Udgaver kendes på navnet ("Lejekontrakt.pdf" og "Lejekontrakt v2.pdf") og på, at teksten ligner. Beløb, datoer og procenter står øverst,
for det er dem, der betyder noget i en aftale."""
from __future__ import annotations

import re
from difflib import SequenceMatcher

_NOISE = re.compile(r"\b(?:v|ver|version|rev|udgave)\s*\d+\b|\(\d+\)|\b20\d\d[-_. ]\d\d?[-_. ]\d\d?\b|\b\d\d?[-_. ]\d\d?[-_. ]20\d\d\b|\b(?:ny|nyeste|revideret|rettet|endelig|final|kopi|copy|underskrevet|signed|udkast|draft)\b", re.I)
_DATE = re.compile(r"\b\d{1,2}[./-]\s?\d{1,2}[./-]\s?\d{2,4}\b|\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\.?\s+(?:jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)\w*(?:\s+20\d\d)?", re.I)
_MONEY = re.compile(r"\d[\d.]*(?:,\d+)?\s*(?:kr\b|kroner|dkk|,-|%|procent)", re.I)
ORDER = {"beloeb": 0, "dato": 1, "tal": 2, "tekst": 3}
NAMES = {"beloeb": "Beløb", "dato": "Dato", "tal": "Tal", "tekst": "Tekst"}


def stem(filename: str) -> str:
    """Navnet uden udgave og dato. Andre numre bliver stående: Faktura 1001 og 1002 er ikke to udgaver."""
    name = re.sub(r"\.[A-Za-z0-9]{2,5}$", "", str(filename or "")).replace("_", " ")
    return re.sub(r"[\s\-.,]+", " ", _NOISE.sub(" ", re.sub(r"(?<=[a-zæøå])-(?=[a-zæøå])", " ", name, flags=re.I))).strip().lower()


def sentences(text: str) -> list[str]:
    parts = re.split(r"\n+|(?<=[a-zæøå)\d])[.;]\s+(?=[A-ZÆØÅ§])", str(text or "")[:300_000])
    return [p for p in (re.sub(r"\s+", " ", x).strip(" .;") for x in parts) if len(p) > 3][:3000]


def alike(a: str, b: str) -> float:
    """Hvor stor en del af den korteste tekst findes ordret i den anden?"""
    x, y = set(map(str.lower, sentences(a))), set(map(str.lower, sentences(b)))
    return len(x & y) / min(len(x), len(y)) if x and y else 0.0


def _kind(a: str, b: str) -> str:
    if sorted(_MONEY.findall(a)) != sorted(_MONEY.findall(b)):
        return "beloeb"
    if _DATE.findall(a) != _DATE.findall(b):
        return "dato"
    return "tal" if re.findall(r"\d+", a) != re.findall(r"\d+", b) else "tekst"


def changes(old: str, new: str) -> list[dict]:
    """→ [{kind, before, after}]. before tom = tilføjet, after tom = fjernet."""
    a, b = sentences(old), sentences(new)
    la, lb = {x.lower() for x in a}, {x.lower() for x in b}
    gone, came = [x for x in a if x.lower() not in lb][:200], [x for x in b if x.lower() not in la][:200]
    out = []
    for x in gone:
        best = max(((SequenceMatcher(None, x.lower(), y.lower()).ratio(), n) for n, y in enumerate(came) if abs(len(x) - len(y)) < max(len(x), len(y)) * 0.6), default=(0, -1))
        y = came.pop(best[1]) if best[0] >= 0.6 else ""
        out.append({"kind": _kind(x, y), "before": x[:300], "after": y[:300]})
    out += [{"kind": _kind("", y), "before": "", "after": y[:300]} for y in came]
    return sorted(out, key=lambda c: ORDER[c["kind"]])


def pairs(docs: list[dict]) -> list[tuple[dict, dict]]:
    """docs = [{id, name, text, sha}], nyeste først → [(gammel, ny)] for de seneste to udgaver af hvert dokument."""
    by: dict[str, list[dict]] = {}
    for d in docs:
        k = stem(d["name"])
        if len(k) >= 4 and (d.get("text") or "").strip():
            by.setdefault(k, []).append(d)
    out = []
    for xs in by.values():
        new = xs[0]
        old = next((x for x in xs[1:] if x.get("sha") != new.get("sha")), None)
        if old and alike(old["text"], new["text"]) >= 0.4:
            out.append((old, new))
    return out


def as_text(c: dict) -> str:
    return f"Før: {c['before'][:85]} Nu: {c['after'][:85]}" if c["before"] and c["after"] else f"Tilføjet: {c['after'][:170]}" if c["after"] else f"Fjernet: {c['before'][:170]}"
