"""Færdigheder: en fremgangsmåde, brugeren har lært Jarvis, med navn, trin, tilladelser, kontrol og versioner.

Livsforløb: kladde → prøvet → til (eller på pause). En ny version starter altid som kladde og skal prøves igen.

Sikkerhed, som AI'en ikke kan ændre:
* En færdighed må kun bruge de værktøjer, der står på dens liste. Det håndhæves i orchestration/service.py, ikke i en prompt.
* Værktøjer, der kan give arbejdet videre til andre agenter eller systemer, kan ikke komme på listen.
* En færdighed giver aldrig flere rettigheder. Mails, betaling og sletning kræver stadig brugerens ja hver gang.
* Den kan kun køre af sig selv, hvis alle dens værktøjer er ufarlige, og brugeren har valgt autonomi-niveau 2.
Rene funktioner."""
from __future__ import annotations

import json
import re

from app.core.injection import wrap_untrusted
from app.services import conditions

MAX_STEPS, MAX_SKILLS = 8, 60
EVENTS = {"mail": ("Når der kommer en mail", ("fra", "navn", "emne", "uddrag")), "regning": ("Når en regning bliver registreret", ("kreditor", "beloeb", "forfald")),
          "aftale": ("Når en aftale nærmer sig", ("titel", "sted", "start")), "manuel": ("Når du beder om det", ("tekst",))}
CHECKS = {"min_tegn": "Svaret er mindst så langt", "indeholder": "Svaret nævner", "vaerktoej": "Værktøjet blev brugt"}
FORBIDDEN = {"team_ask", "team_delegate", "board_post", "n8n_run", "infra_run", "run_command", "fs_write", "computer_shell", "computer_input", "browser_act"}
LEVELS = {0: ("Se og fortælle", "Jarvis læser og fortæller. Han sætter ikke noget i gang."),
          1: ("Forberede", "Jarvis laver udkast og planer, når du siger til. Alt, der gemmes eller ændres, kræver dit ja."),
          2: ("Klare det ufarlige selv", "Jarvis gør små ting, der kan laves om, af sig selv. Alt andet kræver dit ja.")}
FIXED = [("Dit ja hver gang", "Mails, beskeder, aftaler med andre, sletning og ændringer i det, du har gemt."),
         ("Altid dig selv", "Jarvis kan ikke betale noget og ikke røre adgangskoder, rettigheder eller sikkerhed. Det kan ikke slås til.")]


def cap_for(level: int) -> str:
    """Autonomi-niveauet som det loft, policy-motoren kender (se core/policy.py)."""
    return "assist" if level >= 2 else "suggest"


def allowed(names: list[str]) -> list[str]:
    return [n for n in names if n not in FORBIDDEN]


def _txt(v, n: int) -> str:
    return re.sub(r"\s+", " ", str(v or "")).strip()[:n]


def clean(raw: dict, known: list[str]) -> dict:
    """Rens og kontrollér en færdighed. known = de værktøjer, der findes og må bruges. Kaster ValueError med en forklaring."""
    if not isinstance(raw, dict):
        raise ValueError("Færdigheden kunne ikke læses")
    steps = [s for s in (_txt(x, 400) for x in raw.get("trin") or []) if s][:MAX_STEPS]
    if not steps:
        raise ValueError("Færdigheden mangler trin")
    trig = raw.get("naar") if isinstance(raw.get("naar"), dict) else {}
    event = str(trig.get("haendelse") or "manuel")
    if event not in EVENTS:
        raise ValueError(f"Ukendt hændelse: {event}")
    when = conditions.normalize(trig.get("betingelser"))
    if event != "manuel":
        if not when:
            raise ValueError("Skriv, hvad der skal passe, fx hvem mailen er fra. Ellers ville den køre hver gang.")
        bad = [r["field"] for r in when["rules"] if r["field"] not in EVENTS[event][1]]
        if bad:
            raise ValueError(f"{', '.join(bad)} findes ikke på {event}. Brug: {', '.join(EVENTS[event][1])}")
    tools = list(dict.fromkeys(str(t) for t in raw.get("vaerktoejer") or []))
    unknown = [t for t in tools if t not in known or t in FORBIDDEN]
    if unknown:
        raise ValueError(f"De her værktøjer kan en færdighed ikke bruge: {', '.join(unknown)}")
    checks = []
    for c in (raw.get("kontrol") or [])[:6]:
        if isinstance(c, dict) and c.get("type") in CHECKS and _txt(c.get("vaerdi"), 200):
            if c["type"] == "vaerktoej" and c["vaerdi"] not in tools:
                raise ValueError(f"Kontrollen kræver {c['vaerdi']}, men det står ikke på listen over værktøjer")
            if c["type"] == "min_tegn" and not str(c["vaerdi"]).isdigit():
                continue
            checks.append({"type": c["type"], "vaerdi": _txt(c["vaerdi"], 200)})
    return {"trin": steps, "naar": {"haendelse": event, "betingelser": when}, "vaerktoejer": tools, "kontrol": checks,
            "ind": [_txt(x, 60) for x in (raw.get("ind") or [])[:10] if _txt(x, 60)] or list(EVENTS[event][1]), "ud": _txt(raw.get("ud"), 300) or "Et kort svar om, hvad der blev gjort",
            "fortryd": _txt(raw.get("fortryd"), 400)}


