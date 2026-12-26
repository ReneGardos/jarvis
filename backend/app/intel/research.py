"""JARVIS DEEP RESEARCH AGENT.

Fire dybder (orchestrator.DEPTHS): Quick, Standard, Deep, Advanced. For hver:
1. lav en søgeplan (plan.py): søgeord på dansk og engelsk, navnet det handler om, og (Deep/Advanced) delspørgsmål
2. søg via orkestratoren (parallelt, kun relevante kilder, hver kilde på sit eget sprog)
3. (Advanced) følg referencer fra de bedste forskningsartikler (OpenAlex)
4. hent originalkilderne for de bedste resultater (uddrag er ikke nok bevis, når originalen kan læses)
5. kontroller kilderne (verifikation + tillid)
6. skriv en rapport, der adskiller fakta, antagelser og spekulation – med kildehenvisninger
7. hold rapportens påstande op mod kildernes tekst (tal, ord og – når tiden er til det – en særskilt AI-kontrol)

Alt hentet indhold er ubetroede data (pakket ind med app.core.injection) og kan aldrig give Jarvis ordrer.
Tids-, kilde- og kaldslofter overholdes; agenten stopper pænt og siger, hvad den nåede.
"""
from __future__ import annotations

import asyncio
import time
from typing import Awaitable, Callable

from app.core.injection import SYSTEM_GUARD, scan, wrap_untrusted
from app.intel import orchestrator as O
from app.intel import plan as PL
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


# Så mange kilder og tegn får modellen. Groqs gratis loft er 8.000 tokens i minuttet INKL. svaret, så det lille budget
# skal altid kunne gå igennem; det store bruges først og lykkes hos modeller med plads (Gemini, Mistral, egen server).
PROMPT_SOURCES = {"quick": 8, "standard": 12, "deep": 18, "advanced": 24}
PROMPT_BIG = {"quick": 11000, "standard": 22000, "deep": 45000, "advanced": 60000}
PROMPT_SMALL = 9500
RETRY_PAUSE = 5.5      # modeller, der afviste den store prompt, hviler 5 sekunder (ratelimit.failover_wait) – vent, til de er klar igen


def sources_block(results: list[dict], budget: int = 20000, plan: dict | None = None) -> tuple[str, int]:
    """Kildelisten til modellen – hver kilde pakket ind som ubetroet data, tilsammen højst `budget` tegn.
    Læste originaler får dobbelt plads, og af lange tekster sendes de afsnit, der handler om spørgsmålet.
    Returnerer (tekst, antal kilder der fik plads)."""
    if not results:
        return "", 0
    overhead = 420
    weights = [2.5 if r.get("content") else 1.0 for r in results]
    unit = max(120.0, (budget - overhead * len(results)) / sum(weights))
    parts, used = [], 0
    for i, (r, w) in enumerate(zip(results, weights), 1):
        body = r.get("content") or r.get("snippet") or ""
        body = PL.excerpt(body, plan, int(unit * w)) if plan else body[:int(unit * w)]
        head = (f"[{i}] {r['title'][:160]} | {r.get('source_name', r['provider'])[:60]} | {r.get('published') or 'ukendt dato'} | "
                f"{r.get('verification_label', '')}")
        part = f"{head}\n{wrap_untrusted(body, f'kilde {i}')[0]}"
        if used + len(part) > budget and parts:
            break
        parts.append(part)
        used += len(part) + 2
    return "\n\n".join(parts), len(parts)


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


