"""Central søge-orkestrator: forstå forespørgslen → vælg relevante kilder → søg parallelt → saml, fjern dubletter,
filtrér, vurder pålidelighed og verifikation. Spørger IKKE alle kilder hver gang."""
from __future__ import annotations

import asyncio
import os
import re
import time
from dataclasses import dataclass
from typing import Awaitable, Callable

from app.intel import providers as P
from app.intel import plan as PL
from app.intel import safety, verify
from app.intel.sources import CATEGORIES, dedupe


@dataclass(frozen=True)
class Depth:
    id: str
    label: str
    max_providers: int
    per_provider: int
    max_sources: int
    fetch_originals: int
    subquestions: int
    follow_refs: bool
    time_budget_s: int


DEPTHS = {
    "quick": Depth("quick", "Hurtig søgning", 5, 6, 12, 2, 0, False, 45),
    "standard": Depth("standard", "Standard research", 8, 6, 25, 4, 0, False, 90),
    "deep": Depth("deep", "Dyb research", 10, 8, 40, 6, 3, False, 160),
    "advanced": Depth("advanced", "Avanceret undersøgelse", 14, 10, 60, 8, 5, True, 250),
}


def depth_of(name: str, overrides: dict | None = None) -> Depth:
    """Dybde med brugerens egne lofter – kan kun gøres mindre, aldrig større end standardgrænsen (og serverens tidsloft)."""
    d = DEPTHS.get(name, DEPTHS["standard"])
    o = overrides or {}
    cap_time = int(os.environ.get("INTEL_MAX_SECONDS", "270"))

    def lim(k, v):
        try:
            return max(0, min(int(o.get(k, v)), v))
        except (TypeError, ValueError):
            return v
    return Depth(d.id, d.label, max(1, lim("max_providers", d.max_providers)), max(1, lim("per_provider", d.per_provider)),
                 max(1, lim("max_sources", d.max_sources)), lim("fetch_originals", d.fetch_originals), lim("subquestions", d.subquestions),
                 d.follow_refs and o.get("follow_refs", True) is not False, min(lim("time_budget_s", d.time_budget_s), cap_time))


# Nøgleord → kategorier (dansk og engelsk). Websøgning og vidensbaser er altid med.
_RULES = [
    ("academic", r"\b(forskning|studie[rn]?|undersøgelse|videnskab|artikel|artikler|paper|papers|study|studies|research|journal|peer[- ]review|"
                 r"meta[- ]analy|klinisk|clinical|trial|doi|arxiv|preprint|citation|litteratur|literature|evidens|evidence)\w*"),
    ("medical", r"\b(sygdom|medicin|behandling|patient|disease|treatment|drug|symptom|cancer|vaccine|virus|bakterie|bacteria|genetik|genetisk|genetic|protein|sundhed|health)\w*|\bgenes?\b"),
    ("archive", r"\b(historik|historisk|tidligere version|arkiv|archive|archived|wayback|old version|gammel side|history of the site|snapshot|"
                r"var på siden|what did .* look like)\w*"),
    ("security", r"\b(cve-\d|sårbarhed|vulnerab|exploit|advisory|ransomware|malware|threat|trussel|att&ck|mitre|t\d{4}\b|patch|zero[- ]day|apt\d*)"),
    ("news", r"\b(nyhed|nyheder|news|seneste|latest|i dag|today|begivenhed|event|krig|war|valg|election|protest|konflikt|conflict)\w*"),
    ("company", r"\b(firma|virksomhed|selskab|company|corporation|cvr|ejer|owner|aps|a/s|inc\.?|ltd|gmbh)\b"),
    ("place", r"\b(hvor ligger|adresse|address|koordinat|coordinates|location|kort over|map of|near)\b"),
    ("data", r"\b(datasæt|dataset|statistik|statistics|open data|åbne data|offentlige data|register)\w*"),
    ("tender", r"\b(udbud(?!\s+og\s+efterspørgsel)|licitation(?:er)?|tenders?|public procurement)\b"),
    ("github", r"\b(github|repo|repository|open[- ]source|framework|library|bibliotek|sdk|npm|pypi|kode|code|api)\b"),
    ("darkweb", r"\b(onion|tor[- ]?net|tor\b|dark ?web|darknet|mørke ?net)\w*"),
]
_RX = [(c, re.compile(p, re.IGNORECASE)) for c, p in _RULES]

