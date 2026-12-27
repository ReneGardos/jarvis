"""Forbrug efter kategori og budget. Faste ord afgør kategorien, brugerens egne valg vinder, og resten hedder "Andet". Rene funktioner."""
from __future__ import annotations

import calendar
import re
from datetime import date

from app.personal.context import norm
from app.personal.finance import day, num

CATS = {"Bolig": r"husleje|boligforening|realkredit|nykredit|totalkredit|ejerforening|grundskyld|andelsbolig",
        "Forsyning": r"ørsted|norlys|\bok\b|ewii|andel energi|energi|vand\b|vandværk|vandforsyning|varme|fjernvarme|renovation|el regning",
        "Mad": r"netto|rema|føtex|bilka|lidl|coop|kvickly|brugsen|meny|spar\b|nemlig|aldi|365discount|løvbjerg",
        "Transport": r"dsb|rejsekort|circle k|shell|uno x|q8|ingo|benzin|parkering|easypark|motorregister|brobizz|midttrafik|fynbus|movia",
        "Abonnementer": r"netflix|spotify|hbo|max com|viaplay|disney|youtube|icloud|apple com|google one|tv 2|yousee|telenor|telia|telmore|cbb|3 mobil|tdc|fibia|adobe|openai|anthropic",
        "Forsikring": r"\w*(?<!syge)forsikring|tryg|topdanmark|codan|alm brand|gjensidige|alka|\bif\b",
        "Skat og gebyrer": r"skat\b|gældsstyrelsen|toldstyrelsen|gebyr|rente|inkasso", "Sundhed": r"apotek|matas|tandlæge|læge|fysio|fitness|sygeforsikring",
        "Restaurant": r"restaurant|cafe|pizza|sushi|just eat|wolt|mcdonald|burger|kebab|bageri", "Opsparing": r"opsparing|nordnet|saxo|månedsopsparing"}
_RX = {k: re.compile(rf"\b(?:{v})", re.I) for k, v in CATS.items()}
NAMES = [*CATS, "Andet"]


def category(text, own: dict[str, str] | None = None) -> str:
    t = norm(text)
    for k, v in (own or {}).items():
        if norm(k) and norm(k) in t and v in NAMES:
            return v
    return next((k for k, rx in _RX.items() if rx.search(t)), "Andet")


def month(rows: list[dict], today: date, limits: dict[str, float] | None = None, own: dict[str, str] | None = None) -> list[dict]:
    """rows = [{tekst, beloeb (positivt), dato}] → [{navn, brugt, graense, tone, takt}] for denne måned.
    takt = hvor det ender med samme fart. Det er en forudsigelse og vises først efter den 7."""
    sums: dict[str, float] = {}
    for r in rows:
        d = day(r.get("dato"))
        if d and (d.year, d.month) == (today.year, today.month) and d <= today:
            k = category(r.get("tekst"), own)
            sums[k] = sums.get(k, 0) + num(r.get("beloeb"))
    length, out = calendar.monthrange(today.year, today.month)[1], []
    for k in NAMES:
        used, lim = round(sums.get(k, 0), 2), num((limits or {}).get(k))
        if not used and not lim:
            continue
        pace = round(used / today.day * length) if today.day >= 7 and k not in ("Bolig", "Forsikring", "Abonnementer", "Forsyning") else None
        tone = "" if not lim else "over" if used > lim else "taet" if used > 0.85 * lim or (pace or 0) > lim else "ok"
        out.append({"navn": k, "brugt": used, "graense": lim or None, "tone": tone, "takt": pace})
    return sorted(out, key=lambda x: -x["brugt"])


def clean_limits(v) -> dict[str, float]:
    return {k: round(num(x), 2) for k, x in (v or {}).items() if k in NAMES and 0 < num(x) < 1_000_000}
