"""Frister i dokumenter: udløb, opsigelse, fornyelse og betaling. Kun datoer, der står i teksten, med citatet som bevis.

Et opsigelsesvarsel ("3 måneder") sammen med en udløbsdato giver den sidste dag at sige op på. Det er regnet ud af Jarvis og mærkes sådan.
Rene funktioner."""
from __future__ import annotations

import re
from datetime import date

from app.personal.finance import add_months

MONTHS = {m: n for n, m in enumerate(("jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"), 1)}
_DATE = re.compile(r"\b(?:(20\d\d)-(\d\d)-(\d\d)|(\d{1,2})[./-]\s?(\d{1,2})[./-]\s?(20\d\d)|(\d{1,2})\.?\s+(jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)[a-zæøå]*\.?\s+(20\d\d))\b", re.I)
WORDS = (("opsigelse", re.compile(r"opsig(?:es|else)[^.\n]{0,40}senest|senest opsig|sidste frist for opsigelse", re.I), "Opsig senest"),
         ("udloeb", re.compile(r"udløb|ophører|gyldig (?:til|indtil)|gælder til|slutdato|bindingsperiode", re.I), "Udløber"),
         ("fornyelse", re.compile(r"fornye|forlænges|hovedforfald", re.I), "Fornyes"),
         ("betaling", re.compile(r"forfald|betales senest|betalingsfrist|rettidig", re.I), "Betales senest"),
         ("svar", re.compile(r"svarfrist|klagefrist|indsendes senest|afleveres senest|frist(?:en)?\b|senest den", re.I), "Frist"))
_NOTICE = re.compile(r"(?:opsig\w*[^.\n]{0,80}?varsel[^.\n]{0,20}?|varsel på\s*)(\d{1,2})\s*(måned|uge|dag)\w*|(\d{1,2})\s*(måned|uge|dag)e?r?s?\s+(?:skriftligt\s+)?(?:opsigelses)?varsel", re.I)


def _date(m: re.Match) -> date | None:
    g = m.groups()
    try:
        if g[0]:
            return date(int(g[0]), int(g[1]), int(g[2]))
        if g[3]:
            return date(int(g[5]), int(g[4]), int(g[3]))
        return date(int(g[8]), MONTHS[g[7].lower()], int(g[6]))
    except ValueError:
        return None


def find(text: str) -> list[dict]:
    """→ [{kind, label, date, quote, inferred}]. Ordet skal stå i samme sætning og højst 90 tegn før eller 40 tegn efter datoen."""
    t, out = re.sub(r"[ \t]+", " ", str(text or ""))[:400_000], {}
    for m in _DATE.finditer(t):
        d = _date(m)
        if not d:
            continue
        before = re.split(r"\n|(?<=[a-zæøå])\. ", t[max(0, m.start() - 90):m.start()])[-1]
        after = re.split(r"\n|\. ", t[m.end():m.end() + 40])[0]
        best = None                                           # det nærmeste ord før datoen vinder
        for kind, rx, label in WORDS:
            hits = list(rx.finditer(before))
            pos = hits[-1].end() if hits else (0 if rx.search(after) else -1)
            if pos >= 0 and (best is None or pos > best[0]):
                best = (pos, kind, label)
        if best:
            q = re.sub(r"\s+", " ", f"{before}{m[0]}{after}").strip()
            out.setdefault((best[1], d), {"kind": best[1], "label": best[2], "date": d.isoformat(), "quote": q[:180], "inferred": False})
    n = _NOTICE.search(t)
    ends = [x for x in out.values() if x["kind"] == "udloeb"]
    if n and ends and not any(x["kind"] == "opsigelse" for x in out.values()):
        num, unit = int(n[1] or n[3]), (n[2] or n[4]).lower()
        e = date.fromisoformat(max(x["date"] for x in ends))
        last = add_months(e, -num) if unit == "måned" else date.fromordinal(e.toordinal() - num * (7 if unit == "uge" else 1))
        out[("opsigelse", last)] = {"kind": "opsigelse", "label": "Opsig senest", "date": last.isoformat(), "quote": re.sub(r"\s+", " ", n[0])[:180], "inferred": True}
    return sorted(out.values(), key=lambda x: x["date"])


def upcoming(docs: list[dict], today: date, days: int = 45) -> list[dict]:
    """docs = [{id, name, text}] → frister fra i dag og `days` frem."""
    out = []
    for d in docs:
        for x in find(d.get("text") or ""):
            left = (date.fromisoformat(x["date"]) - today).days
            if 0 <= left <= days:
                out.append({**x, "doc_id": d["id"], "doc": str(d["name"])[:120], "days": left, "title": f"{x['label']}: {str(d['name'])[:90]}"})
    return sorted(out, key=lambda x: x["date"])[:40]
