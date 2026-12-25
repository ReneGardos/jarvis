"""SEO-tjek af en offentlig webside: konkrete fund med forklaring på dansk og en samlet score.

Analysen er ren Python (html.parser) og testes uden netværk. Hentningen genbruger SSRF-værnet: kun offentlige
adresser, og hver omdirigering tjekkes igen."""
from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

UA = "Mozilla/5.0 (compatible; JarvisSEO/1.0; +https://renegardos.github.io/jarvis/)"
MAX_BYTES = 3_000_000


class _Collector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title = ""
        self._in_title = False
        self.lang = ""
        self.meta: dict[str, str] = {}
        self.links: list[dict] = []
        self.headings: list[tuple[int, str]] = []
        self._heading: int | None = None
        self._heading_text: list[str] = []
        self.images: list[dict] = []
        self.anchors: list[str] = []
        self.jsonld: list[str] = []
        self._in_jsonld = False
        self._skip = 0
        self.text: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "html":
            self.lang = a.get("lang", "")
        elif tag == "title":
            self._in_title = True
        elif tag == "meta":
            key = (a.get("name") or a.get("property") or a.get("http-equiv") or "").lower()
            if key:
                self.meta[key] = a.get("content", "")
            if "charset" in a:
                self.meta["charset"] = a["charset"]
        elif tag == "link":
            self.links.append(a)
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._heading, self._heading_text = int(tag[1]), []
        elif tag == "img":
            self.images.append(a)
        elif tag == "a" and a.get("href"):
            self.anchors.append(a["href"])
        elif tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._in_jsonld = True
        if tag in ("script", "style", "noscript"):
            self._skip += 1

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif self._heading and tag == f"h{self._heading}":
            self.headings.append((self._heading, " ".join("".join(self._heading_text).split())))
            self._heading = None
        if tag in ("script", "style", "noscript"):
            self._skip = max(0, self._skip - 1)
            self._in_jsonld = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if self._heading:
            self._heading_text.append(data)
        if self._in_jsonld:
            self.jsonld.append(data)
        elif not self._skip:
            self.text.append(data)


@dataclass
class Check:
    key: str
    ok: bool
    severity: str            # "high" / "medium" / "low"
    title: str
    detail: str = ""
    weight: int = 5

    def as_dict(self) -> dict:
        return {"key": self.key, "ok": self.ok, "severity": self.severity, "title": self.title, "detail": self.detail}


@dataclass
class Report:
    url: str
    score: int
    checks: list[Check]
    facts: dict = field(default_factory=dict)

    def as_dict(self) -> dict:
        return {"url": self.url, "score": self.score, "facts": self.facts,
                "checks": [c.as_dict() for c in sorted(self.checks, key=lambda c: (c.ok, {"high": 0, "medium": 1, "low": 2}[c.severity]))]}


