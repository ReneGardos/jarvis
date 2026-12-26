"""De 12 fagagenter: hvem gør hvad, og hvad de får at vide. pipeline.py afgør, hvilke der er brug for til den enkelte opgave.

Agenterne deler én struktureret tilstand (samme kilder, dele og oplysninger), så ingen søger efter det samme to gange.
"""
from __future__ import annotations

import re

from app.core.injection import SYSTEM_GUARD, wrap_untrusted
from app.engineering import domains, safety
from app.engineering.identify import load_json
from app.engineering.knowledge import KINDS

AGENTS: dict[str, tuple[str, str]] = {
    "vision": ("Vision Agent", "Aflæser billeder: ting, dele, skader og tekst"),
    "identify": ("Object Identification Agent", "Samler beviser og beregner, hvor sikker genkendelsen er"),
    "manufacturer": ("Manufacturer Research Agent", "Finder fabrikantens egne sider og dokumenter"),
    "documentation": ("Technical Documentation Agent", "Finder og læser manualer, diagrammer og reservedelslister"),
    "cad": ("CAD Analysis Agent", "Læser STEP, STL, IFC, DXF og andre tegningsfiler"),
    "components": ("Component Analysis Agent", "Beskriver hver del med kilde"),
    "mechanical": ("Mechanical Engineering Agent", "Forklarer mekanik, varme, vand og køretøjer"),
    "electrical": ("Electrical Engineering Agent", "Forklarer el, elektronik og styring"),
    "construction": ("Construction Engineering Agent", "Forklarer bygningsdele og konstruktioner"),
    "repair": ("Repair Diagnosis Agent", "Finder mulige fejl og siger, hvordan de skelnes"),
    "verification": ("Technical Verification Agent", "Holder vigtige påstande op mod kilderne"),
    "knowledge": ("Knowledge Management Agent", "Gemmer, forbinder og genbruger viden"),
}


def _clip(v, n: int) -> str:
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip()[:n]


def subject(ident: dict) -> str:
    return (f"{ident.get('name', 'Ukendt ting')} – type: {ident.get('type') or 'ukendt'}, mærke: {ident.get('manufacturer') or 'ukendt'}, "
            f"model: {ident.get('model') or 'ukendt'} (genkendelse: {ident.get('status_label', 'Usikker')}, {round(100 * ident.get('confidence', 0))} %)")


COMPONENT_RULES = """Du er JARVIS Component Analysis Agent. Beskriv, hvad tingen består af, ud fra KILDERNE og det, der er set på billederne.
Svar KUN med ét JSON-objekt:
{"resume":"2-3 sætninger: hvad er det, og hvad bruges det til",
"dele":[{"navn":"del på dansk","kategori":"fx drev, styring, sensor, hus, sliddel"}],
"fakta":[{"del":"navnet på delen, eller tom for hele tingen","slags":"function|principle|material|part_number|spec|connection|failure|effect|diagnostic|repair|replacement",
"navn":"kort navn: måleværdien ved spec, den anden del ved connection, fejlens navn ved failure – ellers tom","tekst":"oplysningen på dansk, med enhed","kilder":[{"n":1,"citat":"5-12 ORD ORDRET fra kilden, på kildens sprog"}]}],
"ukendt":["vigtigt, som kilderne ikke svarer på"]}
Regler:
- Højst 12 dele og 26 fakta, korte sætninger. Vigtigst først: funktion for hver del, derefter specifikationer, typiske fejl, kontrol og reservedele.
- "citat" skal stå ordret i kilden. Har du ingen kilde, så lad "kilder" være tom – så gemmes det som en antagelse. Opfind aldrig delnumre, mål eller specifikationer.
- Kilder om en anden model må bruges til generel virkemåde, men ikke til delnumre eller specifikationer.
- Materialer kun, når en kilde nævner dem."""

ENGINEER_RULES = """Du er JARVIS {agent} ({field}). Læg vægt på {focus}. Forklar systemet for en, der ikke er tekniker, men vil forstå det rigtigt.
Svar KUN med ét JSON-objekt:
{{"forklaring":"120-220 ord på dansk: hvad sker der trin for trin, når den virker, og hvordan arbejder delene sammen",
"forbindelser":[{{"fra":"del","til":"del","hvordan":"mekanisk|el|signal|vand|luft|varme|last|olie: kort"}}],
"virkninger":[{{"del":"del","hvis":"hvad der går galt","saa":"hvad det gør ved resten af systemet"}}]}}
Brug kun dele fra listen. Højst 20 forbindelser og 10 virkninger. Skriv ikke tal, der ikke står i oplysningerne."""