def draft_prompt(wish: str, tools: dict[str, str]) -> list[dict]:
    ev = "\n".join(f'- "{k}": {v[0]}. Felter: {", ".join(v[1])}' for k, v in EVENTS.items())
    tl = "\n".join(f"- {k}: {v[:110]}" for k, v in tools.items())
    return [{"role": "system", "content":
             "Du gør en brugers beskrivelse af en fremgangsmåde til en færdighed, som en agent kan udføre. Svar KUN med JSON:\n"
             '{"navn": "kort navn", "beskrivelse": "én sætning", "naar": {"haendelse": "mail|regning|aftale|manuel", "betingelser": {"match": "all", "rules": [{"field": "…", "op": "contains", "value": "…"}]}}, '
             '"trin": ["…"], "vaerktoejer": ["…"], "kontrol": [{"type": "min_tegn|indeholder|vaerktoej", "vaerdi": "…"}], "ud": "hvad der kommer ud", "fortryd": "hvordan det laves om", "mangler": "ét spørgsmål, hvis noget vigtigt mangler, ellers tomt"}\n'
             f"Hændelser:\n{ev}\nSammenligninger: {', '.join(conditions.OPS)}\nVærktøjer (vælg så få som muligt):\n{tl}\n"
             "Find ikke på leverandører, adresser eller beløb. Er det uklart, hvem eller hvad det gælder, så brug \"manuel\" og stil spørgsmålet i \"mangler\". Betaling kan aldrig være et trin."},
            {"role": "user", "content": wish[:3000]}]


def parse_draft(text: str) -> dict:
    m = re.search(r"\{[\s\S]*\}", text or "")
    try:
        v = json.loads(m.group(0)) if m else None
    except ValueError:
        v = None
    if not isinstance(v, dict):
        raise ValueError("Jeg kunne ikke gøre det til en færdighed. Beskriv det lidt mere præcist.")
    return v


def matches(definition: dict, event: dict) -> bool:
    """event = {"type": "mail", "key": "...", "data": {...}}"""
    n = definition.get("naar") or {}
    return n.get("haendelse") == event.get("type") != "manuel" and bool(n.get("betingelser")) and conditions.passes(n["betingelser"], event.get("data") or {})


def trigger_text(definition: dict) -> str:
    n = definition.get("naar") or {}
    base = EVENTS.get(n.get("haendelse"), EVENTS["manuel"])[0]
    cond = conditions.describe(n.get("betingelser"))
    return base + (f", og {cond}" if cond else "")


def goal(name: str, version: int, definition: dict, event: dict | None, test: bool = False) -> str:
    steps = "\n".join(f"{n}. {s}" for n, s in enumerate(definition["trin"], 1))
    data = wrap_untrusted(json.dumps(event.get("data") or {}, ensure_ascii=False, default=str)[:6000], f"hændelsen ({event.get('type')})")[0] if event else "(ingen data med)"
    return (f"Udfør færdigheden \"{name}\" (version {version}){'. Det er en prøve' if test else ''}.\n\nTrin:\n{steps}\n\nData:\n{data}\n\n"
            f"Det skal der komme ud af det: {definition['ud']}\nFølg trinene. Kan et trin ikke lade sig gøre, så sig det, og gæt ikke. Betal aldrig noget.")


