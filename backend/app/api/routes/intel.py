"""JARVIS Intelligence Engine – søgning, deep research, kildekontrol, vidensbase og vidensgraf.

Kun offentligt og lovligt tilgængelige kilder. Alt hentet indhold er ubetroede data. Hver research logges i aktivitetsloggen.
"""
from __future__ import annotations

import asyncio
import json
import os
import re

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import client_ip, current_user
from app.db.models import IntelDocument, User
from app.db.session import SessionLocal, get_db
from app.db.tenant import user_session
from app.intel import orchestrator as O
from app.intel import providers as P
from app.intel import research as R
from app.intel import store as S
from app.intel.sources import CATEGORIES

router = APIRouter(prefix="/api/intel", tags=["intel"], dependencies=[Depends(current_user)])
DAILY_LIMIT = int(os.environ.get("INTEL_DAILY_LIMIT", "60"))
COST = {"quick": 1, "standard": 1, "deep": 2, "advanced": 3}


class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=2000)
    depth: str = "standard"
    categories: list[str] | None = None
    providers: list[str] | None = None
    save: bool = True
    overrides: dict | None = None
    lang: str = "da"


class SettingsIn(BaseModel):
    disabled: list[str] | None = None
    feeds: list[str] | None = None
    blocked_domains: list[str] | None = None
    allowed_domains: list[str] | None = None
    retention_days: int | None = Field(default=None, ge=0, le=3650)
    limits: dict | None = None


async def _keys(db: AsyncSession) -> dict:
    from app.services.appbuilder import secret
    out = {}
    for k in P.KEY_NAMES:
        try:
            v = await secret(db, k)
        except Exception:  # noqa: BLE001
            v = ""
        out[k] = v or os.environ.get(k.upper(), "")
    return {k: v for k, v in out.items() if v}


def _clean_list(xs: list[str] | None, n: int, rx: str) -> list[str]:
    return [x.strip().lower()[:200] for x in (xs or []) if re.fullmatch(rx, x.strip().lower()[:200])][:n]


def _cats(xs: list[str] | None) -> list[str] | None:
    return [c for c in xs if c in CATEGORIES] or None if xs else None


async def _llm(db: AsyncSession):
    from app.services.assistant import make_llm
    try:
        llm, _ = make_llm(db, None, "research")
        return llm
    except Exception:  # noqa: BLE001
        return None


async def _quota(db: AsyncSession, depth: str) -> None:
    if await S.runs_today(db) + COST.get(depth, 1) > DAILY_LIMIT:
        raise HTTPException(429, f"Dagens loft for research ({DAILY_LIMIT}) er nået. Hæv INTEL_DAILY_LIMIT, eller prøv i morgen.")


async def _run(db: AsyncSession, user: User, body: SearchIn, emit=None) -> dict:
    pr = await S.prefs(db, user.id)
    llm = await _llm(db)
    res = await R.run(body.query.strip(), depth=body.depth if body.depth in O.DEPTHS else "standard", categories=_cats(body.categories),
                      keys=await _keys(db), disabled=set(pr.get("disabled") or []), feeds=pr.get("feeds") or [],
                      user_block=pr.get("blocked_domains"), user_allow=pr.get("allowed_domains"),
                      overrides={**(pr.get("limits") or {}), **(body.overrides or {})}, llm=llm, emit=emit,
                      lang=body.lang if body.lang in ("da", "en") else "da", only=[p for p in body.providers or [] if p in P.BY_ID] or None)
    inferred = []
    if llm and body.save and res["depth"] in ("deep", "advanced") and res["sources"]:
        from app.intel.graph import GRAPH_PROMPT, parse_inferred
        try:
            txt = await asyncio.wait_for(llm([{"role": "system", "content": GRAPH_PROMPT}, {"role": "user", "content": res["report"][:9000]}], None, True), 30)
            inferred = parse_inferred(txt)
        except Exception:  # noqa: BLE001
            inferred = []
    if body.save:
        rep = await S.save_report(db, res, retention_days=int(pr.get("retention_days") or S.DEFAULT_RETENTION_DAYS), inferred=inferred)
        res["id"] = rep.id
    from app.services.audit import audit
    await audit(db, "user", "intel.research", body.query[:300], res["depth"],
                {"providers": [p["id"] for p in res["providers"]], "sources": len(res["sources"]), "saved": body.save,
                 "categories": res["categories"]}, user_id=user.id)
    return res


