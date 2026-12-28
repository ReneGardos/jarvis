"""Fælles kildeformat for alle udbydere + normalisering, dubletgenkendelse og grund-pålidelighed. Rene funktioner."""
from __future__ import annotations

import hashlib
import re
from datetime import datetime, timezone
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from app.memory.textsearch import jaccard

CATEGORIES = {
    "web": "Websøgning",
    "knowledge": "Strukturerede vidensbaser",
    "archive": "Historiske arkiver",
    "academic": "Forskning",
    "osint": "OSINT",
    "github": "GitHub",
    "darkweb": "Tor/onion (Ahmia)",
}

# Grund-pålidelighed pr. udbyder (0-1). Justeres af domænet bagefter. Anonyme kilder starter lavt.
BASE_RELIABILITY = {
    "crossref": 0.9, "pubmed": 0.9, "europepmc": 0.88, "doaj": 0.85, "openalex": 0.85, "semanticscholar": 0.85,
    "core": 0.75, "arxiv": 0.7, "zenodo": 0.6,
    "nvd": 0.95, "cisa_kev": 0.95, "cisa_advisories": 0.95, "mitre_attack": 0.9,
    "wikidata": 0.75, "wikipedia": 0.7, "osm": 0.8, "cvr": 0.9, "datagov": 0.85, "eudata": 0.85, "ted": 0.95,
    "wayback": 0.7, "internet_archive": 0.45, "commoncrawl": 0.5,
    "github": 0.6, "github_code": 0.55,
    "gdelt": 0.5, "rss": 0.5, "web": 0.5, "marginalia": 0.4, "wiby": 0.35,
    "ahmia": 0.15,
}
PRIMARY_PROVIDERS = {"crossref", "pubmed", "europepmc", "doaj", "nvd", "cisa_kev", "cisa_advisories", "mitre_attack", "cvr",
                     "datagov", "eudata", "ted"}
_TRACKING = re.compile(r"^(utm_|fbclid|gclid|mc_|ref$|ref_src|igshid)")


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def make(provider: str, category: str, *, title: str, url: str = "", snippet: str = "", published: str = "",
         source_name: str = "", kind: str = "page", authors: list[str] | None = None, doi: str = "",
         meta: dict | None = None) -> dict:
    """Ét resultat i fælles format. Alle udbydere returnerer dette."""
    return {
        "title": clean(title)[:300] or url[:300],
        "url": (url or "").strip()[:1000],
        "snippet": clean(snippet)[:1200],
        "published": norm_date(published),
        "retrieved_at": now_iso(),
        "provider": provider,
        "source_name": source_name or provider,
        "category": category,
        "kind": kind,
        "authors": [clean(a)[:120] for a in (authors or []) if a][:12],
        "doi": (doi or "").lower().removeprefix("https://doi.org/")[:200],
        "meta": meta or {},
        "also_found_in": [],
    }


def norm_date(v) -> str:
    """Alle kilders datoer → ÅÅÅÅ[-MM[-DD]] (RSS: "Fri, 18 Dec 26 12:00:00 +0000", CVR: "28/11 - 1931"). Ukendt form beholdes."""
    s = str(v or "").strip()
    m = re.match(r"\d{4}(-\d{2}){0,2}", s)
    if m:
        return m.group(0)
    m = re.match(r"(\d{1,2})/(\d{1,2})\s*-\s*(\d{4})$", s)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    if re.match(r"([A-Za-z]{3},\s*)?\d{1,2} [A-Za-z]{3}", s):
        from email.utils import parsedate_to_datetime
        try:
            return parsedate_to_datetime(s).date().isoformat()
        except (TypeError, ValueError):
            pass
    return s[:40]


def clean(t: str) -> str:
    import html
    t = re.sub(r"<[^>]+>", " ", str(t or ""))
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def domain(url: str) -> str:
    try:
        h = (urlparse(url).hostname or "").lower()
    except ValueError:
        return ""
    return h.removeprefix("www.")


def normalize_url(url: str) -> str:
    """Samme side → samme nøgle: uden skema, www, sporings-parametre, fragment og afsluttende /."""
    if not url:
        return ""
    try:
        u = urlparse(url.strip())
    except ValueError:
        return url.strip().lower()
    q = urlencode(sorted((k, v) for k, v in parse_qsl(u.query, keep_blank_values=True) if not _TRACKING.match(k.lower())))
    path = re.sub(r"/+$", "", u.path) or ""
    return urlunparse(("", (u.hostname or "").lower().removeprefix("www."), path, "", q, "")).lstrip("/")


def key_of(r: dict) -> str:
    """Stabil nøgle til dubletter og vidensbasen: DOI > normaliseret URL > titel."""
    base = ("doi:" + r["doi"]) if r.get("doi") else (normalize_url(r.get("url", "")) or "title:" + clean(r.get("title", "")).lower())
    return hashlib.sha256(base.encode()).hexdigest()


def reliability(r: dict) -> float:
    base = BASE_RELIABILITY.get(r["provider"], 0.45)
    d = domain(r.get("url", ""))
    if r["provider"] in ("web", "marginalia", "wiby", "gdelt", "rss"):
        if d.endswith((".gov", ".gov.uk", ".europa.eu", ".mil")) or d.endswith(".dk") and any(x in d for x in ("ft.dk", "retsinformation", "virk.dk", "sst.dk", "dst.dk", "borger.dk")):
            base = max(base, 0.85)
        elif d.endswith((".edu", ".ac.uk")) or "wikipedia.org" in d:
            base = max(base, 0.7)
        elif any(x in d for x in ("reuters.com", "apnews.com", "bbc.", "dr.dk", "nature.com", "science.org")):
            base = max(base, 0.75)
    if r.get("kind") == "ai_summary":
        base = 0.2
    if d.endswith(".onion"):
        base = min(base, 0.15)
    return round(base, 2)


def dedupe(results: list[dict], title_threshold: float = 0.9) -> list[dict]:
    """Fletter dubletter (samme DOI/URL, eller næsten samme titel). Den mest pålidelige beholdes;
    de andre udbydere noteres i also_found_in. Det er SAMME dokument i flere registre – altså ikke en uafhængig bekræftelse."""
    out: list[dict] = []
    by_key: dict[str, dict] = {}
    for r in results:
        r.setdefault("reliability", reliability(r))
        k = key_of(r)
        hit = by_key.get(k)
        if hit is None and r.get("title") and len(r["title"]) > 25:
            for o in out:
                if jaccard(o["title"], r["title"]) >= title_threshold:
                    hit = o
                    break
        if hit is None:
            r["key"] = k
            by_key[k] = r
            out.append(r)
            continue
        keep, drop = (hit, r) if hit["reliability"] >= r["reliability"] else (r, hit)
        if keep is r:  # den nye er bedre: erstat på samme plads
            out[out.index(hit)] = r
            r["key"] = hit.get("key", k)
            by_key[r["key"]] = by_key[k] = r
        else:
            by_key.setdefault(k, keep)
        seen = {x["provider"] for x in keep["also_found_in"]} | {keep["provider"]}
        for x in [{"provider": drop["provider"], "url": drop.get("url", "")}] + drop.get("also_found_in", []):
            if x["provider"] not in seen:
                keep["also_found_in"].append(x)
                seen.add(x["provider"])
        for f in ("snippet", "published", "doi"):
            if not keep.get(f) and drop.get(f):
                keep[f] = drop[f]
    return out
