"""Vidensbasen: gem rapporter og kilder, find tidligere viden, byg vidensgrafen, overhold opbevaringstid.

Alle tabeller er bruger-ejede (Owned) – tenant-laget sørger for, at ingen kan se andres data.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import IntelDocument, IntelEdge, IntelEntity, IntelReport, User
from app.intel import graph as G
from app.intel.sources import key_of
from app.memory.textsearch import search_terms, similarity

DEFAULT_RETENTION_DAYS = 0        # 0 = behold, til brugeren sletter


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def prefs(db: AsyncSession, user_id: int) -> dict:
    u = await db.get(User, user_id)
    return dict(((u.preferences or {}) if u else {}).get("intel") or {})


async def save_prefs(db: AsyncSession, user_id: int, patch: dict) -> dict:
    u = await db.get(User, user_id)
    p = dict(u.preferences or {})
    cur = dict(p.get("intel") or {})
    cur.update(patch)
    p["intel"] = cur
    u.preferences = p          # ny dict, så SQLAlchemy ser ændringen i JSON-feltet
    await db.commit()
    return cur


def expiry(days: int | None) -> datetime | None:
    return _now() + timedelta(days=int(days)) if days and int(days) > 0 else None


async def save_report(db: AsyncSession, result: dict, *, retention_days: int = 0, build_graph: bool = True,
                      inferred: list[dict] | None = None) -> IntelReport:
    """Gemmer rapport + kilder (dubletter fanges på DOI/URL og opdateres i stedet) + bekræftede og udledte relationer."""
    exp = expiry(retention_days)
    ids: list[int] = []
    for r in result["sources"]:
        k = r.get("key") or key_of(r)
        doc = await db.scalar(select(IntelDocument).where(IntelDocument.key == k))
        fields = dict(url=r.get("url", ""), title=r.get("title", ""), provider=r["provider"], source_name=r.get("source_name", "")[:300],
                      category=r["category"], kind=r.get("kind", "page")[:40], published=r.get("published", "")[:40],
                      retrieved_at=r.get("retrieved_at", ""), snippet=r.get("snippet", ""), verification=r.get("verification", "single"),
                      confidence=float(r.get("confidence", 0)),
                      meta={**{k2: v for k2, v in (r.get("meta") or {}).items() if k2 != "referenced_works"},
                            "authors": r.get("authors", []), "doi": r.get("doi", ""), "also_found_in": r.get("also_found_in", []),
                            "corroborated_by": r.get("corroborated_by", [])})
        if r.get("content"):
            fields["content"] = r["content"][:20000]
        if doc is None:
            doc = IntelDocument(key=k, expires_at=exp, **fields)
            db.add(doc)
        else:                      # kendt kilde: opdater med det nyeste (forældet information erstattes)
            for f, v in fields.items():
                if v or f in ("verification", "confidence"):
                    setattr(doc, f, v)
            doc.seen_count = (doc.seen_count or 1) + 1
            if exp is None or doc.expires_at is None or exp > doc.expires_at:
                doc.expires_at = exp
        await db.flush()
        ids.append(doc.id)
    rep = IntelReport(query=result["query"][:4000], depth=result.get("depth", "standard"), categories=result.get("categories", []),
                      report=result.get("report", ""), claims=result.get("claims", []), source_ids=ids,
                      stats={**result.get("stats", {}), "verification": result.get("verification", {}), "providers": result.get("providers", []),
                             "notes": result.get("notes", []), "subquestions": result.get("subquestions", [])},
                      expires_at=exp)
    db.add(rep)
    await db.flush()
    if build_graph:
        nodes, edges = G.from_sources(result["sources"])
        for e in inferred or []:
            e = dict(e)
            e["evidence_ids"] = [ids[n - 1] for n in e.pop("sources", []) if 1 <= n <= len(ids)]
            edges.append(e)
        await _store_graph(db, edges, ids, rep.id)
    await db.commit()
    return rep


async def _entity(db: AsyncSession, cache: dict, n: tuple[str, str]) -> IntelEntity:
    key = f"{n[1]}:{n[0].lower()}"[:260]
    if key in cache:
        return cache[key]
    e = await db.scalar(select(IntelEntity).where(IntelEntity.key == key))
    if e is None:
        e = IntelEntity(key=key, name=n[0], kind=n[1])
        db.add(e)
        await db.flush()
    cache[key] = e
    return e


async def _store_graph(db: AsyncSession, edges: list[dict], doc_ids: list[int], report_id: int) -> None:
    cache: dict = {}
    for e in edges[:400]:
        a, b = await _entity(db, cache, e["src"]), await _entity(db, cache, e["dst"])
        ev = e.get("evidence_ids") or ([doc_ids[e["source_index"]]] if "source_index" in e and e["source_index"] < len(doc_ids) else [])
        rel = e["relation"][:60]
        ex = await db.scalar(select(IntelEdge).where(IntelEdge.src_id == a.id, IntelEdge.dst_id == b.id, IntelEdge.relation == rel))
        if ex is None:
            db.add(IntelEdge(src_id=a.id, dst_id=b.id, relation=rel, confirmed=bool(e.get("confirmed")), evidence=ev, report_id=report_id))
        else:
            ex.evidence = sorted(set((ex.evidence or []) + ev))[:20]
            ex.confirmed = ex.confirmed or bool(e.get("confirmed"))   # en bekræftelse opgraderer en udledt relation
        await db.flush()


def report_out(r: IntelReport, docs: list[IntelDocument] | None = None, full: bool = True) -> dict:
    out = {"id": r.id, "query": r.query, "depth": r.depth, "categories": r.categories, "created_at": r.created_at.isoformat() if r.created_at else None,
           "expires_at": r.expires_at.isoformat() if r.expires_at else None, "verification": (r.stats or {}).get("verification", {}),
           "sources": len(r.source_ids or []), "seconds": (r.stats or {}).get("seconds")}
    if full:
        out.update(report=r.report, claims=r.claims, stats=r.stats)
        by_id = {d.id: d for d in docs or []}
        out["source_list"] = [doc_out(by_id[i]) for i in r.source_ids or [] if i in by_id]
    return out


def doc_out(d: IntelDocument, with_content: bool = False) -> dict:
    o = {"id": d.id, "title": d.title, "url": d.url, "provider": d.provider, "source_name": d.source_name, "category": d.category, "kind": d.kind,
         "published": d.published, "retrieved_at": d.retrieved_at, "snippet": d.snippet[:600], "verification": d.verification,
         "confidence": d.confidence, "seen_count": d.seen_count, "meta": d.meta or {}, "fetched": bool(d.content)}
    if with_content:
        o["content"] = d.content
    return o


async def get_report(db: AsyncSession, rid: int) -> dict | None:
    r = await db.get(IntelReport, rid)
    if not r:
        return None
    docs = (await db.scalars(select(IntelDocument).where(IntelDocument.id.in_(r.source_ids or [0])))).all()
    return report_out(r, list(docs))


async def list_reports(db: AsyncSession, limit: int = 50) -> list[dict]:
    rows = (await db.scalars(select(IntelReport).order_by(IntelReport.id.desc()).limit(limit))).all()
    return [report_out(r, full=False) for r in rows]


async def search_knowledge(db: AsyncSession, query: str, limit: int = 20, category: str | None = None) -> list[dict]:
    """Søg i tidligere indsamlet viden: nøgleordsfilter i databasen, derefter rangering på tekstlighed."""
    terms = search_terms(query, 8) or [query[:40]]
    conds = [f.ilike(f"%{t}%") for t in terms for f in (IntelDocument.title, IntelDocument.snippet, IntelDocument.content)]
    stmt = select(IntelDocument).where(or_(*conds))
    if category:
        stmt = stmt.where(IntelDocument.category == category)
    rows = (await db.scalars(stmt.order_by(IntelDocument.updated_at.desc()).limit(300))).all()
    scored = sorted(((similarity(query, f"{d.title} {d.snippet} {d.content[:3000]}") + 0.1 * d.confidence, d) for d in rows),
                    key=lambda t: t[0], reverse=True)
    out = []
    for s, d in scored[:limit]:
        o = doc_out(d)
        o["score"] = round(s, 3)
        out.append(o)
    return out


async def graph(db: AsyncSession, q: str = "", limit: int = 150) -> dict:
    stmt = select(IntelEdge).order_by(IntelEdge.id.desc()).limit(limit)
    if q:
        ids = (await db.scalars(select(IntelEntity.id).where(IntelEntity.name.ilike(f"%{q[:80]}%")).limit(50))).all()
        stmt = select(IntelEdge).where(or_(IntelEdge.src_id.in_(ids or [0]), IntelEdge.dst_id.in_(ids or [0]))).limit(limit)
    edges = (await db.scalars(stmt)).all()
    ent_ids = {e.src_id for e in edges} | {e.dst_id for e in edges}
    ents = (await db.scalars(select(IntelEntity).where(IntelEntity.id.in_(ent_ids or {0})))).all()
    return {"nodes": [{"id": e.id, "name": e.name, "kind": e.kind} for e in ents],
            "edges": [{"id": e.id, "src": e.src_id, "dst": e.dst_id, "relation": e.relation, "confirmed": e.confirmed, "evidence": e.evidence} for e in edges],
            "counts": {"entities": await db.scalar(select(func.count(IntelEntity.id))), "relations": await db.scalar(select(func.count(IntelEdge.id)))}}


async def purge_expired(db: AsyncSession) -> dict:
    """Sletter alt, hvis opbevaringstid er udløbet, samt entiteter uden relationer. Kører for den aktuelle bruger."""
    now = _now()
    a = (await db.execute(delete(IntelReport).where(IntelReport.expires_at.is_not(None), IntelReport.expires_at < now))).rowcount
    b = (await db.execute(delete(IntelDocument).where(IntelDocument.expires_at.is_not(None), IntelDocument.expires_at < now))).rowcount
    await db.commit()
    return {"reports": a or 0, "documents": b or 0}


async def delete_report(db: AsyncSession, rid: int, with_sources: bool = False) -> bool:
    r = await db.get(IntelReport, rid)
    if not r:
        return False
    ids = list(r.source_ids or [])
    await db.delete(r)
    await db.flush()
    if with_sources and ids:           # kun kilder, som ingen anden rapport bruger
        others = (await db.scalars(select(IntelReport.source_ids))).all()
        used = {i for lst in others for i in (lst or [])}
        await db.execute(delete(IntelDocument).where(IntelDocument.id.in_([i for i in ids if i not in used] or [0])))
    await db.commit()
    return True


async def delete_all(db: AsyncSession) -> dict:
    counts = {}
    for M in (IntelEdge, IntelEntity, IntelReport, IntelDocument):
        counts[M.__tablename__] = (await db.execute(delete(M))).rowcount or 0
    await db.commit()
    return counts


async def runs_today(db: AsyncSession) -> int:
    start = _now().replace(hour=0, minute=0, second=0, microsecond=0)
    return await db.scalar(select(func.count(IntelReport.id)).where(IntelReport.created_at >= start)) or 0


async def stats(db: AsyncSession) -> dict:
    by_cat = dict((await db.execute(select(IntelDocument.category, func.count(IntelDocument.id)).group_by(IntelDocument.category))).all())
    by_ver = dict((await db.execute(select(IntelDocument.verification, func.count(IntelDocument.id)).group_by(IntelDocument.verification))).all())
    return {"reports": await db.scalar(select(func.count(IntelReport.id))) or 0, "documents": sum(by_cat.values()),
            "by_category": by_cat, "by_verification": by_ver, "today": await runs_today(db)}