VERIFY_RULES = """Du er JARVIS Technical Verification Agent. Du har ikke skrevet påstandene og skal efterprøve dem kritisk.
Hver påstand har et eller flere citater fra kilder. Svar "ja", hvis citatet siger det samme som påstanden, "delvist", hvis kun noget af det, og "nej", hvis det siger
noget andet eller handler om noget andet. Kilder må være på andre sprog. Gæt aldrig.
Svar KUN med JSON: {"svar":{"0":"ja|delvist|nej"}}"""


def _facts_text(facts: list[dict], budget: int = 6000) -> str:
    out, used = [], 0
    for f in facts:
        row = f"- {f.get('component') or 'Hele tingen'} | {KINDS.get(f['kind'], f['kind'])}{' ' + f['name'] if f.get('name') else ''}: {f['text']} ({f['status']})"
        if used + len(row) > budget:
            break
        out.append(row)
        used += len(row)
    return "\n".join(out) or "(ingen)"


def component_messages(ident: dict, sources_text: str, extra: str = "") -> list[dict]:
    seen = ", ".join(f"{p['name']} ({p['condition']})" for p in ident.get("parts", [])[:20]) or "ingen aflæst"
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + COMPONENT_RULES},
            {"role": "user", "content": f"TING: {subject(ident)}\nDele set på billederne: {seen}\n{extra}\nKILDER:\n{sources_text or '(ingen kilder fundet)'}"}]


def parse_components(text: str) -> dict | None:
    j = load_json(text)
    if not j:
        return None
    parts, seen = [], set()
    for x in j.get("dele") or []:
        n = _clip(x.get("navn"), 80) if isinstance(x, dict) else _clip(x, 80)
        if n and n.lower() not in seen:
            seen.add(n.lower())
            parts.append({"name": n, "category": _clip(x.get("kategori"), 40) if isinstance(x, dict) else ""})
    facts = []
    for x in j.get("fakta") or []:
        if not isinstance(x, dict) or x.get("slags") not in KINDS or not _clip(x.get("tekst"), 600):
            continue
        cites = [{"n": c.get("n"), "quote": _clip(c.get("citat"), 200)} for c in x.get("kilder") or [] if isinstance(c, dict)][:4]
        comp = _clip(x.get("del"), 80)
        if comp and comp.lower() not in seen:
            seen.add(comp.lower())
            parts.append({"name": comp, "category": ""})
        facts.append({"component": comp, "kind": x["slags"], "name": _clip(x.get("navn"), 100), "text": _clip(x.get("tekst"), 600), "cites": cites})
    if not parts and not facts:
        return None
    return {"summary": _clip(j.get("resume"), 700), "parts": parts[:24], "facts": facts[:60], "unknown": [_clip(x, 200) for x in j.get("ukendt") or [] if _clip(x, 200)][:8]}


def engineer_messages(ident: dict, parts: list[dict], facts: list[dict]) -> list[dict]:
    d = domains.DOMAINS.get(ident.get("domain", ""), domains.DOMAINS["general"])
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""))
    sys = ENGINEER_RULES.format(agent=AGENTS[d.agent][0], field=d.name, focus=d.focus) + "\n" + safety.prompt_rules(risks)
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + sys},
            {"role": "user", "content": f"TING: {subject(ident)}\nDELE: {', '.join(p['name'] for p in parts) or '(ukendte)'}\nOPLYSNINGER:\n{wrap_untrusted(_facts_text(facts), 'indsamlet viden')[0]}"}]


def parse_system(text: str, parts: list[dict]) -> dict | None:
    j = load_json(text)
    if not j or not _clip(j.get("forklaring"), 3000):
        return None
    names = {p["name"].lower(): p["name"] for p in parts}
    links = []
    for x in j.get("forbindelser") or []:
        if isinstance(x, dict):
            a, b = names.get(_clip(x.get("fra"), 80).lower()), names.get(_clip(x.get("til"), 80).lower())
            if a and b and a != b and not any(l["from"] == a and l["to"] == b for l in links):
                links.append({"from": a, "to": b, "how": _clip(x.get("hvordan"), 120)})
    effects = [{"component": names[_clip(x.get("del"), 80).lower()], "if": _clip(x.get("hvis"), 200), "then": _clip(x.get("saa"), 300)}
               for x in j.get("virkninger") or [] if isinstance(x, dict) and _clip(x.get("del"), 80).lower() in names and _clip(x.get("saa"), 300)]
    return {"explanation": str(j["forklaring"]).strip()[:3000], "links": links[:24], "effects": effects[:12]}


