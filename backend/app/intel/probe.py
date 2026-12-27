"""Prøv de rigtige kilder: bruges af knappen "Test alle kilder" i appen og af den ugentlige live-prøve i GitHub Actions."""
from __future__ import annotations

import asyncio
import time

from app.intel import providers as P

QUERIES = {
    "wayback": "dr.dk", "commoncrawl": "example.com", "nvd": "CVE-2024-3094", "cisa_kev": "CVE-2024-3400", "cisa_advisories": "vulnerability",
    "mitre_attack": "T1059", "osm": "Rådhuspladsen København", "cvr": "Novo Nordisk", "pubmed": "vitamin D depression",
    "europepmc": "vitamin D depression", "github": "ai agent framework", "ahmia": "privacy library", "wikidata": "Novo Nordisk",
    "wikipedia": "varmepumpe", "gdelt": "heat pump", "datagov": "energy", "eudata": "energy", "ted": "rengøring", "rss": "",
}


async def one(ctx: P.Ctx, p: P.Provider, timeout: float = 25) -> dict:
    """{id, state: ok|empty|error|skip, n, ms, info}"""
    def out(state, n=0, ms=0, info=""):
        return {"id": p.id, "name": p.name, "state": state, "n": n, "ms": ms, "info": info}
    q = QUERIES.get(p.id, "heat pump efficiency")
    if p.fn is None or p.id == "rss" or (p.key_required and not ctx.keys.get(p.key)):
        return out("skip", info="mangler nøgle eller er ikke tilgængelig")
    t0 = time.monotonic()
    try:
        rows = await asyncio.wait_for(p.fn(ctx, q, 5), timeout)
        ms = int((time.monotonic() - t0) * 1000)
        if not rows:
            P.record(p.id, True, ms)
            return out("empty", 0, ms, "svarede, men uden resultater")
        P.record(p.id, True, ms)
        r = rows[0]
        return out("ok", len(rows), ms, f"{r['title'][:70]} | {r['url'][:70]} | uddrag {len(r['snippet'])} tegn | {r['published']}")
    except Exception as e:  # noqa: BLE001
        ms = int((time.monotonic() - t0) * 1000)
        err = "tidsgrænse" if isinstance(e, asyncio.TimeoutError) else f"{type(e).__name__}: {(str(e).splitlines() or [''])[0][:160]}"
        P.record(p.id, False, ms, err)
        return out("error", 0, ms, err)


async def all_sources(ctx: P.Ctx, timeout: float = 25) -> list[dict]:
    return list(await asyncio.gather(*(one(ctx, p, timeout) for p in P.PROVIDERS)))
