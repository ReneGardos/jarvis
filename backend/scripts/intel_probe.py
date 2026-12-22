"""Live-prøve af Intelligence Engine mod de RIGTIGE kilder (kører i GitHub Actions, som har åbent net).

Enhedstestene bruger falske svar og kan ikke opdage, at en kilde har ændret adresse eller svarform. Det kan denne.
Kør: PYTHONPATH=backend python backend/scripts/intel_probe.py
Fejler (exit 1) kun, hvis færre end MIN_OK kilder svarer – enkelte kilder må gerne være nede.
"""
from __future__ import annotations

import asyncio
import os
import sys
import time

import httpx

from app.intel import providers as P
from app.intel.safety import fetch_original

MIN_OK = int(os.environ.get("INTEL_PROBE_MIN_OK", "15"))
QUERIES = {
    "wayback": "dr.dk", "commoncrawl": "example.com", "nvd": "CVE-2024-3094", "cisa_kev": "CVE-2024-3400", "cisa_advisories": "vulnerability",
    "mitre_attack": "T1059", "osm": "Rådhuspladsen København", "cvr": "Novo Nordisk", "pubmed": "vitamin D depression",
    "europepmc": "vitamin D depression", "github": "ai agent framework", "ahmia": "privacy library", "wikidata": "Novo Nordisk",
    "wikipedia": "varmepumpe", "gdelt": "heat pump", "datagov": "energy", "eudata": "energy", "rss": "",
}


async def one(ctx: P.Ctx, p: P.Provider) -> tuple[str, str, int, int, str]:
    q = QUERIES.get(p.id, "heat pump efficiency")
    if p.fn is None or p.id == "rss" or (p.key_required and not ctx.keys.get(p.key)):
        return p.id, "SKIP", 0, 0, "ingen nøgle/ikke tilgængelig"
    t0 = time.monotonic()
    try:
        rows = await asyncio.wait_for(p.fn(ctx, q, 5), 30)
        ms = int((time.monotonic() - t0) * 1000)
        if not rows:
            return p.id, "TOM", 0, ms, q
        r = rows[0]
        return p.id, "OK", len(rows), ms, f"{r['title'][:70]} | {r['url'][:70]} | uddrag {len(r['snippet'])} tegn | {r['published']}"
    except Exception as e:  # noqa: BLE001
        return p.id, "FEJL", 0, int((time.monotonic() - t0) * 1000), f"{type(e).__name__}: {str(e)[:160]}"


async def main() -> int:
    keys = {"github_token": os.environ["GITHUB_TOKEN"]} if os.environ.get("GITHUB_TOKEN") else {}
    async with httpx.AsyncClient(timeout=25, headers={"User-Agent": P.UA}) as c:
        rows = await asyncio.gather(*(one(P.Ctx(client=c, keys=keys), p) for p in P.PROVIDERS))
        facts = await asyncio.gather(P.wikidata_facts(P.Ctx(client=c), "Q818846"), return_exceptions=True)
    for r in rows:
        print("%-17s %-5s n=%-3d %6d ms  %s" % r)
    print("wikidata_sparql  ", facts[0] if isinstance(facts[0], Exception) else f"{len(facts[0])} fakta")
    try:
        doc = await fetch_original("https://en.wikipedia.org/wiki/Heat_pump", 3000)
        print("fetch_original    OK   ", doc["title"], len(doc["text"]), "tegn")
    except Exception as e:  # noqa: BLE001
        print("fetch_original    FEJL ", type(e).__name__, str(e)[:160])
    ok = sum(1 for r in rows if r[1] == "OK")
    tried = sum(1 for r in rows if r[1] != "SKIP")
    print(f"\n{ok} af {tried} kilder svarede med resultater")
    return 0 if ok >= MIN_OK else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