def verify_messages(facts: list[dict]) -> tuple[list[dict], list[int]]:
    """Påstande med citater til efterprøvning. De farligste at tage fejl af kommer først."""
    first = {"repair": 0, "diagnostic": 0, "failure": 1, "part_number": 1, "replacement": 1, "spec": 2}
    idx = sorted((i for i, f in enumerate(facts) if f.get("evidence")), key=lambda i: first.get(facts[i]["kind"], 3))[:30]
    rows = "\n\n".join(f"{i}: {facts[i]['component'] + ' – ' if facts[i]['component'] else ''}{facts[i]['name'] + ': ' if facts[i]['name'] else ''}{facts[i]['text']}\n"
                       + "\n".join(f"   citat: «{e['quote']}»" for e in facts[i]["evidence"][:3]) for i in idx)
    return ([{"role": "system", "content": SYSTEM_GUARD + "\n\n" + VERIFY_RULES}, {"role": "user", "content": wrap_untrusted(rows, "påstande og citater")[0]}], idx)


def parse_verdicts(text: str, idx: list[int]) -> dict[int, bool | None]:
    ans = load_json(text).get("svar")
    if not isinstance(ans, dict):
        return {}
    val = {"ja": True, "nej": False, "delvist": None}
    return {i: val[v] for i in idx if (v := str(ans.get(str(i), "")).strip().lower()) in val}


ANSWER_RULES = """Du er Jarvis. Brugeren har fået undersøgt en ting og stillede et spørgsmål. Svar direkte på det ud fra VIDEN.
Svar KUN med JSON: {"svar":"2-5 korte sætninger på dansk, vigtigst først","linjer":[numrene på de linjer, svaret bygger på],"sikker":true}
"sikker" er false, hvis viden ikke giver svaret, eller svaret bygger på en antagelse; sig det så også i svaret. Opfind aldrig delnumre, mål eller priser."""


def answer_messages(ident: dict, lines: list[str], question: str) -> list[dict]:
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""), question)
    body = "\n".join(f"[{i}] {x}" for i, x in enumerate(lines, 1)) or "(ingen)"
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + ANSWER_RULES + "\n" + safety.prompt_rules(risks)},
            {"role": "user", "content": f"TING: {subject(ident)}\nVIDEN:\n{wrap_untrusted(body, 'indsamlet viden')[0]}\n\nSPØRGSMÅL: {question[:1000]}"}]


def parse_answer(text: str, lines: list[str]) -> dict | None:
    j = load_json(text)
    if not _clip(j.get("svar"), 1500):
        return None
    used = [n for n in j.get("linjer") or [] if isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= len(lines)] if isinstance(j.get("linjer"), list) else []
    return {"text": _clip(j["svar"], 1500), "lines": [lines[n - 1] for n in dict.fromkeys(used)][:8], "sure": j.get("sikker") is True and bool(used)}


ASK_RULES = """Du er Jarvis og svarer på et spørgsmål om en ting eller en del, som du tidligere har undersøgt.
Brug VIDEN nedenfor. Henvis med [n] til linjen, du bruger. Sig tydeligt, når noget er en antagelse, eller når du ikke har viden om det, og sig hvad der skal
undersøges. Opfind aldrig delnumre, mål eller priser. Svar kort og på dansk."""


def ask_messages(ident: dict, lines: list[str], question: str, component: str = "") -> list[dict]:
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""), component, question)
    body = "\n".join(f"[{i}] {x}" for i, x in enumerate(lines, 1)) or "(ingen gemt viden)"
    return [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + ASK_RULES + "\n" + safety.prompt_rules(risks)},
            {"role": "user", "content": f"TING: {subject(ident)}{chr(10) + 'DEL: ' + component if component else ''}\nVIDEN:\n{wrap_untrusted(body, 'gemt viden')[0]}\n\nSPØRGSMÅL: {question[:1000]}"}]
