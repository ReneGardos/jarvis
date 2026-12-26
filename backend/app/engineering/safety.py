"""Sikkerhed pr. fag: hvad må brugeren selv, hvad kræver en fagmand, og hvad må Jarvis aldrig give trin for trin.

Jarvis undersøger, forklarer og anbefaler. Modulet her styrer intet udstyr, og der findes intet værktøj i pakken, der kan.
Reglerne er faste (ikke op til AI'en): trin, der rører fast el, gas, kølemiddel, bærende dele m.m., flyttes altid over til fagmanden.
"""
from __future__ import annotations

import re

# nøgle: (navn, hvornår gælder den, hvilke trin er fagmandens, advarsel). Danske regler.
RISKS: dict[str, tuple[str, str, str, str]] = {
    "el": ("Fast el-installation",
           r"stikkontakt|afbryder|el-?installation|eltavle|gruppetavle|sikringsskab|\bhp?fi\b|fejlstrømsafbryder|lampeudtag|loftudtag|400 ?v|elmåler|fast tilslut",
           r"eltavle|gruppetavle|fast(e)? (el-?)?install|ledning(er)? i vægg|stikkontakt|lampeudtag|afbryder(en)? i vægg|400 ?v|fast tilslut|fejlstrømsafbryder|\bhp?fi\b",
           "Fast el-installation må kun ændres af en autoriseret elinstallatør. Afbryd strømmen, før noget røres."),
    "gas": ("Gas",
            r"\bgas\b|gasfyr|gaskedel|gaskomfur|gasblus|gasflaske|gasledning|gas boiler|naturgas",
            r"\bgas|brænder|dyse|burner",
            "Gasinstallationer må kun repareres af en autoriseret gasinstallatør. Lugter det af gas: luk for gassen, luft ud, undgå gnister, og ring til gasselskabets døgnvagt udefra."),
    "koelemiddel": ("Kølemiddel",
                    r"kølemiddel|refrigerant|varmepumpe|heat pump|aircondition|klimaanlæg|\br-?(32|290|410a|134a|600a|744)\b",
                    r"kølemiddel|refrigerant|kølekreds|kompressor|fordamper|kondensator(en)?\b.*(lod|skift|åbn)|påfyld|evakuer|\br-?(32|290|410a|134a|600a|744)\b",
                    "Kølekredsen må kun åbnes af en certificeret kølemontør. Kølemiddel er under tryk og kan give forfrysninger, og nogle typer er brandfarlige."),
    "baerende": ("Bærende konstruktion",
                 r"bærende|spær|bjælke|fundament|truss|beam|foundation|sætningsrevne|tagkonstruktion",
                 r"bærende|spær|bjælke|fundament|truss|beam|afstiv|nedriv",
                 "Bærende dele skal vurderes af en ingeniør eller anden kyndig fagmand, før der ændres noget."),
    "hoejspaending": ("Farlig restspænding",
                      r"mikrobølge|microwave|inverter|billedrør|\bcrt\b|frekvensomformer|elbil|højspænding|high voltage|traction battery",
                      r"kondensator|capacitor|magnetron|transformer|højspænding|high voltage|inverter|traktionsbatteri|åbn (kabinettet|huset|afskærmning)|fjern (kabinettet|dækslet|afskærmning)",
                      "Der kan være livsfarlig spænding, også når stikket er trukket ud. Åbn ikke apparatet selv."),
    "koeretoej": ("Sikkerhedsdele på køretøj",
                  r"bremse|brake|airbag|styretøj|steering|affjedring",
                  r"bremse|brake|airbag|styretøj|steering",
                  "Bremser, styretøj og airbags er sikkerhedsdele. Lad et værksted gøre arbejdet."),
    "tryk": ("Tryk og hydraulik",
             r"hydraul|trykbeholder|pressure vessel|pneumat|kedel|boiler|accumulator|akkumulator",
             r"hydraulikslange|trykbeholder|akkumulator|under tryk|sikkerhedsventil",
             "Systemet kan være under tryk, også når det er slukket. Trykket skal tages af efter fabrikantens anvisning, før noget løsnes."),
    "sundhed": ("Farligt materiale",
                r"asbest|asbestos|eternit|\bpcb\b.*(fuge|maling)|skimmel",
                r"asbest|asbestos|eternit|slib|skær|bor",
                "Mistanke om asbest, PCB eller skimmel: rør det ikke, og få det undersøgt først."),
    "apparat": ("Apparat med stik",
                r"vaskemaskine|opvaskemaskine|tørretumbler|komfur|ovn|køleskab|fryser|strømforsyning|power supply|washing machine|dishwasher|boremaskine|motor",
                r"(?!x)x",
                "Træk stikket ud, og luk for vandet, hvis der er vand på, før du åbner noget."),
}
PRO = {"el", "gas", "koelemiddel", "baerende", "hoejspaending", "koeretoej", "tryk", "sundhed"}
_WHEN = {k: re.compile(v[1], re.I) for k, v in RISKS.items()}
_STEP = {k: re.compile(v[2], re.I) for k, v in RISKS.items()}
# Trin, der slår en sikkerhedsfunktion fra, må aldrig stå i en vejledning
_BYPASS = re.compile(r"(omgå|bypass|kortslut|lus|frakobl|deaktiv|disable|overbro|jumper)\w*[^.]{0,50}"
                     r"(sikkerhed|safety|interlock|dørlås|dørkontakt|termosikring|overtryksventil|sikkerhedsventil|nødstop|fejlstrøm|\bhp?fi\b|airbag|afskærmning)", re.I)
_SAFE_STEP = re.compile(r"^\s*(sluk|afbryd|træk stikket|luk for|kontakt|ring|tilkald|bestil|se efter|kig|lyt|aflæs|noter|fotograf|mål ikke|rør ikke|undlad)", re.I)


def risks_for(*texts: str) -> list[str]:
    hay = " ".join(t for t in texts if t)
    return [k for k, rx in _WHEN.items() if rx.search(hay)]


def describe(keys: list[str]) -> list[dict]:
    return [{"key": k, "name": RISKS[k][0], "text": RISKS[k][3], "professional": k in PRO} for k in keys if k in RISKS]


def split_steps(steps: list[str], risks: list[str]) -> dict:
    """Deler en vejledning i det, brugeren selv kan, og det, fagmanden skal gøre. Trin, der slår sikkerheden fra, fjernes helt.
    Ren funktion – AI'en kan ikke tale sig uden om den."""
    own, pro, removed = [], [], 0
    active = [k for k in risks if k in PRO]
    for s in steps:
        s = str(s or "").strip()
        if not s:
            continue
        if _BYPASS.search(s):
            removed += 1
        elif not _SAFE_STEP.search(s) and any(_STEP[k].search(s) for k in active):
            pro.append(s)
        else:
            own.append(s)
    return {"own": own, "professional": pro, "removed": removed}


def prompt_rules(risks: list[str]) -> str:
    rows = [f"- {RISKS[k][3]}" for k in risks if k in RISKS]
    return ("SIKKERHED (skal overholdes):\n" + "\n".join(rows) + "\nForklar kun, hvad fagmanden skal gøre ved de dele. Foreslå aldrig at slå en "
            "sikkerhedsfunktion fra.") if rows else "Foreslå aldrig at slå en sikkerhedsfunktion fra."
