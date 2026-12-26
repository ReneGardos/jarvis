"""Fagområder. Et nyt fag tilføjes som én post i DOMAINS – resten af systemet (agentvalg, sikkerhed, app) læser herfra."""
from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Domain:
    key: str
    name: str
    agent: str                 # hvilken fag-agent forklarer systemet (agents.py)
    words: str                 # regex: ord, der peger på faget (dansk og engelsk)
    focus: str                 # hvad fag-agenten skal lægge vægt på


DOMAINS: dict[str, Domain] = {d.key: d for d in [
    Domain("mechanical", "Maskinteknik", "mechanical",
           r"motor|gear|leje|bearing|pumpe|pump|hydraul|pneumat|kompressor|compressor|aksel|shaft|remtræk|belt|ventil|valve|maskine|machine|turbine",
           "kraftoverføring, bevægelige dele, smøring, tolerancer, slid og vibration"),
    Domain("automotive", "Køretøjer", "mechanical",
           r"\bbil\b|\bcar\b|køretøj|vehicle|gearkasse|transmission|bremse|brake|affjedr|suspension|støddæmper|udstødning|obd|motorcykel|traktor|lastbil|knallert|cykel|bicycle",
           "drivlinje, bremser, styretøj, sensorer og fejlkoder"),
    Domain("electrical", "El og elektronik", "electrical",
           r"print(plade|kort)|pcb|kredsløb|circuit|strømforsyning|power supply|sensor|relæ|relay|kondensator|capacitor|transform|inverter|kontakt|afbryder|eltavle|sikring|fuse|ledning|wiring|batteri|battery",
           "strømveje, spændingsniveauer, styring, sensorer og beskyttelse"),
    Domain("construction", "Byggeri", "construction",
           r"\btag\b|tagkonstruktion|spær|truss|roof|fundament|foundation|\bvæg|\bmur|wall|bjælke|beam|beton|concrete|isolering|vindue|\bdør\b|facade|gulv|trappe",
           "lastveje, samlinger, fugt, materialer og bærende dele"),
    Domain("hvac", "Varme, ventilation og VVS", "mechanical",
           r"varmepumpe|heat pump|ventilation|radiator|termostat|kedel|boiler|gasfyr|kølemiddel|refrigerant|aircondition|klimaanlæg|vandvarmer|blandingsbatteri|vandhane|cirkulationspumpe|rør\b|pipe|afløb|toilet|cisterne",
           "kredsløb for varme, vand, luft og kølemiddel, tryk, flow og styring"),
    Domain("consumer", "Husholdning og forbrugerelektronik", "electrical",
           r"vaskemaskine|washing machine|opvaskemaskine|dishwasher|tørretumbler|dryer|køleskab|fryser|fridge|freezer|ovn|oven|komfur|mikrobølge|microwave|emhætte|støvsuger|vacuum|kaffemaskine|computer|laptop|telefon|smartphone|\btv\b|fjernsyn|printer|konsol|router",
           "programforløb, pumper, varmelegemer, dørlåse, sensorer og styreprint"),
    Domain("tools", "Værktøj og udstyr", "mechanical",
           r"boremaskine|drill|skruemaskine|\bsav\b|rundsav|saw|sliber|grinder|kompressor|svejs|weld|plæneklipper|lawn ?mower|motorsav|chainsaw|gravemaskine|excavator|truck|lift|stillads|høvl",
           "drev, skær, sikkerhedsafbrydere, sliddele og vedligehold"),
    Domain("general", "Andet teknisk", "mechanical", r"(?!x)x", "opbygning, funktion og typiske svagheder"),
]}

# Mest specifikke fag først: "motor" findes i alt, men en vaskemaskine er stadig en husholdningsmaskine.
_ORDER = ("consumer", "hvac", "automotive", "tools", "construction", "electrical", "mechanical")
_RX = {k: re.compile(d.words, re.I) for k, d in DOMAINS.items()}


def classify(*texts: str, hint: str = "") -> str:
    """Fagområdet ud fra tekst. `hint` (fra billed-AI'en) bruges, når ordene ikke afgør det. Ren funktion."""
    hay = " ".join(t for t in texts if t)
    score = {k: len(set(m.group(0).lower() for m in _RX[k].finditer(hay))) for k in _ORDER}
    best = max(_ORDER, key=lambda k: (score[k], -_ORDER.index(k)))
    if score[best]:
        return best
    return hint if hint in DOMAINS else "general"


def public() -> list[dict]:
    return [{"key": d.key, "name": d.name} for d in DOMAINS.values()]
