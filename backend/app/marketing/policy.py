"""Autonomi, godkendelse og nødstop for SUCCESS MARKETING. ÉT sted afgør, om noget udadrettet må ske uden et ja.

Niveau 1 (manuel): alt udadrettet godkendes, og dagsplanen sætter ikke selv arbejde i gang.
Niveau 2 (semi-autonom): AI'en producerer og planlægger selv; opslag godkendes, medmindre brugeren har frigivet kanalen.
Niveau 3 (autonom): frigivne kanaler (og nyhedsbreve) sker selv, når kvalitetskontrollen er bestået.
Penge – starte annoncer og hæve budgetter – kræver ALTID et ja, på alle niveauer.
"""
from __future__ import annotations

from dataclasses import dataclass

LEVELS = {1: "Manuel", 2: "Semi-autonom", 3: "Autonom"}
SOCIAL = ("facebook", "instagram", "linkedin", "google_business")
CHANNELS = (*SOCIAL, "email", "website")
MONEY = frozenset({"ad_start", "ad_budget"})
DEFAULT = {"auto": [], "daily_posts": 3, "allow_web": False}


class Stopped(PermissionError):
    """Nødstoppet er slået til."""


@dataclass(frozen=True)
class Verdict:
    auto: bool
    why: str


def clean(raw: dict | None) -> dict:
    raw = raw or {}
    try:
        cap = int(raw.get("daily_posts", DEFAULT["daily_posts"]))
    except (TypeError, ValueError):
        cap = DEFAULT["daily_posts"]
    return {"auto": sorted({c for c in raw.get("auto") or [] if c in CHANNELS}), "daily_posts": max(0, min(cap, 20)),
            "allow_web": bool(raw.get("allow_web"))}


def decide(level: int, policy: dict | None, action: str, channel: str, *, reviewed: bool = False, from_web: bool = False,
           done_today: int = 0) -> Verdict:
    """Må handlingen ske uden brugerens ja? Ren funktion; standardsvaret er nej."""
    p = clean(policy)
    if action in MONEY:
        return Verdict(False, "Annoncekroner kræver altid din godkendelse")
    if level <= 1:
        return Verdict(False, "Niveau 1: alle eksterne handlinger godkendes af dig")
    if channel not in p["auto"]:
        return Verdict(False, "Kanalen er ikke frigivet til automatisk udgivelse")
    if channel in ("email", "website") and level < 3:
        return Verdict(False, "E-mail og ændringer på hjemmesiden godkendes på niveau 2")
    if not reviewed:
        return Verdict(False, "Kvalitetskontrollen er ikke bestået")
    if from_web and not p["allow_web"]:
        return Verdict(False, "Indholdet bygger på materiale fra nettet og skal ses af dig først")
    if done_today >= p["daily_posts"]:
        return Verdict(False, f"Dagens loft på {p['daily_posts']} automatiske udgivelser er nået")
    return Verdict(True, f"Frigivet af dig: {channel}, niveau {level}")


def check_ad_budget(daily: float, *, daily_limit: float, active_daily: float, monthly_limit: float, month_spent: float,
                    days_left: int) -> str:
    """'' hvis beløbet holder sig inden for lofterne, ellers grunden til, at det ikke må startes."""
    if daily <= 0:
        return "Annoncen mangler et dagsbudget"
    if daily_limit <= 0 or monthly_limit <= 0:
        return "Sæt et dagligt og et månedligt annonceloft for virksomheden først"
    if active_daily + daily > daily_limit + 1e-6:
        return f"Dagsloftet er {daily_limit:.0f} kr., og aktive annoncer bruger allerede {active_daily:.0f} kr. om dagen"
    if month_spent + (active_daily + daily) * max(1, days_left) > monthly_limit + 1e-6:
        return (f"Månedsloftet er {monthly_limit:.0f} kr. Brugt: {month_spent:.0f} kr. Resten af måneden ville koste op til "
                f"{(active_daily + daily) * max(1, days_left):.0f} kr.")
    return ""


async def global_stop(db, user_id: int) -> bool:
    from app.db.models import User
    u = await db.get(User, user_id, populate_existing=True)
    return bool(u and (u.preferences or {}).get("mk_stop"))


async def ensure_running(db, user_id: int, business_id: int):
    """Kaldes lige før noget sendes ud – og før hver AI-opgave. → virksomheden, frisk fra databasen."""
    from app.marketing.models import MkBusiness
    b = await db.get(MkBusiness, business_id, populate_existing=True)
    if b is None:
        raise LookupError("Virksomheden findes ikke")
    if b.archived:
        raise Stopped(f"{b.name} er arkiveret")
    if b.stopped or await global_stop(db, user_id):
        raise Stopped("Nødstoppet er slået til – intet sendes ud, før du slår det fra")
    return b
