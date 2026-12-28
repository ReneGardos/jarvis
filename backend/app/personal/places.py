"""Hvor lang tid tager turen? Et skøn ud fra luftlinjen mellem to adresser. Rene funktioner.

Bruges kun, når brugeren selv har skrevet, hvor han kører fra. Skønnet er med vilje rundet op, og det bliver sagt, at det er et skøn."""
from __future__ import annotations

from math import asin, cos, radians, sin, sqrt

DETOUR, PARK = 1.3, 5                          # veje er længere end luftlinjen, og bilen skal også parkeres


def km(a, b) -> float:
    la1, lo1, la2, lo2 = map(radians, (*a, *b))
    h = sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371 * asin(sqrt(h))


def minutes(a, b) -> int:
    """Køretid i minutter, rundet op til hele fem."""
    d = km(a, b) * DETOUR
    if d < 0.2:
        return 0
    n = d / (28 if d < 6 else 50 if d < 30 else 80) * 60 + PARK
    return int(-(-n // 5) * 5)
