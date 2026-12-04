"""Nøgleordssøgning og dubletgenkendelse uden vektordatabase (bruges i skyen, hvor Qdrant ikke kører, og som
reserve når den er nede). Ren Python – testes isoleret."""
from __future__ import annotations

import re
import unicodedata

STOP = set("""og i at det er en til på med for som af den de har ikke der var jeg du vi han hun men om så kan
skal vil fra et min mit mine din dit dine sin sit sine hvad hvor hvordan hvis når også eller ud op ind efter over
under mere meget lidt alle noget nogen nogle bliver blev være været have havde lige godt the and of to is in a an
mig dig os jer dem ham hende jo nu her da ved hvilket hvilken hvilke hvem hvorfor hvornår hvad""".split())

_SUFFIXES = ("erne", "ene", "ers", "er", "en", "et", "e", "s")


def normalize(text: str) -> str:
    t = unicodedata.normalize("NFKC", str(text or "")).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", t)).strip()


def stem(w: str) -> str:
    for s in _SUFFIXES:
        if len(w) - len(s) >= 4 and w.endswith(s):
            return w[: -len(s)]
    return w


def tokens(text: str) -> list[str]:
    return [stem(w) for w in normalize(text).split() if len(w) > 1 and w not in STOP]


def similarity(query: str, doc: str) -> float:
    """Andel af forespørgslens ord der findes i dokumentet (præfiks tæller, så 'rengør' finder 'rengøring'). 0–1."""
    q = list(dict.fromkeys(tokens(query)))
    if not q:
        return 0.0
    d = set(tokens(doc))
    hit = 0.0
    for t in q:
        if t in d:
            hit += 1
        elif len(t) >= 4 and any(x.startswith(t) or t.startswith(x) for x in d if len(x) >= 4):
            hit += 0.7
    return hit / len(q)


def search_terms(query: str, n: int = 8) -> list[str]:
    """De mest sigende ord (længst først) til en bred SQL-forfiltrering med ILIKE."""
    return sorted(set(tokens(query)), key=len, reverse=True)[:n]


def jaccard(a: str, b: str) -> float:
    x, y = set(tokens(a)), set(tokens(b))
    if not x or not y:
        return 0.0
    return len(x & y) / len(x | y)


def is_duplicate(new: str, existing: str, threshold: float = 0.8) -> bool:
    """Samme oplysning med små forskelle (tegnsætning, bøjning, rækkefølge) – eller den ene indeholder den anden."""
    a, b = normalize(new), normalize(existing)
    if not a or not b:
        return False
    if a == b:
        return True
    shorter, longer = (a, b) if len(a) <= len(b) else (b, a)
    if len(shorter) >= 12 and shorter in longer and len(shorter) / len(longer) >= 0.6:
        return True
    return jaccard(new, existing) >= threshold