# Signal → udbydere i prioriteret rækkefølge
_SIGNAL_PROVIDERS = {
    "academic": ["openalex", "semanticscholar", "crossref", "arxiv", "core", "doaj", "zenodo"],
    "medical": ["pubmed", "europepmc", "openalex", "semanticscholar"],
    "archive": ["wayback", "internet_archive", "commoncrawl"],
    "security": ["nvd", "cisa_kev", "cisa_advisories", "mitre_attack"],
    "news": ["gdelt", "rss"],
    "company": ["cvr", "wikidata"],
    "place": ["osm"],
    "data": ["datagov", "eudata"],
    "tender": ["ted"],
    "github": ["github", "github_code"],
    "darkweb": ["ahmia"],
}
_CATEGORY_PROVIDERS = {
    "web": ["web", "brave", "marginalia", "wiby"],
    "knowledge": ["wikipedia", "wikidata"],
    "archive": ["wayback", "internet_archive", "commoncrawl"],
    "academic": ["openalex", "semanticscholar", "crossref", "arxiv", "pubmed", "europepmc", "doaj", "core", "zenodo"],
    "osint": ["gdelt", "nvd", "cisa_kev", "cisa_advisories", "mitre_attack", "cvr", "osm", "datagov", "eudata", "rss", "ted"],
    "github": ["github", "github_code"],
    "darkweb": ["ahmia"],
}
_SIGNAL_CATEGORY = {"academic": "academic", "medical": "academic", "archive": "archive", "security": "osint", "news": "osint",
                    "company": "osint", "place": "osint", "data": "osint", "tender": "osint", "github": "github", "darkweb": "darkweb"}


def signals(query: str) -> list[str]:
    out = [c for c, rx in _RX if rx.search(query)]
    if P.find_domain(query) and "archive" not in out and re.search(r"\b(side|site|domæne|domain|url|hjemmeside|website)\b", query, re.I):
        out.append("archive")
    return out


def classify(query: str) -> list[str]:
    """Relevante kildekategorier for en forespørgsel. Ren funktion (testes)."""
    cats = ["web", "knowledge"]
    for s in signals(query):
        c = _SIGNAL_CATEGORY[s]
        if c not in cats:
            cats.append(c)
    return cats


def select(query: str, depth: Depth, *, categories: list[str] | None = None, keys: dict | None = None,
           disabled: set[str] | None = None, only: list[str] | None = None, feeds: list[str] | None = None) -> list[str]:
    """Vælger udbydere: først dem signalerne peger på, så resten af de valgte kategorier på skift, op til dybdens loft.
    Tor/Ahmia kommer KUN med, når brugeren eksplicit vælger kategorien eller beder om det."""
    keys, disabled = keys or {}, disabled or set()
    explicit = categories is not None
    cats = [c for c in (categories or classify(query)) if c in CATEGORIES]
    sig = signals(query)
    has_url = bool(P.find_domain(query))

    def usable(pid: str) -> bool:
        p = P.BY_ID.get(pid)
        if not p or p.fn is None or pid in disabled:
            return False
        if p.key_required and not keys.get(p.key):
            return False
        if p.needs == "url" and not has_url:
            return False
        if p.needs == "explicit" and not (explicit and "darkweb" in cats or "darkweb" in sig and "darkweb" in cats):
            return False
        if pid == "rss" and not feeds:
            return False
        return any(pid in _CATEGORY_PROVIDERS[c] for c in cats)

    if only:
        return [p for p in only if usable(p)][: depth.max_providers]
    ordered: list[str] = []
    for s in sig:                          # det forespørgslen tydeligt handler om
        for pid in _SIGNAL_PROVIDERS[s][:3]:
            if pid not in ordered and usable(pid):
                ordered.append(pid)
    queues = [[p for p in _CATEGORY_PROVIDERS[c] if usable(p)] for c in cats]
    while any(queues) and len(ordered) < depth.max_providers * 2:
        for q in queues:
            while q:
                pid = q.pop(0)
                if pid not in ordered:
                    ordered.append(pid)
                    break
    # Altid mindst én generel kilde med, hvis den findes
    if cats and "web" in cats and usable("web") and "web" not in ordered[: depth.max_providers]:
        ordered.insert(min(1, len(ordered)), "web")
    return ordered[: depth.max_providers]


