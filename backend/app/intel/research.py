"""JARVIS DEEP RESEARCH AGENT.

Fire dybder (orchestrator.DEPTHS): Quick, Standard, Deep, Advanced. For hver:
1. (Deep/Advanced) del spørgsmålet op i delspørgsmål
2. søg via orkestratoren (parallelt, kun relevante kilder)
3. (Advanced) følg referencer fra de bedste forskningsartikler (OpenAlex)
4. hent originalkilderne for de bedste resultater (uddrag er ikke nok bevis, når originalen kan læses)
5. kontroller kilderne (verifikation + tillid)
6. skriv en rapport, der adskiller fakta, antagelser og spekulation – med kildehenvisninger
7. kontroller rapportens påstande mod kilderne

Alt hentet indhold er ubetroede data (pakket ind med app.core.injection) og kan aldrig give Jarvis ordrer.
Tids-, kilde- og kaldslofter overholdes; agenten stopper pænt og siger, hvad den nåede.
"""
from __future__ import annotations

import asyncio
import json
import re
import time
from typing import Awaitable, Callable

from app.core.injection import SYSTEM_GUARD, scan, wrap_untrusted
from app.intel import orchestrator as O
from app.intel import providers as P
from app.intel import safety, verify
from app.intel.sources import CATEGORIES, dedupe

LLM = Callable[[list[dict], str | None, bool], Awaitable[str]] | None
Emit = Callable[[dict], Awaitable[None]] | None

REPORT_RULES = """Du er JARVIS DEEP RESEARCH AGENT. Skriv en research-rapport på {lang} ud fra KILDERNE nedenfor.
Regler:
- Brug KUN oplysninger fra kilderne. Henvis med [n] efter hver påstand (n = kildens nummer). Opfind aldrig kilder eller tal.
- Adskil tydeligt: "Fakta" (direkte støttet af kilder), "Antagelser" (rimelige slutninger – skriv hvorfor) og "Spekulation og usikkerhed".
- Kilder markeret "Ubekræftet" (fx anonyme onion-tjenester) må ALDRIG stå under Fakta.
- Hvis kilder er uenige, skriv det under "Modstridende oplysninger" med begge sider.
- Skriv under "Mangler" hvad kilderne ikke dækker, og hvad der bør undersøges.
- Kort og præcist. Brug markdown-overskrifter i præcis denne rækkefølge:
## Kort svar
## Fakta
## Antagelser
## Spekulation og usikkerhed
## Modstridende oplysninger
## Mangler
"""


def _lang_name(lang: str) -> str:
    return {"da": "dansk", "en": "English"}.get(lang, "dansk")


def sources_block(results: list[dict], per_source: int = 900) -> str:
    """Kildelisten til modellen – hver kilde pakket ind som ubetroet data."""
    parts = []
    for i, r in enumerate(results, 1):
        body = (r.get("content") or r.get("snippet") or "")[:per_source]
        head = (f"[{i}] {r['title']} | {r.get('source_name', r['provider'])} | {r.get('published') or 'ukendt dato'} | "
                f"{r.get('verification_label', '')} (tillid {r.get('confidence', 0):.2f}) | {r.get('url', '')}")
        wrapped, _ = wrap_untrusted(body, f"kilde {i}")
        parts.append(f"{head}\n{wrapped}")
    return "\n\n".join(parts)


def fallback_report(query: str, results: list[dict]) -> str:
    """Rapport uden AI (ingen model klar): kildeoversigt grupperet efter kategori – ingen påstande ud over kilderne."""
    lines = ["## Kort svar", f"Ingen AI-model var klar, så her er de {len(results)} bedste kilder om «{query}», sorteret efter tillid. "
             "Læs originalerne for at drage konklusioner.", "", "## Fakta"]
    for cat in CATEGORIES:
        rows = [(i, r) for i, r in enumerate(results, 1) if r["category"] == cat]
        if rows:
            lines.append(f"**{CATEGORIES[cat]}**")
            lines += [f"- {r['title']} – {(r.get('snippet') or '')[:220]} [{i}]" for i, r in rows]
    lines += ["", "## Antagelser", "Ingen (rapporten er ikke sammenfattet af AI).", "", "## Spekulation og usikkerhed",
              "Kilder markeret Ubekræftet eller Enkelt kilde bør bekræftes.", "", "## Modstridende oplysninger", "Ikke vurderet.", "", "## Mangler",
              "En AI-sammenfatning. Indsæt en Groq-nøgle under Konto → Nøgler."]
    return "\n".join(lines)


