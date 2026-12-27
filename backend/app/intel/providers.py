"""Datakilderne bag Intelligence Engine. Hver udbyder = en lille hentefunktion + en ren parser (testes med eksempeldata).

Kun offentlige, dokumenterede API'er eller grænseflader, der tillader automatiseret adgang. Ingen omgåelse af login,
betalingsmure eller adgangskontrol. Nøgler hentes fra Konto → Nøgler (krypteret i databasen) eller miljøvariabler –
aldrig fra frontend.
"""
from __future__ import annotations

import asyncio
import re
import time
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Awaitable, Callable
from urllib.parse import quote, urlparse

from app.intel.sources import clean, make

CONTACT = "jarvis-intel@users.noreply.github.com"   # høflig identifikation over for åbne API'er (OpenAlex/Crossref "polite pool")
UA = f"JarvisIntel/1.0 (+https://github.com/ReneGardos/jarvis; mailto:{CONTACT})"
MAX_BODY = 6_000_000


@dataclass
class Ctx:
    client: object                                   # httpx.AsyncClient
    keys: dict[str, str] = field(default_factory=dict)
    lang: str = "da"
    feeds: list[str] = field(default_factory=list)  # brugerens RSS-feeds
    db: object = None
    en: str = ""                                    # engelsk udgave af søgeordene (til kilder med begge sprog)


@dataclass
class Provider:
    id: str
    name: str
    category: str
    fn: Callable[[Ctx, str, int], Awaitable[list[dict]]] | None
    key: str = ""                 # navnet på nøglen (Konto → Nøgler), tom = ingen nøgle
    key_required: bool = False
    paid: bool = False
    note: str = ""
    needs: str = ""               # "url" = kun når forespørgslen indeholder et domæne/URL; "explicit" = kun når valgt


# ---------------------------------------------------------------- sundhed (pr. serverinstans)
HEALTH: dict[str, dict] = {}


def note_headers(pid: str, headers) -> None:
    h = HEALTH.setdefault(pid, {"calls": 0, "errors": 0})
    for k in ("x-ratelimit-remaining", "x-rate-limit-remaining", "ratelimit-remaining"):
        if k in headers:
            h["rate_remaining"] = headers[k]
    for k in ("x-ratelimit-limit", "x-rate-limit-limit", "ratelimit-limit"):
        if k in headers:
            h["rate_limit"] = headers[k]


def record(pid: str, ok: bool, ms: int, err: str = "") -> None:
    h = HEALTH.setdefault(pid, {"calls": 0, "errors": 0})
    h["calls"] += 1
    h["last_ms"] = ms
    h["last_at"] = int(time.time())
    if ok:
        h["last_ok"] = h["last_at"]
        h.pop("last_error", None)
    else:
        h["errors"] += 1
        h["last_error"] = err[:200]


async def _get(ctx: Ctx, pid: str, url: str, *, params=None, headers=None, as_text=False):
    hdr = {"User-Agent": UA, "Accept": "application/json" if not as_text else "*/*", **(headers or {})}
    for attempt in range(2):
        r = await ctx.client.get(url, params=params, headers=hdr, follow_redirects=True)
        note_headers(pid, r.headers)
        if attempt or r.status_code not in (429, 502, 503):
            break
        await asyncio.sleep(retry_delay(pid, r.headers))        # delte gratis lofter: ét høfligt forsøg mere
    if r.status_code == 429:
        raise RuntimeError("rate limit (429) – prøv igen senere")
    r.raise_for_status()
    if len(r.content) > MAX_BODY:
        raise ValueError("svaret er for stort")
    return r.text if as_text else r.json()


def retry_delay(pid: str, headers) -> float:
    """Ventetid før det ene ekstra forsøg. GDELT tillader ét kald pr. 5 sekunder. Ren funktion."""
    try:
        wait = float(headers.get("retry-after") or 0)
    except (TypeError, ValueError):
        wait = 0.0
    return min(6.0, wait or (5.5 if pid == "gdelt" else 1.5))


def find_domain(q: str) -> str:
    """Første URL/domæne i forespørgslen (til arkiv-opslag). Ren funktion."""
    m = re.search(r"https?://[^\s]+", q)
    if m:
        return m.group(0).rstrip(".,)")
    m = re.search(r"\b((?:[a-z0-9-]+\.)+(?:[a-z]{2,24}))(/[^\s]*)?\b", q.lower())
    if m and not m.group(1).endswith((".js", ".py", ".md")):
        return m.group(0)
    return ""


# ================================================================ A. Generel websøgning
async def web(ctx: Ctx, q: str, limit: int) -> list[dict]:
    """Jarvis' eksisterende websøgning: SearXNG → Brave (nøgle) → Groq-browsersøgning → DuckDuckGo."""
    from app.tools import web as W
    rows = await W.search(q, limit=limit, lang=ctx.lang, key=ctx.keys.get("groq_api_key") or None)
    # Et svar uden adresse er en AI-sammenfatning, ikke en kilde – det mærkes, så det aldrig kan tælle som bevis
    return [make("web", "web", title=x.get("title", ""), url=x.get("url", ""), snippet=x.get("snippet", ""),
                 source_name=x.get("engine", "web") if x.get("url") else "AI-sammenfatning (ikke en kilde)",
                 kind="page" if x.get("url") else "ai_summary") for x in rows if x.get("url") or x.get("snippet")]


def parse_brave(j: dict) -> list[dict]:
    return [make("brave", "web", title=x.get("title", ""), url=x.get("url", ""), snippet=x.get("description", ""),
                 published=x.get("page_age", ""), source_name="Brave Search") for x in (j.get("web") or {}).get("results", [])]


async def brave(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "brave", "https://api.search.brave.com/res/v1/web/search", params={"q": q, "count": min(limit, 20)},
                   headers={"X-Subscription-Token": ctx.keys["brave_api_key"]})
    return parse_brave(j)[:limit]


def parse_wikipedia(j: dict, lang: str) -> list[dict]:
    return [make("wikipedia", "knowledge", title=p.get("title", ""), url=f"https://{lang}.wikipedia.org/wiki/{quote(p.get('key') or p.get('title', ''))}",
                 snippet=p.get("excerpt") or p.get("description") or "", source_name=f"Wikipedia ({lang})", kind="encyclopedia")
            for p in j.get("pages", [])]