Emit = Callable[[dict], Awaitable[None]] | None


async def search(query: str, depth: Depth, *, categories: list[str] | None = None, keys: dict | None = None,
                 disabled: set[str] | None = None, only: list[str] | None = None, feeds: list[str] | None = None,
                 user_block: list[str] | None = None, user_allow: list[str] | None = None, emit: Emit = None,
                 client=None, timeout_s: float = 18.0, plan: dict | None = None, resting: set[str] | None = None) -> dict:
    plan = plan or PL.basic(query)
    disabled = set(disabled or ()) | (resting or set())     # resting: kilder, der allerede har meldt loft/fejl i denne research
    chosen = select(query if plan["en"] in query else f"{query} {plan['en']}", depth, categories=categories, keys=keys, disabled=disabled, only=only, feeds=feeds)
    if categories is None and "darkweb" not in signals(query):        # kun brugerens egne ord kan åbne for Tor – aldrig AI'ens oversættelse
        chosen = [p for p in chosen if P.BY_ID[p].category != "darkweb"]
    if emit:
        await emit({"type": "plan", "query": query, "providers": [{"id": p, "name": P.BY_ID[p].name, "category": P.BY_ID[p].category} for p in chosen]})
    own = client is None
    if own:
        import httpx
        client = httpx.AsyncClient(timeout=timeout_s, headers={"User-Agent": P.UA})
    c = client
    ctx = P.Ctx(client=c, keys=keys or {}, feeds=feeds or [], en=plan["en"])
    status: list[dict] = []

    async def one(pid: str) -> list[dict]:
        t0 = time.monotonic()
        if emit:
            await emit({"type": "provider_start", "provider": pid})
        try:
            rows = await asyncio.wait_for(P.BY_ID[pid].fn(ctx, PL.query_for(pid, plan), depth.per_provider), timeout=timeout_s)
            ms = int((time.monotonic() - t0) * 1000)
            P.record(pid, True, ms)
            status.append({"id": pid, "ok": True, "n": len(rows), "ms": ms})
            if emit:
                await emit({"type": "provider_done", "provider": pid, "n": len(rows), "ms": ms})
            return rows
        except Exception as e:  # noqa: BLE001 – én kilde må aldrig vælte søgningen
            ms = int((time.monotonic() - t0) * 1000)
            err = "tidsgrænse" if isinstance(e, asyncio.TimeoutError) else (str(e).splitlines() or [""])[0][:160] or type(e).__name__
            P.record(pid, False, ms, err)
            status.append({"id": pid, "ok": False, "n": 0, "ms": ms, "error": err})
            if resting is not None:
                resting.add(pid)
            if emit:
                await emit({"type": "provider_error", "provider": pid, "error": err})
            return []

    try:
        batches = await asyncio.gather(*(one(p) for p in chosen))
    finally:
        if own:
            await c.aclose()
    raw = [r for b in batches for r in b]
    kept, removed = safety.filter_results(raw, user_block, user_allow)
    merged = dedupe(kept)
    verify.assess(merged)
    ranked, off_topic = PL.rank(merged, plan)
    out = ranked[: depth.max_sources]
    if emit:
        await emit({"type": "collected", "raw": len(raw), "unique": len(merged), "removed": removed, "off_topic": off_topic, "kept": len(out)})
    return {"query": query, "categories": categories or classify(query), "providers": status, "results": out,
            "stats": {"raw": len(raw), "unique": len(merged), "filtered": removed, "off_topic": off_topic, "duplicates": len(kept) - len(merged)}}