def may_auto(definition: dict, risks: dict[str, int], level: int, limit: int = 1) -> tuple[bool, str]:
    """Må den køre af sig selv? risks = {værktøj: risikoniveau}."""
    if (definition.get("naar") or {}).get("haendelse") == "manuel":
        return False, "Den har ingen hændelse, der kan starte den"
    if level < 2:
        return False, "Dit autonomi-niveau tillader ikke, at Jarvis gør noget selv"
    risky = [t for t in definition["vaerktoejer"] if risks.get(t, 99) > limit]
    if risky:
        return False, f"Den bruger {', '.join(risky)}, som kræver dit ja"
    return True, ""


def judge(definition: dict, job: dict, test: bool) -> tuple[bool | None, list[str]]:
    """Er kørslen lykkedes? None = ikke færdig endnu. job = {status, result, error, steps}."""
    st = job.get("status")
    waiting = st == "waiting_approval"
    if not waiting and not job.get("terminal"):
        return None, []
    if waiting and not test:
        return None, []
    if not waiting and st != "succeeded":
        return False, [str(job.get("error") or f"Opgaven endte som {st}")[:300]]
    used = {s.get("tool") for s in job.get("steps") or [] if isinstance(s, dict) and s.get("ok") is not False}
    bad = []
    for c in definition.get("kontrol") or []:
        if c["type"] == "vaerktoej" and c["vaerdi"] not in used:
            bad.append(f"{c['vaerdi']} blev ikke brugt")
        if waiting:                                       # der er intet svar at måle på, før brugeren har sagt ja
            continue
        if c["type"] == "min_tegn" and len(job.get("result") or "") < int(c["vaerdi"]):
            bad.append(f"Svaret er kortere end {c['vaerdi']} tegn")
        if c["type"] == "indeholder" and c["vaerdi"].lower() not in (job.get("result") or "").lower():
            bad.append(f"Svaret nævner ikke “{c['vaerdi']}”")
    return not bad, bad or (["Den stoppede og bad om dit ja, som den skal"] if waiting else [])


def stats(runs: list[dict]) -> dict:
    """runs = [{status, test, reasons, version}], nyeste først."""
    real = [r for r in runs if not r.get("test") and r["status"] in ("ok", "failed")]
    ok = sum(1 for r in real if r["status"] == "ok")
    return {"antal": len(real), "lykkedes": ok, "andel": round(ok / len(real), 2) if real else None, "i_gang": sum(1 for r in runs if r["status"] == "running")}


def needs_work(runs: list[dict], version: int) -> list[str]:
    """Fejler den nuværende version tit? → grundene, så den kan rettes. Mindst tre kørsler og mindst hver tredje fejlet."""
    xs = [r for r in runs if not r.get("test") and r.get("version") == version and r["status"] in ("ok", "failed")][:10]
    bad = [r for r in xs if r["status"] == "failed"]
    if len(xs) < 3 or len(bad) * 3 < len(xs):
        return []
    return list(dict.fromkeys(x for r in bad for x in r.get("reasons") or ["Ukendt fejl"]))[:5]


def events_from(*, mails=(), bills=(), events=(), now_iso: str = "") -> list[dict]:
    """De hændelser, der kan starte en færdighed. `at` bruges til kun at tage det, der er sket, efter den blev slået til."""
    out = [{"type": "mail", "key": f"mail:{m.get('source')}|{m.get('uid')}|{m.get('count') or 1}", "at": m.get("date"),
            "data": {"id": f"{m.get('source')}|{m.get('uid')}", "fra": m.get("from"), "navn": m.get("from_name"), "emne": m.get("subject"), "uddrag": m.get("snippet") or ""}} for m in mails]
    out += [{"type": "regning", "key": f"regning:{b.get('id')}", "at": b.get("createdAt"), "data": {k: b.get(k) for k in ("id", "kreditor", "beloeb", "forfald", "note")}} for b in bills if isinstance(b, dict)]
    out += [{"type": "aftale", "key": f"aftale:{e.get('source')}|{e.get('id')}|{e.get('start')}", "at": now_iso, "data": {"id": e.get("id"), "titel": e.get("title"), "sted": e.get("location"), "start": e.get("start")}}
            for e in events]
    return out