def analyze_html(html: str, url: str, *, status: int = 200, ms: int | None = None, size: int | None = None,
                 headers: dict | None = None) -> Report:
    p = _Collector()
    p.feed(html or "")
    h = {k.lower(): v for k, v in (headers or {}).items()}
    host = urlparse(url).hostname or ""
    title = " ".join(p.title.split())
    desc = " ".join(p.meta.get("description", "").split())
    words = len(re.findall(r"\w+", " ".join(p.text)))
    h1 = [t for lvl, t in p.headings if lvl == 1]
    levels = [lvl for lvl, _ in p.headings]
    skipped = any(b - a > 1 for a, b in zip(levels, levels[1:]))
    no_alt = [i for i in p.images if "alt" not in i]
    canonical = next((link.get("href", "") for link in p.links if "canonical" in link.get("rel", "").lower()), "")
    icon = any("icon" in link.get("rel", "").lower() for link in p.links)
    robots = (p.meta.get("robots", "") + " " + h.get("x-robots-tag", "")).lower()
    internal = external = 0
    for href in p.anchors:
        full = urljoin(url, href)
        if full.startswith(("mailto:", "tel:", "javascript:")):
            continue
        if (urlparse(full).hostname or "") == host:
            internal += 1
        else:
            external += 1
    types: list[str] = []
    for block in p.jsonld:
        try:
            data = json.loads(block)
        except json.JSONDecodeError:
            continue
        for item in data if isinstance(data, list) else [data]:
            if isinstance(item, dict):
                t = item.get("@type")
                types += t if isinstance(t, list) else [t] if t else []
                for g in item.get("@graph", []) if isinstance(item.get("@graph"), list) else []:
                    if isinstance(g, dict) and g.get("@type"):
                        types += g["@type"] if isinstance(g["@type"], list) else [g["@type"]]

    c: list[Check] = []
    add = c.append
    add(Check("status", 200 <= status < 300, "high", "Siden svarer korrekt", f"HTTP-status {status}", 10))
    add(Check("https", url.startswith("https://"), "high", "Siden bruger HTTPS",
              "" if url.startswith("https://") else "Google og browsere advarer mod sider uden HTTPS.", 8))
    add(Check("noindex", "noindex" not in robots, "high", "Siden må vises i søgeresultater",
              "" if "noindex" not in robots else "robots-tagget indeholder 'noindex' – siden bliver ikke fundet på Google.", 10))
    add(Check("title", 30 <= len(title) <= 60, "high" if not title else "medium", "Sidetitel på 30–60 tegn",
              f"{len(title)} tegn: “{title[:80]}”" if title else "Siden har ingen <title>.", 8))
    add(Check("description", 70 <= len(desc) <= 160, "high" if not desc else "medium", "Metabeskrivelse på 70–160 tegn",
              f"{len(desc)} tegn" if desc else "Ingen metabeskrivelse – Google vælger selv en tekst.", 7))
    add(Check("h1", len(h1) == 1, "medium", "Præcis én H1-overskrift",
              f"{len(h1)} fundet" + (f": “{h1[0][:60]}”" if h1 else ""), 6))
    add(Check("headings", not skipped, "low", "Overskrifter i logisk rækkefølge",
              "" if not skipped else "Der springes niveauer over (fx H2 → H4).", 2))
    add(Check("alt", not no_alt, "medium", "Alle billeder har alt-tekst",
              f"{len(no_alt)} af {len(p.images)} billeder mangler alt-tekst" if no_alt else f"{len(p.images)} billeder", 5))
    add(Check("lang", bool(p.lang), "low", "Sprog angivet på siden", p.lang or "Mangler lang-attribut på <html>.", 3))
    add(Check("viewport", "viewport" in p.meta, "high", "Mobilvenlig visning (viewport)",
              "" if "viewport" in p.meta else "Uden viewport-tag vises siden forkert på mobil.", 8))
    add(Check("canonical", bool(canonical), "low", "Kanonisk adresse angivet", canonical or "Ingen rel=canonical.", 3))
    og = all(k in p.meta for k in ("og:title", "og:description", "og:image"))
    add(Check("opengraph", og, "low", "Deling på sociale medier (Open Graph)",
              "" if og else "Mangler " + ", ".join(k for k in ("og:title", "og:description", "og:image") if k not in p.meta) + ".", 3))
    add(Check("structured", bool(types), "low", "Strukturerede data (schema.org)",
              ", ".join(map(str, types[:5])) if types else "Ingen JSON-LD. LocalBusiness hjælper lokale virksomheder i Google.", 3))
    add(Check("content", words >= 250, "medium", "Nok tekst på siden (mindst 250 ord)", f"{words} ord", 5))
    add(Check("favicon", icon, "low", "Favicon", "" if icon else "Intet ikon til fanen og søgeresultater.", 1))
    if ms is not None:
        add(Check("speed", ms <= 1500, "medium", "Serveren svarer hurtigt (under 1,5 s)", f"{ms} ms", 5))
    if size is not None:
        add(Check("size", size <= 2_000_000, "low", "HTML under 2 MB", f"{round(size / 1024)} KB", 2))
    if url.startswith("https://"):
        add(Check("hsts", "strict-transport-security" in h, "low", "HSTS-sikkerhedsheader",
                  "" if "strict-transport-security" in h else "Serveren sender ikke Strict-Transport-Security.", 1))

    total = sum(x.weight for x in c)
    score = round(100 * sum(x.weight for x in c if x.ok) / total) if total else 0
    facts = {"title": title, "description": desc, "words": words, "images": len(p.images), "h1": h1[:3],
             "internal_links": internal, "external_links": external, "schema_types": types[:10], "lang": p.lang,
             "status": status, "ms": ms, "bytes": size}
    return Report(url=url, score=score, checks=c, facts=facts)


async def fetch_html(url: str) -> tuple[str, str, dict]:
    """(html, endelig adresse, {status, ms, size, headers}). Kun offentlige adresser; hver omdirigering tjekkes."""
    import httpx

    from app.core.netsafe import assert_public_url
    url = url.strip()
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url
    await assert_public_url(url)
    t0 = time.perf_counter()
    async with httpx.AsyncClient(timeout=20, follow_redirects=False, headers={"User-Agent": UA}) as c:
        for _ in range(5):
            r = await c.get(url)
            if r.is_redirect and "location" in r.headers:
                url = str(r.url.join(r.headers["location"]))
                await assert_public_url(url)
                continue
            break
    ms = round((time.perf_counter() - t0) * 1000)
    body = r.content[:MAX_BYTES]
    ctype = r.headers.get("content-type", "")
    if "html" not in ctype and ctype:
        raise ValueError(f"Adressen er ikke en webside ({ctype.split(';')[0]})")
    html = body.decode(r.encoding or "utf-8", errors="replace")
    return html, url, {"status": r.status_code, "ms": ms, "size": len(r.content), "headers": dict(r.headers)}


async def audit(url: str) -> Report:
    """Henter siden og analyserer den."""
    html, url, info = await fetch_html(url)
    return analyze_html(html, url, **info)
