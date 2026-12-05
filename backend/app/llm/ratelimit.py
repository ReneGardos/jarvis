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
        m = re.search(r"try again in\s+(?:(\d+)m)?\s*([\d.]+)s", resp.text or "", re.I)
    except Exception:  # noqa: BLE001 – stream-svar kan ikke altid læses
        m = None
    return (int(m.group(1) or 0) * 60 + float(m.group(2))) if m else 10.0