def sources_section(results: list[dict]) -> str:
    rows = ["## Kilder"]
    for i, r in enumerate(results, 1):
        rows.append(f"[{i}] {r['title']} – {r.get('source_name', r['provider'])}, {r.get('published') or 'u.å.'}. {r.get('url', '')} "
                    f"(hentet {r['retrieved_at'][:10]}; {r.get('verification_label', '')}, tillid {r.get('confidence', 0):.2f})")
    return "\n".join(rows)


def parse_json_list(text: str, n: int) -> list[str]:
    m = re.search(r"\[.*\]", text or "", re.S)
    try:
        items = json.loads(m.group(0)) if m else []
    except ValueError:
        items = []
    return [str(x).strip()[:300] for x in items if str(x).strip()][:n]


async def plan_subquestions(llm: LLM, query: str, n: int, lang: str) -> list[str]:
    if not llm or n <= 0:
        return []
    prompt = (f"Del dette research-spørgsmål op i højst {n} konkrete, søgbare delspørgsmål (korte søgefraser, gerne på engelsk "
              f"når kilderne typisk er engelske). Svar KUN med en JSON-liste af strenge.\n\nSpørgsmål: {query}")
    try:
        return parse_json_list(await llm([{"role": "system", "content": SYSTEM_GUARD}, {"role": "user", "content": prompt}], None, True), n)
    except Exception:  # noqa: BLE001
        return []