@router.get("/providers")
async def providers(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    keys = await _keys(db)
    pr = await S.prefs(db, user.id)
    disabled = set(pr.get("disabled") or [])
    rows = []
    for p in P.PROVIDERS:
        if p.fn is None:
            state = "unavailable"
        elif p.key_required and not keys.get(p.key):
            state = "needs_key"
        elif p.id in disabled:
            state = "disabled"
        else:
            state = "ready"
        rows.append({"id": p.id, "name": p.name, "category": p.category, "category_label": CATEGORIES[p.category], "state": state,
                     "key": p.key, "key_required": p.key_required, "key_set": bool(p.key and keys.get(p.key)), "paid": p.paid, "note": p.note,
                     "needs": p.needs, "health": P.HEALTH.get(p.id, {})})
    return {"providers": rows, "categories": CATEGORIES,
            "depths": {k: {"label": d.label, "max_providers": d.max_providers, "max_sources": d.max_sources, "fetch_originals": d.fetch_originals,
                           "subquestions": d.subquestions, "follow_refs": d.follow_refs, "time_budget_s": d.time_budget_s} for k, d in O.DEPTHS.items()},
            "daily_limit": DAILY_LIMIT}


_last_probe: dict[int, float] = {}


@router.post("/probe", summary="Test alle kilder live fra serveren")
async def probe(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    import time

    import httpx

    from app.intel.probe import all_sources
    wait = 120 - (time.time() - _last_probe.get(user.id, 0))
    if wait > 0:
        raise HTTPException(429, f"Kilderne er lige testet – prøv igen om {int(wait) + 1} sekunder")
    _last_probe[user.id] = time.time()
    pr = await S.prefs(db, user.id)
    async with httpx.AsyncClient(timeout=22, headers={"User-Agent": P.UA}) as c:
        rows = await all_sources(P.Ctx(client=c, keys=await _keys(db), feeds=pr.get("feeds") or []), 22)
    return {"results": rows, "ok": sum(r["state"] == "ok" for r in rows), "tried": sum(r["state"] != "skip" for r in rows)}


@router.get("/settings")
async def get_settings_(db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    return await S.prefs(db, user.id)


@router.put("/settings")
async def put_settings(body: SettingsIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    patch: dict = {}
    if body.disabled is not None:
        patch["disabled"] = [x for x in body.disabled if x in P.BY_ID][:60]
    if body.feeds is not None:
        patch["feeds"] = [f.strip()[:500] for f in body.feeds if re.match(r"^https://[^\s]+$", f.strip())][:20]
    if body.blocked_domains is not None:
        patch["blocked_domains"] = _clean_list(body.blocked_domains, 200, r"[a-z0-9.-]+\.[a-z]{2,}")
    if body.allowed_domains is not None:
        patch["allowed_domains"] = _clean_list(body.allowed_domains, 200, r"[a-z0-9.-]+\.[a-z]{2,}")
    if body.retention_days is not None:
        patch["retention_days"] = body.retention_days
    if body.limits is not None:
        patch["limits"] = {k: v for k, v in body.limits.items() if k in ("max_providers", "max_sources", "fetch_originals", "time_budget_s", "subquestions") and isinstance(v, int) and v >= 0}
    from app.services.audit import audit
    await audit(db, "user", "intel.settings", ",".join(patch), "ok", {k: v for k, v in patch.items() if k != "feeds"}, commit=False, user_id=user.id)
    return await S.save_prefs(db, user.id, patch)


@router.post("/search", summary="Hurtig søgning på tværs af kilder (ingen rapport)")
async def search(body: SearchIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    pr = await S.prefs(db, user.id)
    d = O.depth_of(body.depth if body.depth in O.DEPTHS else "quick", pr.get("limits"))
    return await O.search(body.query.strip(), d, categories=_cats(body.categories), keys=await _keys(db), disabled=set(pr.get("disabled") or []),
                          only=[p for p in body.providers or [] if p in P.BY_ID] or None, feeds=pr.get("feeds") or [],
                          user_block=pr.get("blocked_domains"), user_allow=pr.get("allowed_domains"))


@router.post("/research", summary="Deep research – rapport med kilder, verifikation og påstandskontrol")
async def research(body: SearchIn, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    await _quota(db, body.depth)
    return await _run(db, user, body)


@router.post("/research/stream", summary="Som /research, men med live fremskridt (Server-Sent Events)")
async def research_stream(body: SearchIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await _quota(db, body.depth)
    q: asyncio.Queue = asyncio.Queue()

    async def emit(ev: dict):
        await q.put(("progress", ev))

    async def worker():
        try:
            async with user_session(SessionLocal, user.id) as s:
                res = await _run(s, user, body, emit)
            await q.put(("result", res))
        except Exception as e:  # noqa: BLE001
            await q.put(("error", {"message": str(e)[:300] or type(e).__name__}))
        finally:
            await q.put(None)

    async def gen():
        task = asyncio.create_task(worker())
        try:
            while True:
                try:
                    item = await asyncio.wait_for(q.get(), timeout=15)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                if item is None:
                    break
                kind, data = item
                yield f"event: {kind}\ndata: {json.dumps(data, ensure_ascii=False, default=str)}\n\n"
            yield "event: end\ndata: {}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/reports")
async def reports(db: AsyncSession = Depends(get_db)):
    await S.purge_expired(db)
    return {"reports": await S.list_reports(db)}


@router.get("/reports/{rid}")
async def report(rid: int, db: AsyncSession = Depends(get_db)):
    r = await S.get_report(db, rid)
    if not r:
        raise HTTPException(404, "Rapporten findes ikke")
    return r


CLAIM_LABELS = {"verified": "Efterprøvet", "single": "Én kilde", "weak": "Svag", "unchecked": "Ikke efterprøvet", "unsupported": "Uden belæg"}


def to_markdown(r: dict) -> str:
    v = r.get("verification") or {}
    head = [f"# Research: {r['query']}", "", f"*Dybde: {r['depth']} · {r.get('created_at', '')[:16]} · kilder: {r['sources']} · "
            f"primære {v.get('primary', 0)}, omtalt af flere {v.get('corroborated', 0)}, enkelt {v.get('single', 0)}, ubekræftede {v.get('unverified', 0)}*", ""]
    claims = r.get("claims") or []
    tail = []
    if claims:
        tail = ["", "## Påstandskontrol", "| Status | Påstand | Kilder |", "|---|---|---|"]
        tail += [f"| {CLAIM_LABELS.get(c['status'], c['status'])}{' (' + c['reason'] + ')' if c.get('reason') else ''} | {c['text'].replace('|', '/')[:200]} | {', '.join(map(str, c['sources']))} |" for c in claims]
    return "\n".join(head) + r.get("report", "") + "\n".join(tail) + "\n"


@router.get("/reports/{rid}/export")
async def export(rid: int, fmt: str = "md", db: AsyncSession = Depends(get_db)):
    r = await S.get_report(db, rid)
    if not r:
        raise HTTPException(404, "Rapporten findes ikke")
    name = re.sub(r"[^\w-]+", "-", r["query"].lower())[:50].strip("-") or "research"
    if fmt == "json":
        return Response(json.dumps(r, ensure_ascii=False, indent=2, default=str), media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="{name}.json"'})
    return Response(to_markdown(r), media_type="text/markdown; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}.md"'})


@router.delete("/reports/{rid}")
async def remove_report(rid: int, with_sources: bool = False, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if not await S.delete_report(db, rid, with_sources):
        raise HTTPException(404, "Rapporten findes ikke")
    from app.services.audit import audit
    await audit(db, "user", "intel.delete_report", str(rid), "ok", user_id=user.id)
    return {"ok": True}


@router.get("/knowledge")
async def knowledge(q: str = "", category: str = "", db: AsyncSession = Depends(get_db)):
    if len(q.strip()) < 2:
        return {"results": [], "stats": await S.stats(db)}
    return {"results": await S.search_knowledge(db, q.strip()[:300], category=category if category in CATEGORIES else None)}


@router.get("/knowledge/{doc_id}")
async def knowledge_doc(doc_id: int, db: AsyncSession = Depends(get_db)):
    d = await db.get(IntelDocument, doc_id)
    if not d:
        raise HTTPException(404, "Kilden findes ikke")
    return S.doc_out(d, with_content=True)


@router.delete("/knowledge")
async def wipe(confirm: str = "", db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    if confirm != "SLET":
        raise HTTPException(400, "Send confirm=SLET for at slette hele vidensbasen")
    counts = await S.delete_all(db)
    from app.services.audit import audit
    await audit(db, "user", "intel.delete_all", "", "ok", counts, user_id=user.id)
    return counts


@router.post("/purge")
async def purge(db: AsyncSession = Depends(get_db)):
    return await S.purge_expired(db)


@router.get("/graph")
async def graph(q: str = "", db: AsyncSession = Depends(get_db)):
    return await S.graph(db, q.strip())


@router.get("/stats")
async def stats(db: AsyncSession = Depends(get_db)):
    return {**await S.stats(db), "daily_limit": DAILY_LIMIT}


@router.get("/github/analyze", summary="Analysér et GitHub-repo: arkitektur, afhængigheder, licens og integrationsforslag")
async def github_analyze(repo: str, request: Request, suggest: bool = True, db: AsyncSession = Depends(get_db), user: User = Depends(current_user)):
    from app.intel import github as GH
    if not re.fullmatch(r"[\w.-]{1,100}/[\w.-]{1,100}", repo.strip()):
        raise HTTPException(400, "Skriv repoet som ejer/navn, fx langchain-ai/langgraph")
    try:
        res = await GH.analyze(repo.strip(), keys=await _keys(db), llm=await _llm(db) if suggest else None)
    except LookupError as e:
        raise HTTPException(404, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"GitHub svarede ikke: {e}"[:300]) from e
    from app.services.audit import audit
    await audit(db, "user", "intel.github_analyze", repo, "ok", ip=client_ip(request), user_id=user.id)
    return res
