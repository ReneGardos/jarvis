"""Jobkilder ud over websøgning: Jobindex' åbne RSS-feed (nyeste opslag pr. søgeord).

Regler, vi holder os til: portalens robots.txt læses først og følges (kan den ikke læses, bruges feedet ikke), højst to ord
pr. søgning, kun første side, få søgninger og mindst 2 sekunder imellem. Ingen login og ingen omgåelse af spærringer.
Svarer feedet ikke, klarer websøgningen det alene. Rene funktioner øverst kan testes uden net."""
from __future__ import annotations

import asyncio
import html
import logging
import re
import time
import xml.etree.ElementTree as ET
from urllib.parse import quote_plus, urlsplit

log = logging.getLogger(__name__)
BASE = "https://www.jobindex.dk"
AGENT = "jarvis"
MAX_QUERIES, PAUSE_S, MAX_BYTES = 4, 2.0, 2_000_000


# ------------------------------------------------------------------ robots.txt
def robots_rules(txt: str, agent: str = AGENT) -> list[tuple[bool, str]]:
    """Reglerne for os: gruppen med vores navn, ellers gruppen for alle (*). → [(tilladt, mønster)]. Ren funktion."""
    groups: dict[str, list[tuple[bool, str]]] = {}
    names: list[str] = []
    in_rules = False
    for raw in (txt or "").splitlines():
        key, _, val = raw.split("#", 1)[0].partition(":")
        key, val = key.strip().lower(), val.strip()
        if key == "user-agent":
            if in_rules:
                names, in_rules = [], False
            names.append(val.lower())
            groups.setdefault(val.lower(), [])
        elif key in ("allow", "disallow"):
            in_rules = True
            if val:                          # "Disallow:" uden sti = alt er tilladt
                for n in names:
                    groups[n].append((key == "allow", val))
    own = next((g for n, g in groups.items() if n != "*" and n and n in agent), None)
    return own if own is not None else groups.get("*", [])


def robots_allows(rules: list[tuple[bool, str]], path: str) -> bool:
    """Længste mønster vinder; ved lige længde vinder Allow (RFC 9309). * og $ understøttes. Ren funktion."""
    best = (-1, True)
    for ok, pat in rules:
        rx = "".join(".*" if c == "*" else re.escape(c) for c in pat.rstrip("$")) + ("$" if pat.endswith("$") else "")
        if re.match(rx, path):
            best = max(best, (len(pat), ok))
    return best[1]


# ------------------------------------------------------------------ feedet
def feed_queries(s: dict) -> list[str]:
    """Højst to ord pr. søgning: "stilling by", når begge er ét ord, ellers stillingen alene. Længere titler klares af
    websøgningen. Ren funktion."""
    out: list[str] = []
    for st in s["stillinger"]:
        w = st.split()
        if len(w) == 1 and s["byer"]:
            out += [f"{st} {b}" for b in s["byer"] if len(b.split()) == 1]
        if len(w) <= 2 and (len(w) == 2 or not s["byer"] or s["omraader"]):
            out.append(st)
    return list(dict.fromkeys(q.lower() for q in out))[:MAX_QUERIES]


def feed_path(q: str) -> str:
    return "/jobsoegning.rss?q=" + quote_plus(q)


def _plain(h: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h or ""))).strip()


def parse_feed(xml: bytes) -> list[dict]:
    """RSS → [{title, url, snippet, engine, dato}]. Kun links til Jobindex selv; DTD/ENTITY afvises. Ren funktion."""
    if len(xml) > MAX_BYTES or re.search(rb"<!(DOCTYPE|ENTITY)", xml[:4000], re.I):
        return []
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        return []
    out = []
    for it in root.iter("item"):
        link = (it.findtext("link") or it.findtext("guid") or "").strip().replace("http://", "https://", 1)
        host = (urlsplit(link).hostname or "").lower()
        title = _plain(it.findtext("title") or "")
        if title and link.startswith("https://") and (host == "jobindex.dk" or host.endswith(".jobindex.dk")):
            out.append({"title": title[:200], "url": link, "snippet": _plain(it.findtext("description") or "")[:600],
                        "engine": "jobindex", "dato": (it.findtext("pubDate") or "")[:40]})
    return out


# ------------------------------------------------------------------ net
_ROBOTS: dict[str, tuple[float, list | None]] = {}


async def _get(url: str) -> tuple[int, bytes]:
    import httpx

    from app.tools.web import UA, assert_public_url
    await assert_public_url(url)
    async with httpx.AsyncClient(timeout=12, follow_redirects=False, headers={"User-Agent": UA}) as c:
        r = await c.get(url)
    return r.status_code, r.content[:MAX_BYTES + 1]


async def allowed(url: str, get=None) -> bool:
    """Må vi hente denne adresse efter sitets robots.txt? Findes filen ikke (4xx), er alt tilladt; svarer sitet ikke, er svaret nej."""
    p = urlsplit(url)
    base = f"https://{p.netloc}"
    hit = _ROBOTS.get(base)
    if not hit or time.time() - hit[0] > (6 * 3600 if hit[1] is not None else 600):
        try:
            code, body = await (get or _get)(base + "/robots.txt")
            rules = robots_rules(body.decode("utf-8", "replace")) if code == 200 else [] if 400 <= code < 500 else None
        except Exception as e:  # noqa: BLE001
            log.info("robots.txt kunne ikke læses for %s: %s", base, type(e).__name__)
            rules = None
        hit = _ROBOTS[base] = (time.time(), rules)
    return hit[1] is not None and robots_allows(hit[1], (p.path or "/") + (f"?{p.query}" if p.query else ""))


async def jobindex(s: dict, get=None, pause: float = PAUSE_S) -> list[dict]:
    """De nyeste opslag for brugerens stillinger. Tom liste ved enhver fejl eller spærring – aldrig en undtagelse."""
    out: list[dict] = []
    for i, q in enumerate(feed_queries(s)):
        url = BASE + feed_path(q)
        try:
            if not await allowed(url, get):
                log.info("Jobindex-feedet springes over (robots.txt)")
                break
            if i:
                await asyncio.sleep(pause)
            code, body = await (get or _get)(url)
        except Exception as e:  # noqa: BLE001
            log.info("Jobindex-feedet svarede ikke: %s", type(e).__name__)
            break
        if code != 200:
            log.info("Jobindex-feedet svarede %s", code)
            break
        out += parse_feed(body)
    return out
