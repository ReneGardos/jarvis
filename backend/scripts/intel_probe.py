"""Live-prøve af Intelligence Engine mod de RIGTIGE kilder (kører i GitHub Actions, som har åbent net).

Enhedstestene bruger falske svar og kan ikke opdage, at en kilde har ændret adresse eller svarform. Det kan denne.
Kør: PYTHONPATH=backend python backend/scripts/intel_probe.py
Fejler (exit 1) kun, hvis færre end MIN_OK kilder svarer – enkelte kilder må gerne være nede.
"""
from __future__ import annotations

import asyncio
import os
import sys

import httpx

from app.intel import providers as P
from app.intel import research as R
from app.intel.probe import all_sources
from app.intel.safety import fetch_original

MIN_OK = int(os.environ.get("INTEL_PROBE_MIN_OK", "15"))


async def main() -> int:
    keys = {"github_token": os.environ["GITHUB_TOKEN"]} if os.environ.get("GITHUB_TOKEN") else {}
    async with httpx.AsyncClient(timeout=25, headers={"User-Agent": P.UA}) as c:
        rows = await all_sources(P.Ctx(client=c, keys=keys), 30)
        facts = await asyncio.gather(P.wikidata_facts(P.Ctx(client=c), "Q818846"), return_exceptions=True)
    for r in rows:
        print("%-17s %-6s n=%-3d %6d ms  %s" % (r["id"], r["state"], r["n"], r["ms"], r["info"]))
    print("wikidata_sparql  ", facts[0] if isinstance(facts[0], Exception) else f"{len(facts[0])} fakta")
    try:
        doc = await fetch_original("https://en.wikipedia.org/wiki/Heat_pump", 3000)
        print("fetch_original    OK   ", doc["title"], len(doc["text"]), "tegn")
    except Exception as e:  # noqa: BLE001
        print("fetch_original    FEJL ", type(e).__name__, str(e)[:160])
    # Hele forløbet uden AI – og med en håndskrevet søgeplan, som AI'en ellers laver: kommer der relevante kilder på et dansk spørgsmål?
    async def planner(messages, tier, json_mode):
        if not json_mode:
            raise RuntimeError("ingen skrivemodel i prøven")
        return '{"da":"varmepumpe støj helbred","en":"heat pump noise health","entity":"","sub":[]}'
    for name, llm in (("uden plan", None), ("med plan", planner)):
        res = await R.run("Undersøg om støj fra varmepumper er skadeligt for helbredet", depth="standard", llm=llm, keys=keys)
        print(f"\n== {name}: {res['stats']}\n   {res['notes']}")
        for x in res["sources"][:10]:
            print(f"   {x['relevance']:.2f} {x['confidence']:.2f} {x['provider']:<16} {'læst ' if x.get('fetched') else '     '}{x['title'][:90]} {x.get('fetch_error', '')[:60]}")
    ok = sum(1 for r in rows if r["state"] == "ok")
    tried = sum(1 for r in rows if r["state"] != "skip")
    print(f"\n{ok} af {tried} kilder svarede med resultater")
    return 0 if ok >= MIN_OK else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
