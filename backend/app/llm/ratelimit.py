"""Fortolk "rate limit"-svar (HTTP 429) fra AI-udbydere. Ren funktion, ingen afhængigheder."""
from __future__ import annotations


def rate_limit_wait(exc: Exception) -> float | None:
    """Sekunder at vente hvis fejlen er et "rate limit" (HTTP 429), ellers None. Ren funktion."""
    import re
    resp = getattr(exc, "response", None)
    if resp is None or getattr(resp, "status_code", 0) != 429:
        return None
    try:
        ra = float(resp.headers.get("retry-after") or 0)
        if ra > 0:
            return ra
    except (TypeError, ValueError):
        pass
    try:
        m = re.search(r"try again in\s+(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:([\d.]+)s)?", resp.text or "", re.I)
    except Exception:  # noqa: BLE001 – stream-svar kan ikke altid læses
        m = None
    if m and (m.group(1) or m.group(2) or m.group(3)):      # "2h3m4s" (dagsloft), "1m2.5s", "6.05s"
        return int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + float(m.group(3) or 0)
    return 10.0


_NETWORK = {"TransportError", "TimeoutException", "TimeoutError", "ConnectionError"}


def failover_wait(exc: Exception) -> float | None:
    """Sekunder modellen skal hvile, hvis fejlen kan løses ved at skifte til en ANDEN model/udbyder – ellers None.

    429 → udbyderens egen ventetid · 5xx og netværksfejl → 30 s · ugyldig nøgle (401/403) → 10 min · for stor til modellen (413) → 5 s ·
    modellen findes ikke (404) → 1 time. Fejl i selve forespørgslen (400, 422 …) giver None: en anden model
    ville fejle på samme måde. Ren funktion."""
    w = rate_limit_wait(exc)
    if w is not None:
        return w
    status = getattr(exc, "status", None)
    if status in (401, 402, 403):       # 402: udbyderen kræver betaling
        return 600.0
    if status == 404:
        return 3600.0
    if status == 413:                 # for stor til denne models loft – en model med mere plads kan godt (Gemini, Mistral, egen server)
        return 5.0
    if isinstance(status, int) and status >= 500:
        return 30.0
    if {c.__name__ for c in type(exc).__mro__} & _NETWORK:
        return 30.0
    return None