async def fetch_best(results: list[dict], n: int, plan: dict, left: Callable[[], float], say, **fetch_kw) -> int:
    """Læser originalerne for de n bedste kilder. Fejler en (betalingsmur, robot-spærring), prøves den næste på listen."""
    todo = [r for r in results if r.get("url") and r.get("kind") not in ("snapshot", "crawl", "place") and r["category"] != "darkweb"]
    done = 0

    async def grab(r: dict) -> int:
        url = (r.get("meta") or {}).get("open_access")            # fri udgave frem for forlagets betalingsmur
        url = url if isinstance(url, str) and url.startswith("http") else r["url"]
        if r["category"] == "academic" and url == r["url"] and r["provider"] != "doaj":
            return 0          # forlagets landingsside er ofte tom eller spærret; resuméet fra registret er bedre
        if safety.fetchable(url):
            return 0
        try:
            doc = await asyncio.wait_for(safety.fetch_original(url, max_chars=60000, **fetch_kw), timeout=min(12, max(3, left())))
            if len(doc["text"]) < 200:
                raise ValueError("siden gav næsten ingen tekst")
            r["content"] = PL.excerpt(doc["text"], plan, 8000)
            r["fetched"] = True
            s = scan(doc["text"])
            if s.suspicious:
                r["injection_warning"] = s.matches[:3]
            await say({"type": "fetched", "url": url, "chars": len(doc["text"]), "warning": bool(s.suspicious)})
            return 1
        except Exception as e:  # noqa: BLE001
            r["fetch_error"] = str(e)[:120] or type(e).__name__
            return 0

    for _ in range(4):
        batch, todo = todo[: n - done], todo[n - done:]
        if not batch or left() < 4:
            break
        done += sum(await asyncio.gather(*(grab(r) for r in batch)))
    return done


