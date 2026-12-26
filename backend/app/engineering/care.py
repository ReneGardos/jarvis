"""Vedligehold, logbog, garanti og lydmålinger. Rene funktioner (datoer er ÅÅÅÅ-MM-DD i brugerens tid)."""
from __future__ import annotations

import math
from datetime import date, timedelta

from app.core.injection import SYSTEM_GUARD
from app.engineering import knowledge, safety
from app.engineering.agents import _clip, subject
from app.engineering.identify import load_json

SOON = 14                    # "snart" i dage
WARRANTY_NOTICE = 30
LOG_KINDS = ("service", "repair", "sound", "reading", "note")
OWNED = {"nickname": 80, "place": 80, "serial": 60, "bought": 10, "warranty_until": 10, "price": 20, "shop": 80}

SUGGEST_RULES = """Du er JARVIS Mechanical Engineering Agent. Lav en vedligeholdelsesplan ud fra KILDERNE. Svar KUN med ét JSON-objekt:
{"opgaver":[{"titel":"kort, fx Rens pumpefilteret","dage":90,"saadan":"1-2 sætninger om, hvordan det gøres","kilder":[{"n":1,"citat":"5-12 ORD ORDRET fra kilden, hvor intervallet står"}]}]}
Regler: 2-8 opgaver, kun almindeligt vedligehold. "dage" er intervallet i dage (7-3650). Står intervallet ikke i en kilde, så foreslå et almindeligt interval og lad "kilder" være tom."""


def day(v) -> date | None:
    try:
        return date.fromisoformat(str(v or "")[:10])
    except ValueError:
        return None


def next_due(last: date | None, interval: int, today: date) -> date:
    """Næste gang. Er opgaven aldrig gjort, er den først aktuel om ét interval – Jarvis påstår ikke, at noget er forsømt."""
    return (last or today) + timedelta(days=max(1, interval))


def state(due: date | None, today: date) -> str:
    if due is None:
        return "ok"
    return "late" if due < today else "today" if due == today else "soon" if due <= today + timedelta(days=SOON) else "ok"


def reminders(items: list[dict], objects: list[dict], already: set[str], today: date) -> list[dict]:
    """Beskeder, der skal sendes nu: vedligehold på dagen (og én gang en uge efter) og garanti, der udløber. Hver kun én gang."""
    out = []
    for i in items:
        d = day(i["next_due"])
        if not d or d > today:
            continue
        key = f"s{i['id']}:{d}" + (":2" if (today - d).days >= 7 else "")
        if key not in already:
            out.append({"key": key, "object_id": i["object_id"], "title": i["title"][:80], "body": f"{i['object']}: " + ("skal gøres i dag" if d == today else f"skulle være gjort {d.day}/{d.month}")})
    for o in objects:
        d = day((o.get("owned") or {}).get("warranty_until"))
        key = f"g{o['id']}:{d}"
        if d and today <= d <= today + timedelta(days=WARRANTY_NOTICE) and key not in already:
            out.append({"key": key, "object_id": o["id"], "title": "Garantien udløber snart", "body": f"{o['name']}: {d.day}/{d.month} {d.year}. Tjek den for fejl inden."})
    return out


def clean_owned(v: dict) -> dict:
    """Ejeroplysninger. Datoer skal være rigtige datoer; tomme felter fjernes."""
    out = {}
    for k, n in OWNED.items():
        s = _clip(v.get(k), n)
        if k in ("bought", "warranty_until") and s:
            d = day(s)
            if d is None:
                raise ValueError("Datoen er ikke gyldig")
            s = d.isoformat()
        if s:
            out[k] = s
    return out


# ---------------------------------------------------------------- lyd
def _f(v, lo: float, hi: float) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return round(x, 2) if math.isfinite(x) and lo <= x <= hi else None


def clean_sound(v: dict) -> dict:
    """Målingen er regnet ud på telefonen. Her kontrolleres kun, at tallene er tal i et fornuftigt område."""
    peaks = [{"hz": h, "db": d} for p in (v.get("peaks") or [])[:8] if isinstance(p, dict) and (h := _f(p.get("hz"), 1, 24000)) is not None and (d := _f(p.get("db"), -200, 50)) is not None]
    bands = [b for x in (v.get("bands") or [])[:12] if (b := _f(x, -200, 50)) is not None]
    if not peaks and not bands:
        raise ValueError("Lydmålingen er tom")
    return {"peaks": peaks, "bands": bands, "seconds": _f(v.get("seconds"), 0, 120) or 0, "level": _f(v.get("level"), -200, 10), "beat_hz": _f(v.get("beat_hz"), 0.2, 60),
            "beat_strength": _f(v.get("beat_strength"), 0, 1) or 0, "rpm": _f(v.get("rpm"), 1, 100000), "situation": _clip(v.get("situation"), 120), "normal": v.get("normal") is True}


def sound_text(d: dict, when: str = "") -> str:
    """Målingen i ord til fejlfindingen. Kun det målte – hvad det betyder, er en hypotese."""
    tones = ", ".join(f"{p['hz']:g} Hz" for p in d["peaks"][:4])
    rows = [f"tydeligste toner {tones}"] if tones else []
    if d.get("beat_hz") and d["beat_strength"] >= 0.35:
        rows.append(f"rytmisk slag {d['beat_hz']:g} gange i sekundet ({round(d['beat_hz'] * 60)} pr. minut)")
    if d.get("rpm"):
        r = d["rpm"] / 60
        hit = [f"{p['hz']:g} Hz = {p['hz'] / r:.1f} x omdrejningerne" for p in d["peaks"][:4] if p["hz"] / r <= 20]
        rows += hit[:3]
    head = "Lydmåling" + (f" {when}" if when else "") + (f" ({d['situation']})" if d.get("situation") else "") + (", da den kørte normalt" if d.get("normal") else "")
    return head + ": " + ("; ".join(rows) or "ingen tydelige toner")


# ---------------------------------------------------------------- AI-forslag
def suggest_messages(ident: dict, sources_text: str, have: list[str]) -> list[dict]:
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""))
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + SUGGEST_RULES + "\n" + safety.prompt_rules(risks)},
            {"role": "user", "content": f"TING: {subject(ident)}\nFindes allerede: {', '.join(have) or 'intet'}\n\nKILDER:\n{sources_text or '(ingen)'}"}]


def parse_suggest(text: str, ident: dict, sources: list[dict]) -> list[dict]:
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""))
    out = []
    for x in load_json(text).get("opgaver") or []:
        if not isinstance(x, dict) or not _clip(x.get("titel"), 120):
            continue
        n = _f(x.get("dage"), 7, 3650)
        if n is None:
            continue
        title, how = _clip(x["titel"], 120), _clip(x.get("saadan"), 400)
        split = safety.split_steps([f"{title}. {how}"], risks)
        if split["removed"]:
            continue
        ev = knowledge.evidence_for({"text": "", "cites": [{"n": c.get("n"), "quote": _clip(c.get("citat"), 200)} for c in x.get("kilder") or [] if isinstance(c, dict)][:3]}, sources)
        s = knowledge.status_of(ev)
        out.append({"title": title, "interval_days": int(n), "how": how, "evidence": ev, "status": s, "professional": bool(split["professional"])})
    return out[:8]