async def run(query: str, *, depth: str = "standard", categories: list[str] | None = None, keys: dict | None = None,
              disabled: set[str] | None = None, feeds: list[str] | None = None, user_block: list[str] | None = None,
              user_allow: list[str] | None = None, overrides: dict | None = None, llm: LLM = None, emit: Emit = None,
              lang: str = "da", client=None, only: list[str] | None = None) -> dict:
    d = O.depth_of(depth, overrides)
    t0 = time.monotonic()
    deadline = t0 + d.time_budget_s
    left = lambda: deadline - time.monotonic()  # noqa: E731
    calls = {"providers": 0, "fetches": 0, "llm": 0}
    notes: list[str] = []

    async def say(ev: dict):
        if emit:
            ev.setdefault("t", round(time.monotonic() - t0, 1))
            await emit(ev)

    own = client is None
    if own:
        import httpx
        client = httpx.AsyncClient(timeout=18, headers={"User-Agent": P.UA})
    c = client
    try:
        await say({"type": "stage", "stage": "plan", "text": f"{d.label}: vælger kilder"})
        subs = await plan_subquestions(llm, query, d.subquestions, lang) if d.subquestions else []
        if subs:
            calls["llm"] += 1
            await say({"type": "subquestions", "items": subs})
        searches = [query] + subs
        all_results: list[dict] = []
        provider_status: list[dict] = []
        for i, q in enumerate(searches):
            if left() < 20 and i:
                notes.append(f"Tidsloftet nåede: {len(searches) - i} delspørgsmål blev ikke søgt.")
                break
            per = d if i == 0 else O.Depth(d.id, d.label, max(2, d.max_providers // 2), d.per_provider, d.max_sources, 0, 0, False, d.time_budget_s)
            await say({"type": "stage", "stage": "search", "text": f"Søger: {q}", "index": i})
            r = await O.search(q, per, categories=categories, keys=keys, disabled=disabled, feeds=feeds, user_block=user_block, only=only,
                               user_allow=user_allow, emit=emit, client=c, timeout_s=min(18.0, max(5.0, left() - 10)))
            calls["providers"] += len(r["providers"])
            provider_status += r["providers"]
            for x in r["results"]:
                x.setdefault("found_by_query", q)
            all_results += r["results"]

        # Følg referencer fra de stærkeste forskningsartikler (Advanced)
        if d.follow_refs and left() > 40:
            refs = [w for x in all_results if x["provider"] == "openalex" for w in x["meta"].get("referenced_works", [])][:25]
            if refs:
                await say({"type": "stage", "stage": "references", "text": f"Følger {len(refs)} referencer"})
                try:
                    more = await asyncio.wait_for(P.openalex_works(P.Ctx(client=c, keys=keys or {}), refs), timeout=15)
                    for m in more:
                        m["meta"]["via_reference"] = True
                    all_results += more
                    calls["providers"] += 1
                except Exception as e:  # noqa: BLE001
                    notes.append(f"Referencer kunne ikke følges: {str(e)[:100]}")

        # Bekræftede fakta om den vigtigste entitet fra Wikidata (SPARQL) – bruges i vidensgrafen
        if d.id in ("deep", "advanced") and left() > 30:
            top = next((x for x in all_results if x["provider"] == "wikidata" and x["meta"].get("qid")), None)
            if top:
                try:
                    top["meta"]["facts"] = await asyncio.wait_for(P.wikidata_facts(P.Ctx(client=c, lang=lang), top["meta"]["qid"]), timeout=12)
                    if top["meta"]["facts"]:
                        top["snippet"] = (top["snippet"] + " · " + "; ".join(f"{f['relation']}: {f['value']}" for f in top["meta"]["facts"][:10]))[:1200]
                except Exception as e:  # noqa: BLE001
                    notes.append(f"Wikidata-fakta kunne ikke hentes: {str(e)[:80]}")

        merged = dedupe(safety.filter_results(all_results, user_block, user_allow)[0])
        verify.assess(merged)
        merged.sort(key=lambda r: (r["confidence"], len(r.get("also_found_in", []))), reverse=True)
        results = merged[: d.max_sources]

        # Hent originalkilderne (bedste først). Uddrag alene er ikke bevis, når originalen kan læses.
        fetched = 0
        candidates = [r for r in results if r.get("url") and not safety.fetchable(r["url"]) and r["category"] != "darkweb"]
        if d.fetch_originals and candidates and left() > 25:
            await say({"type": "stage", "stage": "fetch", "text": f"Læser {min(d.fetch_originals, len(candidates))} originalkilder"})

            async def grab(r: dict):
                try:
                    doc = await asyncio.wait_for(safety.fetch_original(r["url"], max_chars=6000), timeout=min(15, max(3, left() - 15)))
                    r["content"] = doc["text"]
                    r["fetched"] = True
                    s = scan(doc["text"])
                    if s.suspicious:
                        r["injection_warning"] = s.matches[:3]
                    await say({"type": "fetched", "url": r["url"], "chars": len(doc["text"]), "warning": bool(s.suspicious)})
                    return 1
                except Exception as e:  # noqa: BLE001
                    r["fetch_error"] = str(e)[:120]
                    return 0
            fetched = sum(await asyncio.gather(*(grab(r) for r in candidates[: d.fetch_originals])))
            calls["fetches"] = fetched
            verify.assess(results)  # hentede kilder giver lidt højere tillid

        # Rapport
        await say({"type": "stage", "stage": "write", "text": "Skriver rapporten"})
        body = ""
        if llm and results and left() > 15:
            msgs = [{"role": "system", "content": SYSTEM_GUARD + "\n\n" + REPORT_RULES.format(lang=_lang_name(lang))},
                    {"role": "user", "content": f"Research-spørgsmål: {query}\n\nKILDER:\n{sources_block(results, 1400 if d.id in ('deep', 'advanced') else 700)}"}]
            try:
                body = (await asyncio.wait_for(llm(msgs, None, False), timeout=max(10, left() - 5))).strip()
                calls["llm"] += 1
            except Exception as e:  # noqa: BLE001
                notes.append(f"AI-sammenfatning fejlede: {str(e)[:140]}")
        if not body:
            body = fallback_report(query, results) if results else "## Kort svar\nIngen kilder gav resultater. Prøv andre ord eller flere kategorier."
        claims = verify.check_claims(body, results)
        report = body.rstrip() + "\n\n" + sources_section(results)
        await say({"type": "stage", "stage": "done", "text": "Færdig"})
        return {
            "query": query, "depth": d.id, "depth_label": d.label, "categories": categories or O.classify(query), "subquestions": subs,
            "report": report, "claims": claims, "sources": results, "providers": provider_status,
            "verification": verify.summary(results), "notes": notes,
            "stats": {"seconds": round(time.monotonic() - t0, 1), "calls": calls, "sources": len(results), "fetched": fetched,
                      "limits": {"max_providers": d.max_providers, "max_sources": d.max_sources, "time_budget_s": d.time_budget_s}},
        }
    finally:
        if own:
            await c.aclose()