async def write_report(llm, query: str, results: list[dict], plan: dict, depth: str, lang: str, left: Callable[[], float], notes: list[str]) -> tuple[str, int, int]:
    """Skriver rapporten. Er prompten for stor til de ledige modeller, prøves der igen med et mindre udvalg.
    Returnerer (tekst, antal AI-kald, antal kilder modellen fik)."""
    calls, err = 0, "tomt svar"
    system = SYSTEM_GUARD + "\n\n" + REPORT_RULES.format(lang=_lang_name(lang))
    for budget in dict.fromkeys((PROMPT_BIG[depth], PROMPT_SMALL)):
        if left() < 8:
            break
        if calls:
            await asyncio.sleep(min(RETRY_PAUSE, max(0.0, left() - 8)))
        use = results[: PROMPT_SOURCES[depth] if budget > PROMPT_SMALL else 8]
        block, shown = sources_block(use, budget, plan)
        msgs = [{"role": "system", "content": system},
                {"role": "user", "content": f"Research-spørgsmål: {query}\nDato i dag: {time.strftime('%Y-%m-%d')}\n\nKILDER:\n{block}"}]
        calls += 1
        try:
            body = (await asyncio.wait_for(llm(msgs, None, False), timeout=max(8, left()))).strip()
            if body:
                return body, calls, shown
        except Exception as e:  # noqa: BLE001
            err = str(e)[:140] or type(e).__name__
    if calls:
        notes.append(f"AI-sammenfatning fejlede: {err}")
    return "", calls, 0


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
        reserve = {"quick": 16, "standard": 28, "deep": 45, "advanced": 60}[d.id]        # tid, der altid er til rapport og kontrol
        await say({"type": "stage", "stage": "plan", "text": f"{d.label}: lægger en søgeplan"})
        plan = await PL.make_plan(llm, query, d.subquestions, 8 if d.id == "quick" else 15)
        calls["llm"] += 1 if llm else 0
        subs = plan["sub"]
        if subs:
            await say({"type": "subquestions", "items": [s["da"] for s in subs]})
        all_results: list[dict] = []
        provider_status: list[dict] = []
        resting: set[str] = set()
        gate = asyncio.Semaphore(2)          # højst to delsøgninger ad gangen, så de gratis kilder ikke afviser os
        stats = {"raw": 0, "filtered": 0, "off_topic": 0}

        async def hunt(i: int, pl: dict) -> None:
            async with gate:
                room = left() - reserve
                if i and room < 6:
                    notes.append(f"Tidsloftet blev nået: «{pl['da']}» blev ikke søgt.")
                    return
                per = d if i == 0 else O.Depth(d.id, d.label, max(3, d.max_providers // 2), d.per_provider, d.max_sources, 0, 0, False, d.time_budget_s)
                await say({"type": "stage", "stage": "search", "text": f"Søger: {pl['da']}", "index": i})
                r = await O.search(pl["q"], per, categories=categories if categories or i == 0 else O.classify(query), keys=keys, disabled=disabled,
                                   feeds=feeds, user_block=user_block, only=only, user_allow=user_allow, emit=emit, client=c, plan=pl,
                                   resting=resting, timeout_s=min(18.0, max(6.0, room)))
                calls["providers"] += len(r["providers"])
                provider_status.extend(r["providers"])
                for k in stats:
                    stats[k] += r["stats"].get(k, 0)
                for x in r["results"]:
                    x.setdefault("found_by", pl["da"] if i else "")
                all_results.extend(r["results"])

        await hunt(0, plan)
        if len(all_results) < 3 and not only:
            short = PL.shorter(plan)
            if short:
                notes.append(f"Få fund – søgte også bredere på «{short['da']}».")
                await hunt(1, short)
        if subs:
            await asyncio.gather(*(hunt(i, s) for i, s in enumerate(subs, 1)))

        # Følg referencer fra de stærkeste forskningsartikler (Advanced)
        if d.follow_refs and left() - reserve > 15:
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
        if d.id in ("deep", "advanced") and left() - reserve > 12:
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
        results, _ = PL.rank(merged, plan)
        results = results[: d.max_sources]

        # Læs originalkilderne (bedste først). Uddrag alene er ikke bevis, når originalen kan læses.
        fetched = 0
        if d.fetch_originals and results and left() - reserve > 4:
            await say({"type": "stage", "stage": "fetch", "text": f"Læser op til {d.fetch_originals} originalkilder"})
            fetched = await fetch_best(results, d.fetch_originals, plan, lambda: left() - reserve, say)
            calls["fetches"] = fetched
            verify.assess(results)
            results, _ = PL.rank(results, plan)          # den læste tekst viser bedre, om kilden er relevant

        await say({"type": "stage", "stage": "write", "text": "Skriver rapporten"})
        body, shown = "", 0
        judge_time = 0 if d.id == "quick" else 14
        if llm and results:
            body, n, shown = await write_report(llm, query, results, plan, d.id, lang, lambda: left() - judge_time, notes)
            calls["llm"] += n
        ai = bool(body)
        if not body:
            body = fallback_report(query, results) if results else "## Kort svar\nIngen kilder gav resultater. Prøv andre ord eller flere kategorier."
        # Kun kilder, modellen faktisk fik at se, kan være belæg – et højere nummer er opdigtet
        claims = verify.check_claims(body, results[:shown]) if ai else []
        judged = 0
        if ai and claims and judge_time and left() > 6:
            await say({"type": "stage", "stage": "check", "text": "Efterprøver påstandene mod kilderne"})
            prompt, idx = verify.judge_prompt(claims, results[:shown], plan)
            if prompt:
                try:
                    calls["llm"] += 1
                    judged = verify.apply_judgement(claims, results[:shown], await asyncio.wait_for(
                        llm([{"role": "system", "content": SYSTEM_GUARD}, {"role": "user", "content": prompt}], None, True), timeout=max(5, left())), idx)
                except Exception as e:  # noqa: BLE001
                    notes.append(f"Påstandene blev ikke efterprøvet af AI: {str(e)[:100] or type(e).__name__}")
        report = body.rstrip() + "\n\n" + sources_section(results)
        await say({"type": "stage", "stage": "done", "text": "Færdig"})
        return {
            "query": query, "depth": d.id, "depth_label": d.label, "categories": categories or O.classify(query), "subquestions": [s["da"] for s in subs], "plan": {k: plan[k] for k in ("da", "en", "entity")}, "ai": ai,
            "report": report, "claims": claims, "sources": results, "providers": provider_status,
            "verification": verify.summary(results), "notes": notes,
            "stats": {"seconds": round(time.monotonic() - t0, 1), "calls": calls, "sources": len(results), "used": shown, "fetched": fetched, "judged": judged, **stats,
                      "limits": {"max_providers": d.max_providers, "max_sources": d.max_sources, "time_budget_s": d.time_budget_s}},
        }
    finally:
        if own:
            await c.aclose()
