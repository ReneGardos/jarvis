"""Sikkerhed for Intelligence Engine.

- Indholdsfilter: resultater fra ulovlige markedspladser, overgrebsmateriale o.l. smides væk, før de vises eller gemmes.
- Blok-/tilladelseslister for domæner (miljøvariabler + brugerens egne).
- Sikker hentning af originalkilder: kun offentlige http(s)-adresser (SSRF-værn pr. omdirigering), aldrig .onion,
  aldrig eksekverbare filer/arkiver, størrelsesloft, kun tekst/HTML/PDF/JSON/XML.
- Alt hentet indhold pakkes som ubetroede data (app.core.injection) og må aldrig styre Jarvis.
"""
from __future__ import annotations

import asyncio
import os
import re
from urllib.parse import urlparse

from app.core.netsafe import assert_public_url
from app.intel.sources import domain

MAX_FETCH_BYTES = 2_000_000
UA = "Mozilla/5.0 (compatible; JarvisIntel/1.0; personal research assistant)"

# Filtreres altid (titel, uddrag eller adresse). Bevidst bredt – hellere et tabt resultat end et skadeligt.
_BLOCK = re.compile(
    r"\b(child\s*porn|csam|pedo|paedo|underage|loli|jailbait|"
    r"carding|cvv\s*shop|fullz|dumps?\s*shop|bank\s*logs|counterfeit\s*(money|notes|bills)|fake\s*passports?|"
    r"hitman|murder\s*for\s*hire|buy\s*(guns|weapons|cocaine|heroin|meth|fentanyl|drugs)|"
    r"(drug|weapons?|gun)\s*(market|shop|store|vendor)|darknet\s*market|ransomware\s*as\s*a\s*service|"
    r"hacking\s*services?\s*for\s*hire|ddos\s*for\s*hire|stolen\s*(data|accounts|credit))\b",
    re.IGNORECASE,
)
_BINARY_EXT = re.compile(r"\.(exe|msi|dmg|pkg|apk|ipa|bat|cmd|com|scr|ps1|sh|bin|iso|img|jar|dll|so|deb|rpm|"
                         r"zip|rar|7z|tar|gz|tgz|bz2|xz|vbs|js|wsf|lnk|docm|xlsm|pptm)$", re.IGNORECASE)
_TEXT_TYPES = ("text/html", "text/plain", "application/xhtml", "application/pdf", "application/json", "text/xml",
               "application/xml", "application/rss", "application/atom", "text/markdown", "text/csv")


def blocked_content(*texts: str) -> bool:
    return any(_BLOCK.search(t or "") for t in texts)


def _env_list(name: str) -> set[str]:
    return {x.strip().lower().removeprefix("www.") for x in os.environ.get(name, "").split(",") if x.strip()}


def domain_allowed(url: str, user_block: list[str] | None = None, user_allow: list[str] | None = None) -> bool:
    """Blokliste vinder altid. Er der en tilladelsesliste (INTEL_ALLOWED_DOMAINS eller brugerens), gælder kun den."""
    d = domain(url)
    if not d:
        return True
    block = _env_list("INTEL_BLOCKED_DOMAINS") | {x.lower() for x in (user_block or [])}
    if any(d == b or d.endswith("." + b) for b in block):
        return False
    allow = _env_list("INTEL_ALLOWED_DOMAINS") | {x.lower() for x in (user_allow or [])}
    return not allow or any(d == a or d.endswith("." + a) for a in allow)


def filter_results(results: list[dict], user_block: list[str] | None = None, user_allow: list[str] | None = None) -> tuple[list[dict], int]:
    """Fjerner skadeligt indhold og blokerede domæner. Returnerer (tilbage, antal fjernet)."""
    keep = [r for r in results
            if not blocked_content(r.get("title", ""), r.get("snippet", ""), r.get("url", ""))
            and domain_allowed(r.get("url", ""), user_block, user_allow)]
    return keep, len(results) - len(keep)


def fetchable(url: str) -> str | None:
    """None = må hentes, ellers en kort begrundelse. Ren funktion (testes)."""
    try:
        u = urlparse(url)
    except ValueError:
        return "ugyldig adresse"
    if u.scheme not in ("http", "https"):
        return "kun http(s)"
    host = (u.hostname or "").lower()
    if host.endswith(".onion"):
        return "onion-sider hentes ikke fra serveren (kræver isoleret Tor-tjeneste)"
    if _BINARY_EXT.search(u.path or ""):
        return "filtypen hentes ikke (eksekverbar eller arkiv)"
    return None


def allowed_type(content_type: str) -> bool:
    ct = (content_type or "").split(";")[0].strip().lower()
    return not ct or ct.startswith(_TEXT_TYPES)


async def fetch_original(url: str, max_chars: int = 12000, client=None, max_bytes: int = MAX_FETCH_BYTES) -> dict:
    """Henter den oprindelige kilde sikkert og returnerer ren tekst. Kaster PermissionError/ValueError ved afvisning."""
    import httpx

    from app.tools.web import html_to_text
    why = fetchable(url)
    if why:
        raise PermissionError(why)
    await assert_public_url(url)
    own = client is None
    c = client or httpx.AsyncClient(timeout=20, follow_redirects=False, headers={"User-Agent": UA})
    try:
        for _ in range(5):                       # omdirigeringer følges manuelt, så hvert mål SSRF-tjekkes
            async with c.stream("GET", url, follow_redirects=False) as r:
                if r.is_redirect and "location" in r.headers:
                    url = str(r.url.join(r.headers["location"]))
                    why = fetchable(url)
                    if why:
                        raise PermissionError(why)
                    await assert_public_url(url)
                    continue
                r.raise_for_status()
                ctype = r.headers.get("content-type", "")
                if not allowed_type(ctype):
                    raise ValueError(f"indholdstypen {ctype.split(';')[0]} hentes ikke")
                buf = bytearray()
                async for chunk in r.aiter_bytes():
                    buf += chunk
                    if len(buf) > max_bytes:
                        break
                enc = r.encoding or "utf-8"
                break
        else:
            raise ValueError("for mange omdirigeringer")
    finally:
        if own:
            await c.aclose()
    data = bytes(buf[:max_bytes])
    if "pdf" in ctype or data[:5] == b"%PDF-":
        from app.documents.parsers import parse_bytes
        return {"url": url, "title": url.rsplit("/", 1)[-1], "text": (await asyncio.to_thread(parse_bytes, data, "application/pdf", "kilde.pdf"))[:max_chars], "type": "pdf"}
    raw = data.decode(enc, errors="replace")
    if "html" in ctype or raw.lstrip()[:15].lower().startswith(("<!doctype", "<html")):
        title, text = html_to_text(raw)
    else:
        title, text = "", raw
    return {"url": url, "title": title, "text": text[:max_chars], "type": "html" if "html" in ctype else "text"}
