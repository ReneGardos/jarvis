"""Jarvis søger selv efter brugte byggematerialer og maskiner på DBA – ligesom en person, der åbner søgesiden.

Kun DBA's åbne søgeside (robots.txt tillader /recommerce/forsale/search uden sort=), højst 6 søgninger pr. kald, én ad gangen
med pause, og hvert svar gemmes i en time. Serveren læser ikke annoncerne – den gør siden til tekstlinjer, og appen finder
titel, pris og sted med samme læser som "Send til Jarvis"-bogmærket. Facebook Marketplace (login) og Boliga (robots.txt
forbyder postnummer-søgninger og AI-robotter) hentes IKKE herfra – de kommer fortsat fra brugerens egen browser.
"""
from __future__ import annotations

import asyncio
import html as _html
import re
from urllib.parse import quote_plus

DBA_SEARCH = "https://www.dba.dk/recommerce/forsale/search"
MAX_Q = 6
MAX_CHARS = 12000


def html_lines(page: str, base: str = "https://www.dba.dk") -> str:
    """HTML → tekstlinjer i sidens rækkefølge. Links til annoncer (/item/123) bliver til en linje med adressen. Ren funktion."""
    s = re.sub(r"(?is)<(script|style|svg|noscript|template|head)\b.*?</\1>", "\n", page or "")
    s = re.sub(r"(?is)<!--.*?-->", "", s)

    def link(m: re.Match) -> str:
        href = _html.unescape(m.group(1))
        if not re.search(r"/item/\d+", href):
            return "\n"
        url = href if href.startswith("http") else ("https:" + href if href.startswith("//") else base + href)
        return f"\n{url.split('?')[0]}\n"

    s = re.sub(r"""(?is)<a\b[^>]*?href=["']([^"']+)["'][^>]*>""", link, s)
    s = re.sub(r"(?s)<[^>]+>", "\n", s)
    s = _html.unescape(s).replace("\xa0", " ")
    out, last_url = [], ""
    for line in s.split("\n"):
        line = re.sub(r"\s+", " ", line).strip()
        if not line:
            continue
        if line.startswith("http"):
            if line == last_url:
                continue
            last_url = line
        out.append(line)
    return "\n".join(out)


def clean_queries(soeg: list) -> list[str]:
    seen, out = set(), []
    for q in soeg or []:
        q = re.sub(r"[^\wæøåÆØÅ /-]", " ", str(q or ""))
        q = re.sub(r"\s+", " ", q).strip()[:40]
        if len(q) >= 3 and q.lower() not in seen:
            seen.add(q.lower())
            out.append(q)
    return out[:MAX_Q]


async def dba_search(q: str) -> dict:
    from app.services import property as P
    url = f"{DBA_SEARCH}?q={quote_plus(q)}"
    page = await P._get(DBA_SEARCH, {"q": q}, ttl=3600)
    return {"q": q, "kilde": "DBA", "url": url, "tekst": (url + "\n" + html_lines(page))[:MAX_CHARS]}


async def search_many(soeg: list) -> dict:
    res = []
    qs = clean_queries(soeg)
    for i, q in enumerate(qs):
        try:
            res.append(await dba_search(q))
        except Exception as e:  # noqa: BLE001
            res.append({"q": q, "kilde": "DBA", "fejl": type(e).__name__})
        if i < len(qs) - 1:
            await asyncio.sleep(0.4)
    return {"resultater": res, "kilde": "dba.dk (åben søgeside)"}