async def wikipedia(ctx: Ctx, q: str, limit: int) -> list[dict]:
    out: list[dict] = []
    for lang in dict.fromkeys([ctx.lang, "en"]):
        term = ctx.en if lang == "en" and ctx.en else q
        j = await _get(ctx, "wikipedia", f"https://{lang}.wikipedia.org/w/rest.php/v1/search/page", params={"q": term[:300], "limit": min(limit, 10)})
        out += parse_wikipedia(j, lang)[: max(2, limit // 2 + 1)]      # begge sprog: den engelske artikel er ofte den fyldigste
    return out[:limit + 2]


def parse_wikidata(j: dict) -> list[dict]:
    return [make("wikidata", "knowledge", title=f"{x.get('label', '')} ({x.get('id')})", url=x.get("concepturi") or f"https://www.wikidata.org/wiki/{x.get('id')}",
                 snippet=x.get("description", ""), source_name="Wikidata", kind="entity", meta={"qid": x.get("id")})
            for x in j.get("search", [])]


async def wikidata(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "wikidata", "https://www.wikidata.org/w/api.php",
                   params={"action": "wbsearchentities", "search": q[:200], "language": ctx.lang if ctx.lang in ("da", "en") else "en",
                           "uselang": ctx.lang, "format": "json", "limit": min(limit, 10)})
    return parse_wikidata(j)[:limit]


SPARQL_FACTS = """SELECT ?p ?pLabel ?o ?oLabel WHERE {
  VALUES ?p { wdt:P31 wdt:P279 wdt:P17 wdt:P159 wdt:P112 wdt:P169 wdt:P178 wdt:P176 wdt:P277 wdt:P275 wdt:P856 wdt:P571 }
  wd:%s ?p ?o .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "%s,en". }
} LIMIT 40"""
PROP_REL = {"P31": "er_en", "P279": "underklasse_af", "P17": "land", "P159": "hovedsæde", "P112": "grundlagt_af", "P169": "direktør",
            "P178": "udvikler", "P176": "producent", "P277": "programmeringssprog", "P275": "licens", "P856": "hjemmeside", "P571": "oprettet"}


def parse_sparql(j: dict) -> list[dict]:
    out = []
    for b in (j.get("results") or {}).get("bindings", []):
        pid = b.get("p", {}).get("value", "").rsplit("/", 1)[-1]
        val = b.get("oLabel", {}).get("value") or b.get("o", {}).get("value", "")
        if pid in PROP_REL and val:
            out.append({"relation": PROP_REL[pid], "value": val, "uri": b.get("o", {}).get("value", "")})
    return out


async def wikidata_facts(ctx: Ctx, qid: str) -> list[dict]:
    """Wikidata SPARQL: bekræftede fakta om én entitet (bruges til vidensgrafen)."""
    if not re.fullmatch(r"Q\d{1,12}", qid or ""):
        return []
    j = await _get(ctx, "wikidata_sparql", "https://query.wikidata.org/sparql",
                   params={"query": SPARQL_FACTS % (qid, ctx.lang), "format": "json"}, headers={"Accept": "application/sparql-results+json"})
    return parse_sparql(j)


def parse_marginalia(j: dict) -> list[dict]:
    return [make("marginalia", "web", title=x.get("title", ""), url=x.get("url", ""), snippet=x.get("description", ""), source_name="Marginalia Search")
            for x in j.get("results", [])]


async def marginalia(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "marginalia", "https://api2.marginalia-search.com/search", params={"query": q[:200], "count": min(limit, 20)},
                   headers={"API-Key": ctx.keys.get("marginalia_api_key") or "public"})
    return parse_marginalia(j)[:limit]


def parse_wiby(j) -> list[dict]:
    rows = j if isinstance(j, list) else j.get("results", [])
    return [make("wiby", "web", title=x.get("Title", ""), url=x.get("URL", ""), snippet=x.get("Snippet", ""), source_name="Wiby") for x in rows]


async def wiby(ctx: Ctx, q: str, limit: int) -> list[dict]:
    return parse_wiby(await _get(ctx, "wiby", "https://wiby.me/json/", params={"q": q[:200]}))[:limit]


# ================================================================ B. Arkiver og dybe web-kilder
def parse_internet_archive(j: dict) -> list[dict]:
    out = []
    for d in (j.get("response") or {}).get("docs", []):
        desc = d.get("description", "")
        if isinstance(desc, list):
            desc = " ".join(map(str, desc))
        out.append(make("internet_archive", "archive", title=d.get("title", d.get("identifier", "")), url=f"https://archive.org/details/{d.get('identifier')}",
                        snippet=desc, published=str(d.get("date", "")), source_name="Internet Archive", kind=d.get("mediatype", "item")))
    return out


async def internet_archive(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "internet_archive", "https://archive.org/advancedsearch.php",
                   params={"q": q[:300], "fl[]": ["identifier", "title", "description", "date", "mediatype"], "rows": min(limit, 25), "output": "json"})
    return parse_internet_archive(j)[:limit]


def parse_cdx(rows: list, src: str) -> list[dict]:
    """Wayback CDX (output=json): første række er overskrifter."""
    if not rows or len(rows) < 2:
        return []
    head = rows[0]
    out = []
    for r in rows[1:]:
        d = dict(zip(head, r))
        ts = d.get("timestamp", "")
        pub = f"{ts[:4]}-{ts[4:6]}-{ts[6:8]}" if len(ts) >= 8 else ""
        out.append(make("wayback", "archive", title=f"Arkiveret kopi af {d.get('original', src)} ({pub})",
                        url=f"https://web.archive.org/web/{ts}/{d.get('original', src)}", snippet=f"Status {d.get('statuscode', '?')} · {d.get('mimetype', '')}",
                        published=pub, source_name="Wayback Machine", kind="snapshot", meta={"timestamp": ts, "original": d.get("original", src)}))
    return out


async def wayback(ctx: Ctx, q: str, limit: int) -> list[dict]:
    target = find_domain(q)
    if not target:
        return []
    rows = await _get(ctx, "wayback", "https://web.archive.org/cdx/search/cdx",
                      params={"url": target, "output": "json", "limit": str(-min(limit, 15)), "collapse": "digest", "fl": "timestamp,original,statuscode,mimetype"})
    return list(reversed(parse_cdx(rows, target)))[:limit]   # nyeste først


def parse_cc_lines(text: str, index: str) -> list[dict]:
    import json
    out = []
    for line in text.splitlines():
        try:
            d = json.loads(line)
        except ValueError:
            continue
        ts = d.get("timestamp", "")
        out.append(make("commoncrawl", "archive", title=f"Common Crawl: {d.get('url', '')}", url=d.get("url", ""),
                        snippet=f"Crawlet {ts[:8]} · {d.get('mime', '')} · status {d.get('status', '?')} · {index}",
                        published=f"{ts[:4]}-{ts[4:6]}-{ts[6:8]}" if len(ts) >= 8 else "", source_name="Common Crawl", kind="crawl",
                        meta={"index": index, "filename": d.get("filename", "")}))
    return out


async def commoncrawl(ctx: Ctx, q: str, limit: int) -> list[dict]:
    target = find_domain(q)
    if not target:
        return []
    coll = await _get(ctx, "commoncrawl", "https://index.commoncrawl.org/collinfo.json")
    last: Exception | None = None
    for idx in coll[:3]:            # det nyeste indeks er ofte overbelastet lige efter udgivelsen → prøv de to før
        try:
            text = await _get(ctx, "commoncrawl", idx["cdx-api"], params={"url": target, "output": "json", "limit": min(limit, 15)}, as_text=True)
            return parse_cc_lines(text, idx.get("id", ""))[:limit]
        except Exception as e:  # noqa: BLE001
            last = e
    raise last or RuntimeError("intet indeks svarede")


# ================================================================ C. Forskning
def _inverted_abstract(inv: dict | None) -> str:
    if not inv:
        return ""
    pos = sorted((p, w) for w, ps in inv.items() for p in ps)
    return " ".join(w for _, w in pos)[:1200]


def parse_openalex(j: dict) -> list[dict]:
    out = []
    for w in j.get("results", []):
        loc = (w.get("primary_location") or {})
        out.append(make("openalex", "academic", title=w.get("display_name") or w.get("title", ""),
                        url=w.get("doi") or loc.get("landing_page_url") or w.get("id", ""),
                        snippet=_inverted_abstract(w.get("abstract_inverted_index")), published=w.get("publication_date", ""),
                        source_name=((loc.get("source") or {}).get("display_name") or "OpenAlex"), kind=w.get("type", "work"),
                        authors=[(a.get("author") or {}).get("display_name", "") for a in w.get("authorships", [])],
                        doi=w.get("doi") or "", meta={"openalex": w.get("id"), "cited_by": w.get("cited_by_count", 0),
                                                       "open_access": (w.get("open_access") or {}).get("oa_url"),
                                                       "referenced_works": (w.get("referenced_works") or [])[:20]}))
    return out


async def openalex(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "openalex", "https://api.openalex.org/works", params={"search": q[:300], "per-page": min(limit, 25), "mailto": CONTACT})
    return parse_openalex(j)[:limit]


async def openalex_works(ctx: Ctx, ids: list[str]) -> list[dict]:
    """Følger referencer: henter de værker, en artikel citerer (bruges af 'Advanced Investigation')."""
    short = [i.rsplit("/", 1)[-1] for i in ids if re.search(r"W\d+$", i)][:25]
    if not short:
        return []
    j = await _get(ctx, "openalex", "https://api.openalex.org/works", params={"filter": "openalex:" + "|".join(short), "per-page": len(short), "mailto": CONTACT})
    return parse_openalex(j)


def parse_crossref(j: dict) -> list[dict]:
    out = []
    for it in (j.get("message") or {}).get("items", []):
        parts = ((it.get("issued") or {}).get("date-parts") or [[None]])[0]
        pub = "-".join(f"{p:02d}" if i else str(p) for i, p in enumerate(parts) if p)
        out.append(make("crossref", "academic", title=" ".join(it.get("title") or [""]), url=it.get("URL", ""),
                        snippet=clean(it.get("abstract", "")), published=pub, source_name=" ".join(it.get("container-title") or ["Crossref"]),
                        kind=it.get("type", "work"), authors=[f"{a.get('given', '')} {a.get('family', '')}".strip() for a in it.get("author", [])],
                        doi=it.get("DOI", ""), meta={"publisher": it.get("publisher", ""), "cited_by": it.get("is-referenced-by-count", 0)}))
    return out


async def crossref(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "crossref", "https://api.crossref.org/works", params={"query.bibliographic": q[:300], "rows": min(limit, 20), "mailto": CONTACT,
                                                                                       "select": "title,DOI,URL,issued,abstract,container-title,type,author,publisher,is-referenced-by-count"})
    return parse_crossref(j)[:limit]


def parse_zenodo(j: dict) -> list[dict]:
    return [make("zenodo", "academic", title=(h.get("metadata") or {}).get("title", ""), url=(h.get("links") or {}).get("self_html") or f"https://zenodo.org/records/{h.get('id')}",
                 snippet=(h.get("metadata") or {}).get("description", ""), published=(h.get("metadata") or {}).get("publication_date", ""),
                 source_name="Zenodo", kind=((h.get("metadata") or {}).get("resource_type") or {}).get("type", "record"),
                 authors=[c.get("name", "") for c in (h.get("metadata") or {}).get("creators", [])], doi=h.get("doi", ""))
            for h in (j.get("hits") or {}).get("hits", [])]


async def zenodo(ctx: Ctx, q: str, limit: int) -> list[dict]:
    return parse_zenodo(await _get(ctx, "zenodo", "https://zenodo.org/api/records", params={"q": q[:300], "size": min(limit, 20)}))[:limit]


def parse_core(j: dict) -> list[dict]:
    return [make("core", "academic", title=x.get("title", ""), url=x.get("downloadUrl") or (x.get("links") or [{}])[0].get("url", "") or f"https://core.ac.uk/works/{x.get('id')}",
                 snippet=x.get("abstract", ""), published=x.get("publishedDate", "") or str(x.get("yearPublished", "")), source_name="CORE",
                 kind="work", authors=[a.get("name", "") for a in x.get("authors", [])], doi=x.get("doi") or "")
            for x in j.get("results", [])]


async def core(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "core", "https://api.core.ac.uk/v3/search/works", params={"q": q[:300], "limit": min(limit, 20)},
                   headers={"Authorization": f"Bearer {ctx.keys['core_api_key']}"})
    return parse_core(j)[:limit]


_ATOM = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}


def parse_arxiv(xml_text: str) -> list[dict]:
    if "<!DOCTYPE" in xml_text[:500] or "<!ENTITY" in xml_text:
        raise ValueError("uventet XML")      # ingen DTD/entiteter (XML-bombe-værn)
    root = ET.fromstring(xml_text)
    out = []
    for e in root.findall("a:entry", _ATOM):
        g = lambda t: (e.findtext(t, default="", namespaces=_ATOM) or "").strip()  # noqa: E731
        aid = g("a:id")
        doi = e.findtext("arxiv:doi", default="", namespaces=_ATOM)
        out.append(make("arxiv", "academic", title=g("a:title"), url=aid, snippet=g("a:summary"), published=g("a:published")[:10],
                        source_name="arXiv (preprint – ikke fagfællebedømt)", kind="preprint",
                        authors=[(a.findtext("a:name", default="", namespaces=_ATOM)) for a in e.findall("a:author", _ATOM)], doi=doi or "",
                        meta={"arxiv_id": aid.rsplit("/", 1)[-1]}))
    return out


async def arxiv(ctx: Ctx, q: str, limit: int) -> list[dict]:
    terms = " AND ".join(f"all:{quote(w)}" for w in re.findall(r"[\w-]+", q)[:8]) or "all:" + quote(q)
    txt = await _get(ctx, "arxiv", f"https://export.arxiv.org/api/query?search_query={terms}&max_results={min(limit, 20)}&sortBy=relevance", as_text=True)
    return parse_arxiv(txt)[:limit]


def parse_pubmed_summary(j: dict) -> list[dict]:
    res = j.get("result") or {}
    out = []
    for uid in res.get("uids", []):
        d = res.get(uid) or {}
        doi = next((a.get("value", "") for a in d.get("articleids", []) if a.get("idtype") == "doi"), "")
        out.append(make("pubmed", "academic", title=d.get("title", ""), url=f"https://pubmed.ncbi.nlm.nih.gov/{uid}/",
                        snippet=f"{d.get('fulljournalname', '')} {d.get('pubdate', '')}".strip(), published=d.get("sortpubdate", "")[:10].replace("/", "-"),
                        source_name=d.get("fulljournalname") or "PubMed", kind="article", authors=[a.get("name", "") for a in d.get("authors", [])], doi=doi,
                        meta={"pmid": uid, "pubtype": d.get("pubtype", [])}))
    return out


def parse_pubmed_abstracts(xml_text: str) -> dict[str, str]:
    """PubMed efetch → {pmid: resumé}. Dokumenttypen fjernes, og egne entiteter afvises (XML-bombe-værn)."""
    if "<!ENTITY" in xml_text:
        raise ValueError("uventet XML")
    root = ET.fromstring(re.sub(r"<!DOCTYPE[^>]*>", "", xml_text, count=1).encode())
    out = {}
    for a in root.iter("PubmedArticle"):
        text = " ".join(((t.get("Label") + ": ") if t.get("Label") else "") + "".join(t.itertext()) for t in a.iter("AbstractText"))
        if text.strip():
            out[a.findtext(".//PMID", "")] = clean(text)[:2500]
    return out


async def pubmed(ctx: Ctx, q: str, limit: int) -> list[dict]:
    base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/"
    extra = {"api_key": ctx.keys["ncbi_api_key"]} if ctx.keys.get("ncbi_api_key") else {}
    s = await _get(ctx, "pubmed", base + "esearch.fcgi", params={"db": "pubmed", "term": q[:300], "retmode": "json", "retmax": min(limit, 20), "sort": "relevance", "tool": "jarvis", "email": CONTACT, **extra})
    ids = (s.get("esearchresult") or {}).get("idlist", [])
    if not ids:
        return []
    j = await _get(ctx, "pubmed", base + "esummary.fcgi", params={"db": "pubmed", "id": ",".join(ids), "retmode": "json", "tool": "jarvis", "email": CONTACT, **extra})
    rows = parse_pubmed_summary(j)[:limit]
    try:        # oversigten har kun titlen – hent selve resuméerne, så der er noget at bygge på
        xml = await _get(ctx, "pubmed", base + "efetch.fcgi", params={"db": "pubmed", "id": ",".join(ids), "retmode": "xml", "tool": "jarvis", "email": CONTACT, **extra}, as_text=True)
        abstracts = parse_pubmed_abstracts(xml)
    except Exception:  # noqa: BLE001 – uden resuméer er titlerne stadig brugbare
        abstracts = {}
    for r in rows:
        r["snippet"] = abstracts.get(r["meta"]["pmid"]) or r["snippet"]
    return rows


def parse_europepmc(j: dict) -> list[dict]:
    return [make("europepmc", "academic", title=x.get("title", ""),
                 url=f"https://europepmc.org/article/{x.get('source', 'MED')}/{x.get('id')}", snippet=x.get("abstractText", "") or x.get("journalTitle", ""),
                 published=x.get("firstPublicationDate", ""), source_name=x.get("journalTitle") or "Europe PMC", kind=x.get("pubType", "article"),
                 authors=[a.strip() for a in (x.get("authorString") or "").split(",") if a.strip()], doi=x.get("doi", ""),
                 meta={"open_access": x.get("isOpenAccess") == "Y", "cited_by": x.get("citedByCount", 0)})
            for x in (j.get("resultList") or {}).get("result", [])]


async def europepmc(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "europepmc", "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
                   params={"query": q[:300], "format": "json", "pageSize": min(limit, 25), "resultType": "core"})
    return parse_europepmc(j)[:limit]


def parse_semanticscholar(j: dict) -> list[dict]:
    out = []
    for p in j.get("data", []):
        ext = p.get("externalIds") or {}
        out.append(make("semanticscholar", "academic", title=p.get("title", ""), url=p.get("url", ""), snippet=p.get("abstract") or (p.get("tldr") or {}).get("text") or "",
                        published=p.get("publicationDate") or str(p.get("year") or ""), source_name=p.get("venue") or "Semantic Scholar", kind="paper",
                        authors=[a.get("name", "") for a in p.get("authors", [])], doi=ext.get("DOI", ""), meta={"cited_by": p.get("citationCount", 0)}))
    return out


async def semanticscholar(ctx: Ctx, q: str, limit: int) -> list[dict]:
    hdr = {"x-api-key": ctx.keys["semantic_scholar_api_key"]} if ctx.keys.get("semantic_scholar_api_key") else {}
    j = await _get(ctx, "semanticscholar", "https://api.semanticscholar.org/graph/v1/paper/search",
                   params={"query": q[:300], "limit": min(limit, 20), "fields": "title,url,year,abstract,authors,externalIds,citationCount,venue,publicationDate"}, headers=hdr)
    return parse_semanticscholar(j)[:limit]


def parse_doaj(j: dict) -> list[dict]:
    out = []
    for x in j.get("results", []):
        b = x.get("bibjson") or {}
        doi = next((i.get("id", "") for i in b.get("identifier", []) if i.get("type") == "doi"), "")
        link = next((li.get("url", "") for li in b.get("link", []) if li.get("url")), "")
        out.append(make("doaj", "academic", title=b.get("title", ""), url=link or (f"https://doi.org/{doi}" if doi else ""), snippet=b.get("abstract", ""),
                        published=str(b.get("year", "")), source_name=(b.get("journal") or {}).get("title") or "DOAJ", kind="article",
                        authors=[a.get("name", "") for a in b.get("author", [])], doi=doi, meta={"open_access": True}))
    return out


async def doaj(ctx: Ctx, q: str, limit: int) -> list[dict]:
    return parse_doaj(await _get(ctx, "doaj", f"https://doaj.org/api/search/articles/{quote(q[:200])}", params={"pageSize": min(limit, 20)}))[:limit]


# ================================================================ D. Tor / onion via Ahmia (kun indeks-metadata)
def parse_ahmia_token(html: str) -> dict:
    """Ahmias søgeformular har et skjult felt, der skal sendes med. Ren funktion."""
    form = re.search(r"<form[^>]*id=\"searchForm\"[^>]*>(.*?)</form>", html, re.S | re.I) or re.search(r"<form[^>]*>(.*?)</form>", html, re.S | re.I)
    if not form:
        return {}
    out = {}
    for m in re.finditer(r"<input[^>]*type=\"hidden\"[^>]*>", form.group(1), re.I):
        n, v = re.search(r'name="([^"]+)"', m.group(0)), re.search(r'value="([^"]*)"', m.group(0))
        if n and v:
            out[n.group(1)] = v.group(1)
    return out


def parse_ahmia(html: str) -> list[dict]:
    from urllib.parse import parse_qs
    out = []
    for li in re.findall(r"<li class=\"result\">(.*?)</li>", html, re.S):
        a = re.search(r"<h4>\s*<a[^>]*href=\"([^\"]+)\"[^>]*>(.*?)</a>", li, re.S)
        if not a:
            continue
        href = a.group(1).replace("&amp;", "&")
        target = (parse_qs(urlparse(href).query).get("redirect_url") or [href])[0]
        cite = re.search(r"<cite>(.*?)</cite>", li, re.S)
        if cite and not target.startswith("http"):
            target = "http://" + clean(cite.group(1))
        desc = re.search(r"<p>(.*?)</p>", li, re.S)
        host = (urlparse(target).hostname or "")
        if not host.endswith(".onion"):
            continue
        out.append(make("ahmia", "darkweb", title=a.group(2), url=target, snippet=desc.group(1) if desc else "",
                        source_name="Ahmia (anonym kilde – ubekræftet)", kind="onion", meta={"onion": True}))
    return out


async def ahmia(ctx: Ctx, q: str, limit: int) -> list[dict]:
    """Søger i Ahmias offentlige, filtrerede indeks over onion-tjenester via clearnet. Selve onion-siderne hentes aldrig herfra."""
    home = await _get(ctx, "ahmia", "https://ahmia.fi/", as_text=True)
    html = await _get(ctx, "ahmia", "https://ahmia.fi/search/", params={"q": q[:200], **parse_ahmia_token(home)}, as_text=True)
    return parse_ahmia(html)[:limit]


# ================================================================ E. OSINT
def parse_gdelt(j: dict) -> list[dict]:
    out = []
    for a in j.get("articles", []):
        sd = a.get("seendate", "")
        out.append(make("gdelt", "osint", title=a.get("title", ""), url=a.get("url", ""), snippet=f"{a.get('domain', '')} · {a.get('sourcecountry', '')} · {a.get('language', '')}",
                        published=f"{sd[:4]}-{sd[4:6]}-{sd[6:8]}" if len(sd) >= 8 else "", source_name=a.get("domain") or "GDELT", kind="news"))
    return out


async def gdelt(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "gdelt", "https://api.gdeltproject.org/api/v2/doc/doc",
                   params={"query": q[:250], "mode": "artlist", "format": "json", "maxrecords": min(limit, 50), "sort": "hybridrel"})
    return parse_gdelt(j)[:limit]


def parse_nvd(j: dict) -> list[dict]:
    out = []
    for v in j.get("vulnerabilities", []):
        c = v.get("cve") or {}
        desc = next((d.get("value", "") for d in c.get("descriptions", []) if d.get("lang") == "en"), "")
        metrics = c.get("metrics") or {}
        score = ""
        for k in ("cvssMetricV40", "cvssMetricV31", "cvssMetricV30", "cvssMetricV2"):
            if metrics.get(k):
                cd = metrics[k][0].get("cvssData", {})
                score = f"CVSS {cd.get('baseScore')} {cd.get('baseSeverity', metrics[k][0].get('baseSeverity', ''))}".strip()
                break
        cpes = []
        for cfg in c.get("configurations", []):
            for n in cfg.get("nodes", []):
                for m in n.get("cpeMatch", []):
                    p = m.get("criteria", "").split(":")
                    if len(p) > 5:
                        cpes.append(f"{p[3]}:{p[4]}")
        out.append(make("nvd", "osint", title=f"{c.get('id')} {score}".strip(), url=f"https://nvd.nist.gov/vuln/detail/{c.get('id')}", snippet=desc,
                        published=(c.get("published") or "")[:10], source_name="NIST NVD", kind="cve",
                        meta={"cve": c.get("id"), "score": score, "products": sorted(set(cpes))[:10], "status": c.get("vulnStatus", "")}))
    return out


async def nvd(ctx: Ctx, q: str, limit: int) -> list[dict]:
    cve = re.search(r"CVE-\d{4}-\d{4,7}", q, re.I)
    params = {"cveId": cve.group(0).upper()} if cve else {"keywordSearch": q[:200], "resultsPerPage": min(limit, 20)}
    hdr = {"apiKey": ctx.keys["nvd_api_key"]} if ctx.keys.get("nvd_api_key") else {}
    return parse_nvd(await _get(ctx, "nvd", "https://services.nvd.nist.gov/rest/json/cves/2.0", params=params, headers=hdr))[:limit]


def match_terms(q: str, *texts: str) -> int:
    from app.memory.textsearch import tokens
    words = set(tokens(q))
    hay = " ".join(texts).lower()
    return sum(1 for w in words if w in hay)


def parse_kev(j: dict, q: str) -> list[dict]:
    cve = re.search(r"CVE-\d{4}-\d{4,7}", q, re.I)
    rows = []
    for v in j.get("vulnerabilities", []):
        if cve:
            score = 99 if v.get("cveID", "").upper() == cve.group(0).upper() else 0
        else:
            score = match_terms(q, v.get("vendorProject", ""), v.get("product", ""), v.get("vulnerabilityName", ""), v.get("shortDescription", ""))
        if score:
            rows.append((score, v.get("dateAdded", ""), v))
    rows.sort(key=lambda t: (t[0], t[1]), reverse=True)
    return [make("cisa_kev", "osint", title=f"{v.get('cveID')}: {v.get('vulnerabilityName', '')}", url=f"https://nvd.nist.gov/vuln/detail/{v.get('cveID')}",
                 snippet=f"{v.get('shortDescription', '')} Påkrævet handling: {v.get('requiredAction', '')} (frist {v.get('dueDate', '')}). "
                         f"Kendt brug i ransomware: {v.get('knownRansomwareCampaignUse', 'Unknown')}.",
                 published=v.get("dateAdded", ""), source_name="CISA Known Exploited Vulnerabilities", kind="cve",
                 meta={"cve": v.get("cveID"), "products": [f"{v.get('vendorProject', '')}:{v.get('product', '')}".lower()], "actively_exploited": True})
            for _, _, v in rows]


async def cisa_kev(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "cisa_kev", "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json")
    return parse_kev(j, q)[:limit]


def parse_rss(xml_text: str, provider: str = "rss", category: str = "osint", source: str = "") -> list[dict]:
    if "<!ENTITY" in xml_text:
        raise ValueError("uventet XML")
    root = ET.fromstring(xml_text.encode() if isinstance(xml_text, str) else xml_text)
    out = []
    items = root.findall(".//item") or root.findall(".//{http://www.w3.org/2005/Atom}entry")
    for it in items:
        def t(*names):
            for n in names:
                v = it.findtext(n) or it.findtext("{http://www.w3.org/2005/Atom}" + n)
                if v:
                    return v
            return ""
        link = t("link")
        if not link:
            el = it.find("{http://www.w3.org/2005/Atom}link")
            link = el.get("href", "") if el is not None else ""
        out.append(make(provider, category, title=t("title"), url=link.strip(), snippet=t("description", "summary"), published=t("pubDate", "updated", "published"),
                        source_name=source or provider, kind="feed_item"))
    return out


async def cisa_advisories(ctx: Ctx, q: str, limit: int) -> list[dict]:
    txt = await _get(ctx, "cisa_advisories", "https://www.cisa.gov/cybersecurity-advisories/all.xml", as_text=True)
    rows = parse_rss(txt, "cisa_advisories", "osint", "CISA Cybersecurity Advisories")
    scored = sorted(((match_terms(q, r["title"], r["snippet"]), r) for r in rows), key=lambda t: t[0], reverse=True)
    return [r for s, r in scored if s][:limit]


async def rss(ctx: Ctx, q: str, limit: int) -> list[dict]:
    from app.intel.safety import fetch_original
    out: list[dict] = []
    for f in ctx.feeds[:10]:
        try:
            doc = await fetch_original(f, max_chars=400000)
            rows = parse_rss(doc["text"], "rss", "osint", urlparse(f).hostname or "RSS")
            out += [r for r in rows if match_terms(q, r["title"], r["snippet"])]
        except Exception as e:  # noqa: BLE001
            record("rss", False, 0, f"{f}: {e}")
    return out[:limit]


async def mitre_attack(ctx: Ctx, q: str, limit: int) -> list[dict]:
    """MITRE ATT&CK: teknik-ID'er (T1059, T1059.001) slås op direkte på attack.mitre.org; ellers søges der på sitet."""
    ids = re.findall(r"\bT\d{4}(?:\.\d{3})?\b", q.upper())
    out = []
    for tid in ids[:5]:
        url = f"https://attack.mitre.org/techniques/{tid.replace('.', '/')}/"
        try:
            from app.intel.safety import fetch_original
            doc = await fetch_original(url, max_chars=2500)
            out.append(make("mitre_attack", "osint", title=doc["title"] or tid, url=url, snippet=doc["text"][:900], source_name="MITRE ATT&CK", kind="technique", meta={"technique": tid}))
        except Exception as e:  # noqa: BLE001
            record("mitre_attack", False, 0, str(e))
    if not ids:
        from app.tools import web as W
        rows = await W.search(f"site:attack.mitre.org {q}", limit=limit, lang="en", key=ctx.keys.get("groq_api_key") or None)
        out += [make("mitre_attack", "osint", title=x.get("title", ""), url=x["url"], snippet=x.get("snippet", ""), source_name="MITRE ATT&CK", kind="technique")
                for x in rows if "attack.mitre.org" in (x.get("url") or "")]
    return out[:limit]


def parse_nominatim(rows: list) -> list[dict]:
    return [make("osm", "osint", title=x.get("display_name", ""), url=f"https://www.openstreetmap.org/{x.get('osm_type')}/{x.get('osm_id')}",
                 snippet=f"{x.get('category', x.get('class', ''))}/{x.get('type', '')} · lat {x.get('lat')} lon {x.get('lon')}", source_name="OpenStreetMap",
                 kind="place", meta={"lat": x.get("lat"), "lon": x.get("lon")}) for x in rows]


async def osm(ctx: Ctx, q: str, limit: int) -> list[dict]:
    rows = await _get(ctx, "osm", "https://nominatim.openstreetmap.org/search", params={"q": q[:200], "format": "jsonv2", "limit": min(limit, 10), "accept-language": ctx.lang})
    return parse_nominatim(rows)[:limit]


def parse_cvr(d: dict) -> list[dict]:
    if not d or d.get("error"):
        return []
    addr = ", ".join(x for x in [d.get("address", ""), f"{d.get('zipcode', '')} {d.get('city', '')}".strip()] if x)
    return [make("cvr", "osint", title=f"{d.get('name')} (CVR {d.get('vat')})", url=f"https://datacvr.virk.dk/enhed/virksomhed/{d.get('vat')}",
                 snippet=f"{d.get('companydesc', '')} · {d.get('industrydesc', '')} · {addr} · start {d.get('startdate', '')}" + (f" · ophørt {d['enddate']}" if d.get("enddate") else ""),
                 published=d.get("startdate", ""), source_name="CVR (Det Centrale Virksomhedsregister)", kind="company",
                 meta={"cvr": d.get("vat"), "owners": [o.get("name") for o in d.get("owners") or [] if o.get("name")]})]


async def cvr(ctx: Ctx, q: str, limit: int) -> list[dict]:
    """Offentligt dansk virksomhedsregister (cvrapi.dk). Kun virksomhedsdata – ingen opslag på privatpersoner."""
    num = re.search(r"\b\d{8}\b", q)
    params = {"vat": num.group(0)} if num else {"search": q[:120]}
    return parse_cvr(await _get(ctx, "cvr", "https://cvrapi.dk/api", params={**params, "country": "dk"}))[:limit]


def parse_datagov(j: dict) -> list[dict]:
    """data.gov's nye katalog (2026): /search?_format=json. Felterne læses tolerant."""
    out = []
    for p in j.get("results") or []:
        d = p.get("dcat") if isinstance(p.get("dcat"), dict) else {}
        org = p.get("organization")
        out.append(make("datagov", "osint", title=p.get("title") or d.get("title", ""),
                        url=f"https://catalog.data.gov/dataset/{p['slug']}" if p.get("slug") else p.get("url") or d.get("landingPage", ""),
                        snippet=p.get("description") or p.get("notes") or d.get("description", ""), published=str(p.get("modified") or d.get("modified") or ""),
                        source_name=(org.get("name") or org.get("title") if isinstance(org, dict) else org) or "data.gov", kind="dataset"))
    return out


async def datagov(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "datagov", "https://catalog.data.gov/search", params={"q": q[:200], "per_page": min(limit, 20), "_format": "json"})
    return parse_datagov(j)[:limit]


def parse_eudata(j: dict, lang: str) -> list[dict]:
    out = []
    for d in (j.get("result") or {}).get("results", []):
        pick = lambda v: (v.get(lang) or v.get("en") or next(iter(v.values()), "")) if isinstance(v, dict) else (v or "")  # noqa: E731
        out.append(make("eudata", "osint", title=pick(d.get("title")), url=f"https://data.europa.eu/data/datasets/{d.get('id')}", snippet=pick(d.get("description")),
                        published=(d.get("modified") or d.get("issued") or "")[:10], source_name=((d.get("catalog") or {}).get("title") and pick((d.get("catalog") or {}).get("title"))) or "data.europa.eu",
                        kind="dataset"))
    return out


async def eudata(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "eudata", "https://data.europa.eu/api/hub/search/search", params={"q": q[:200], "filter": "dataset", "limit": min(limit, 20)})
    return parse_eudata(j, ctx.lang)[:limit]


# Lande i offentlige udbud (ISO 3166 alfa-3). Uden et land i spørgsmålet søges der i Danmark.
_TED_LANDE = {"DEU": r"tyskland|germany", "SWE": r"sverige|sweden", "NOR": r"norge|norway", "FIN": r"finland", "NLD": r"holland|nederland|netherlands",
              "FRA": r"frankrig|france", "ESP": r"spanien|spain", "ITA": r"italien|italy", "POL": r"polen|poland"}
_TED_STOP = re.compile(r"\b(offentlige?|udbud|licitation(?:er)?|tenders?|procurement|public|indkøb|åbne|aktuelle|danmark|danske?|denmark|inden|indenfor|i)\b", re.I)


def ted_query(q: str) -> str:
    """Emneord → TED's ekspertsøgning. Kun bogstaver og tal slipper igennem, så ord ikke kan blive til operatorer. Ren funktion."""
    lande = [k for k, rx in _TED_LANDE.items() if re.search(rf"\b({rx})\b", q, re.I)]
    rest = _TED_STOP.sub(" ", q)
    for rx in _TED_LANDE.values():
        rest = re.sub(rf"\b({rx})\b", " ", rest, flags=re.I)
    ord_ = [w for w in re.findall(r"[^\W_]+", rest) if len(w) > 2 and w.upper() not in ("AND", "OR", "NOT", "IN", "SORT", "BY")][:4]
    alt = re.search(r"\b(eu|europa|europe)\b", q, re.I)
    dele = ([f"FT~({' '.join(ord_)})"] if ord_ else []) + ([] if alt and not lande else [f"buyer-country IN ({' '.join(lande or ['DNK'])})"])
    # Kun udbud, man kan byde på. scope=ACTIVE rummer også afgørelser (can-*) og kontraktændringer
    return " AND ".join([*dele, "notice-type IN (cn-standard cn-social cn-desg)"]) + " SORT BY publication-date DESC"


def _ted_tekst(v, lang: str) -> str:
    """TED svarer med tekst pr. sprog (dan, eng …), lister eller ren tekst."""
    if isinstance(v, dict):
        v = v.get({"da": "dan", "en": "eng"}.get(lang, "dan")) or v.get("dan") or v.get("eng") or next(iter(v.values()), "")
    if isinstance(v, list):
        v = next((x for x in v if x), "")
    return _ted_tekst(v, lang) if isinstance(v, (dict, list)) else str(v or "")


def parse_ted(j: dict, lang: str = "da") -> list[dict]:
    out = []
    for n in j.get("notices") or []:
        nr = _ted_tekst(n.get("publication-number"), lang)
        if not re.fullmatch(r"\d{1,8}-\d{4}", nr) or not (_ted_tekst(n.get("notice-type"), lang) or "cn-").startswith("cn-"):
            continue
        frist, koeber = _ted_tekst(n.get("deadline-receipt-request"), lang)[:10], _ted_tekst(n.get("buyer-name"), lang)
        out.append(make("ted", "osint", title=_ted_tekst(n.get("notice-title"), lang) or f"Udbud {nr}", url=f"https://ted.europa.eu/{'da' if lang == 'da' else 'en'}/notice/-/detail/{nr}",
                        snippet=". ".join(x for x in (f"Køber: {koeber}" if koeber else "", f"Frist for tilbud: {frist}" if frist else "Fristen står i udbuddet", f"TED-nummer {nr}") if x),
                        published=_ted_tekst(n.get("publication-date"), lang)[:10], source_name="TED (EU's udbudsdatabase)", kind="tender",
                        meta={"buyer": koeber, "deadline": frist, "number": nr}))
    return out


async def ted(ctx: Ctx, q: str, limit: int) -> list[dict]:
    """Åbne offentlige udbud over EU's tærskelværdier (api.ted.europa.eu, gratis og uden nøgle). Mindre udbud står kun på udbud.dk."""
    body = {"query": ted_query(q), "fields": ["publication-number", "publication-date", "notice-title", "buyer-name", "deadline-receipt-request", "notice-type"],
            "limit": min(limit, 25), "page": 1, "scope": "ACTIVE", "paginationMode": "PAGE_NUMBER"}
    r = await ctx.client.post("https://api.ted.europa.eu/v3/notices/search", json=body, headers={"User-Agent": UA, "Accept": "application/json"})
    note_headers("ted", r.headers)
    if r.status_code == 429:
        raise RuntimeError("rate limit (429) – prøv igen senere")
    r.raise_for_status()
    if len(r.content) > MAX_BODY:
        raise ValueError("svaret er for stort")
    return parse_ted(r.json(), ctx.lang)[:limit]


# ================================================================ F. GitHub
def _gh_headers(ctx: Ctx) -> dict:
    h = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if ctx.keys.get("github_token"):
        h["Authorization"] = f"Bearer {ctx.keys['github_token']}"
    return h


def parse_github_repos(j: dict) -> list[dict]:
    return [make("github", "github", title=r.get("full_name", ""), url=r.get("html_url", ""), snippet=r.get("description") or "",
                 published=(r.get("pushed_at") or "")[:10], source_name="GitHub", kind="repository", authors=[(r.get("owner") or {}).get("login", "")],
                 meta={"stars": r.get("stargazers_count", 0), "language": r.get("language"), "license": (r.get("license") or {}).get("spdx_id"),
                       "topics": r.get("topics", [])[:10], "archived": r.get("archived", False), "full_name": r.get("full_name"), "forks": r.get("forks_count", 0)})
            for r in j.get("items", [])]


async def github(ctx: Ctx, q: str, limit: int) -> list[dict]:
    clean_q = re.sub(r"\b(github|repo(sitory|s)?|open[- ]source|find|search|søg|newest|nyeste|seneste)\b", " ", q, flags=re.I).strip() or q
    j = await _get(ctx, "github", "https://api.github.com/search/repositories", params={"q": clean_q[:250], "per_page": min(limit, 30)},
                   headers=_gh_headers(ctx))
    return parse_github_repos(j)[:limit]


def parse_github_code(j: dict) -> list[dict]:
    return [make("github_code", "github", title=f"{(x.get('repository') or {}).get('full_name', '')}: {x.get('path', '')}", url=x.get("html_url", ""),
                 snippet=" … ".join(m.get("fragment", "") for m in x.get("text_matches", [])[:2]), source_name="GitHub kodesøgning", kind="code",
                 meta={"repo": (x.get("repository") or {}).get("full_name"), "path": x.get("path")}) for x in j.get("items", [])]


async def github_code(ctx: Ctx, q: str, limit: int) -> list[dict]:
    j = await _get(ctx, "github_code", "https://api.github.com/search/code", params={"q": q[:250], "per_page": min(limit, 20)},
                   headers={**_gh_headers(ctx), "Accept": "application/vnd.github.text-match+json"})
    return parse_github_code(j)[:limit]


# ================================================================ Register
PROVIDERS: list[Provider] = [
    Provider("web", "Websøgning (SearXNG → Brave → Groq → DuckDuckGo)", "web", web, note="Bruger Jarvis' eksisterende websøgning"),
    Provider("brave", "Brave Search API", "web", brave, key="brave_api_key", key_required=True, note="Gratis plan kræver nøgle"),
    Provider("bing", "Bing Search API", "web", None, paid=True, note="Lukket af Microsoft i 2025 – ikke tilgængelig"),
    Provider("marginalia", "Marginalia Search", "web", marginalia, key="marginalia_api_key", note="Offentlig nøgle med delt loft; egen nøgle gratis på forespørgsel"),
    Provider("wiby", "Wiby", "web", wiby),
    Provider("wikipedia", "Wikipedia", "knowledge", wikipedia),
    Provider("wikidata", "Wikidata (+ SPARQL til fakta)", "knowledge", wikidata),
    Provider("internet_archive", "Internet Archive", "archive", internet_archive),
    Provider("wayback", "Wayback Machine CDX", "archive", wayback, needs="url"),
    Provider("commoncrawl", "Common Crawl Index", "archive", commoncrawl, needs="url"),
    Provider("openalex", "OpenAlex", "academic", openalex),
    Provider("crossref", "Crossref", "academic", crossref),
    Provider("semanticscholar", "Semantic Scholar", "academic", semanticscholar, key="semantic_scholar_api_key", note="Virker uden nøgle (delt loft)"),
    Provider("arxiv", "arXiv", "academic", arxiv),
    Provider("pubmed", "PubMed", "academic", pubmed, key="ncbi_api_key", note="Nøgle valgfri (hæver loftet)"),
    Provider("europepmc", "Europe PMC", "academic", europepmc),
    Provider("doaj", "DOAJ", "academic", doaj),
    Provider("core", "CORE", "academic", core, key="core_api_key", key_required=True, note="Gratis nøgle hos core.ac.uk"),
    Provider("zenodo", "Zenodo", "academic", zenodo),
    Provider("scholar", "Google Scholar", "academic", None, note="Ingen tilladt API – dækkes af OpenAlex, Semantic Scholar og Crossref"),
    Provider("ahmia", "Ahmia (offentligt indeks over onion-tjenester)", "darkweb", ahmia, needs="explicit",
             note="Kun titel, adresse og uddrag. Onion-sider hentes ikke. Anonyme kilder er altid ubekræftede"),
    Provider("gdelt", "GDELT (nyheder)", "osint", gdelt),
    Provider("nvd", "NIST NVD", "osint", nvd, key="nvd_api_key", note="Nøgle valgfri (hæver loftet)"),
    Provider("cisa_kev", "CISA Known Exploited Vulnerabilities", "osint", cisa_kev),
    Provider("cisa_advisories", "CISA advisories (RSS)", "osint", cisa_advisories),
    Provider("mitre_attack", "MITRE ATT&CK", "osint", mitre_attack),
    Provider("osm", "OpenStreetMap (Nominatim)", "osint", osm),
    Provider("cvr", "CVR – danske virksomheder", "osint", cvr),
    Provider("datagov", "data.gov (USA)", "osint", datagov),
    Provider("eudata", "data.europa.eu", "osint", eudata),
    Provider("ted", "TED – offentlige udbud i EU", "osint", ted, note="Kun udbud over EU's tærskelværdier. Mindre danske udbud står på udbud.dk"),
    Provider("rss", "Dine RSS-feeds", "osint", rss, note="Tilføj feeds under Intelligence → Kilder"),
    Provider("github", "GitHub repositories", "github", github, key="github_token", note="Virker uden nøgle (lavt loft)"),
    Provider("github_code", "GitHub kodesøgning", "github", github_code, key="github_token", key_required=True, note="GitHub kræver login til kodesøgning"),
]
BY_ID = {p.id: p for p in PROVIDERS}
KEY_NAMES = sorted({p.key for p in PROVIDERS if p.key} | {"groq_api_key"})
