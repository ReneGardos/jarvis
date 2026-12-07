"""Jobsøgning: hent et stillingsopslag eller en virksomheds side og find de mailadresser, en ansøgning kan sendes til.
Hentningen går gennem app.tools.web.fetch (SSRF-sikret). Rene funktioner er testbare uden netværk."""
from __future__ import annotations

import re
from urllib.parse import urljoin, urlparse

_AT = re.compile(r"\s*(\[at\]|\(at\)|\{at\}| snabel-a )\s*", re.I)
_DOT = re.compile(r"\s*(\[dot\]|\(dot\)|\[punktum\])\s*", re.I)
_MAIL = re.compile(r"[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}", re.I)
_SKIP = re.compile(r"^(no-?reply|noreply|donotreply|do-not-reply|mailer-daemon|postmaster)@", re.I)
CONTACT_PATHS = ("/kontakt", "/kontakt-os", "/contact", "/om-os", "/job", "/karriere")


def find_emails(text: str, limit: int = 8) -> list[str]:
    """Mailadresser i en tekst – også 'navn [at] firma.dk'. Ingen no-reply, billedfiler eller eksempler."""
    s = _DOT.sub(".", _AT.sub("@", text or ""))
    out: list[str] = []
    for m in _MAIL.findall(s):
        e = m.lower().rstrip(".")
        if _SKIP.match(e) or re.search(r"\.(png|jpe?g|gif|svg|webp)$", e) or re.search(r"@(example|eksempel|domain|sentry)\.", e):
            continue
        if e not in out:
            out.append(e)
    return out[:limit]


def contact_urls(url: str) -> list[str]:
    """Kontaktsider på samme domæne at prøve, når forsiden ikke viser en mailadresse."""
    p = urlparse(url)
    if p.scheme != "https" or not p.netloc:
        return []
    base = f"https://{p.netloc}"
    return [urljoin(base, x) for x in CONTACT_PATHS]


async def page(url: str, contact: bool = False) -> dict:
    from app.tools import web
    r = await web.fetch(url, max_chars=14000)
    emails = find_emails(r.get("text", ""))
    tried = 0
    if contact and not emails:
        for u in contact_urls(r.get("url") or url):
            if tried >= 3:
                break
            tried += 1
            try:
                c = await web.fetch(u, max_chars=6000)
            except Exception:  # noqa: BLE001 – en manglende kontaktside er ikke en fejl
                continue
            emails = find_emails(c.get("text", ""))
            if emails:
                r["text"] = (r.get("text", "") + "\n\n--- Kontaktside ---\n" + c.get("text", ""))[:16000]
                break
    return {"url": r.get("url") or url, "title": r.get("title", ""), "text": r.get("text", ""), "emails": emails}
