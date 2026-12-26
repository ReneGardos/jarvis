"""Knowledge Management Agent: gem, forbind, find og ret teknisk viden. Alle tabeller er bruger-ejede (app/db/tenant.py)."""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import EngComponent, EngDiagnosis, EngFile, EngInvestigation, EngKnowledge, EngLog, EngObject, EngService, IntelDocument
from app.engineering import domains, identify, knowledge, safety, sourcing
from app.engineering.identify import code
from app.intel import store as intel
from app.memory import embedder
from app.memory.textsearch import normalize, search_terms, similarity

log = logging.getLogger("jarvis.engineering")
USER_BYTES = 150_000_000          # billeder og filer pr. bruger (databasen har et gratis loft)
DOCUMENTED = ("verified", "manufacturer", "corroborated", "single", "user")
CONFIRMED = ("verified", "manufacturer", "corroborated")
OUTCOME = {"open": "åben", "confirmed": "bekræftet", "solved": "løst", "not_solved": "ikke løst"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d) -> str | None:
    return d.isoformat() if d else None


# ---------------------------------------------------------------- visning
def fact_out(k: EngKnowledge, comp: dict[int, str] | None = None) -> dict:
    return {"id": k.id, "object_id": k.object_id, "component_id": k.component_id, "component": (comp or {}).get(k.component_id, ""), "kind": k.kind, "kind_label": knowledge.KINDS.get(k.kind, k.kind),
            "name": k.name, "text": k.text, "status": k.status, "status_label": knowledge.STATUS.get(k.status, ("Ukendt",))[0], "confidence": k.confidence, "evidence": k.evidence or [],
            "version": k.version, "superseded_by": k.superseded_by, "conflicts_with": k.conflicts_with, "updated_at": _iso(k.updated_at)}


def object_out(o: EngObject) -> dict:
    return {"id": o.id, "name": o.name, "type": o.object_type, "manufacturer": o.manufacturer, "model": o.model, "domain": o.domain,
            "domain_label": domains.DOMAINS.get(o.domain, domains.DOMAINS["general"]).name, "status": o.id_status, "status_label": identify.STATUS_LABEL.get(o.id_status, ""),
            "confidence": o.confidence, "summary": o.summary, "updated_at": _iso(o.updated_at), "researched_at": _iso(o.researched_at),
            "owned": o.owned or {}}


def diagnosis_out(d: EngDiagnosis) -> dict:
    return {"id": d.id, "object_id": d.object_id, "investigation_id": d.investigation_id, "symptom": d.symptom, **(d.result or {}), "plan": d.plan, "outcome": d.outcome,
            "outcome_label": OUTCOME.get(d.outcome, d.outcome), "cause": d.cause, "note": d.note, "created_at": _iso(d.created_at)}


async def _components(db: AsyncSession, object_id: int) -> list[EngComponent]:
    return list((await db.scalars(select(EngComponent).where(EngComponent.object_id == object_id).order_by(EngComponent.id))).all())


async def _facts(db: AsyncSession, object_id: int, *, old: bool = False) -> list[EngKnowledge]:
    q = select(EngKnowledge).where(EngKnowledge.object_id == object_id).order_by(EngKnowledge.id)
    return list((await db.scalars(q if old else q.where(EngKnowledge.status != "outdated"))).all())


async def get_object(db: AsyncSession, oid: int, *, history: bool = False) -> dict | None:
    o = await db.get(EngObject, oid)
    if not o:
        return None
    comps, facts = await _components(db, oid), await _facts(db, oid, old=history)
    names = {c.id: c.name for c in comps}
    docs = (await db.scalars(select(IntelDocument).where(IntelDocument.id.in_((o.doc_ids or [])[:60] or [0])))).all()
    invs = (await db.scalars(select(EngInvestigation).where(EngInvestigation.object_id == oid).order_by(EngInvestigation.id.desc()).limit(20))).all()
    diags = (await db.scalars(select(EngDiagnosis).where(EngDiagnosis.object_id == oid).order_by(EngDiagnosis.id.desc()).limit(20))).all()
    ident = {"manufacturer": o.manufacturer, "model": o.model}
    count = {}
    for f in facts:
        count[f.status] = count.get(f.status, 0) + 1
    return {**object_out(o), "system": o.system or {}, "components": [{"id": c.id, "name": c.name, "category": c.category, "seen": c.seen, "facts": sum(f.component_id == c.id for f in facts)} for c in comps],
            "facts": [fact_out(f, names) for f in facts], "counts": count,
            "documents": [{**{k: v for k, v in s.items() if k not in ("content", "snippet")}, "doc_label": sourcing.DOC_LABEL.get(s["doc_type"], "Dokument")}
                          for s in sourcing.order(sourcing.label([_doc_source(d) for d in docs], ident))],
            "investigations": [investigation_row(i) for i in invs], "diagnoses": [diagnosis_out(d) for d in diags], "related": await related(db, o, comps),
            "safety": safety.describe(safety.risks_for(o.object_type, o.name))}


async def get_component(db: AsyncSession, cid: int) -> dict | None:
    """En komponents profil, samlet af oplysningerne om den – hver med status og kilde."""
    c = await db.get(EngComponent, cid)
    if not c:
        return None
    o = await db.get(EngObject, c.object_id)
    facts = [fact_out(f, {c.id: c.name}) for f in await _facts(db, c.object_id) if f.component_id == c.id]
    comps = await _components(db, c.object_id)
    incoming = (await db.scalars(select(EngKnowledge).where(EngKnowledge.object_id == c.object_id, EngKnowledge.kind == "connection", EngKnowledge.status != "outdated",
                                                            func.lower(EngKnowledge.name) == c.name.lower()))).all()
    names = {x.id: x.name for x in comps}
    others = (await db.execute(select(EngComponent.id, EngObject.id, EngObject.name).join(EngObject, EngObject.id == EngComponent.object_id)
                               .where(EngComponent.key == c.key, EngComponent.object_id != c.object_id).limit(12))).all()
    return {"id": c.id, "name": c.name, "category": c.category, "seen": c.seen, "object": object_out(o),
            "profile": {k: [f for f in facts if f["kind"] == k] for k in knowledge.KINDS if any(f["kind"] == k for f in facts)},
            "used_by": [{"component": names.get(x.component_id, ""), "component_id": x.component_id, "text": x.text, "status": x.status} for x in incoming if x.component_id],
            "confidence": round(sum(f["confidence"] for f in facts) / len(facts), 2) if facts else 0.0,
            "same_kind_in": [{"component_id": a, "object_id": b, "object": n} for a, b, n in others]}


async def related(db: AsyncSession, o: EngObject, comps: list[EngComponent]) -> list[dict]:
    """Andre ting, Jarvis kender: samme delnummer (stærkt), ellers samme type eller fælles slags dele."""
    out: dict[int, dict] = {}
    parts = (await db.scalars(select(EngKnowledge).where(EngKnowledge.kind.in_(("part_number", "replacement")), EngKnowledge.status != "outdated").limit(1500))).all()
    mine = {code(p.text) for p in parts if p.object_id == o.id and len(code(p.text)) >= 5}
    for p in parts:
        if p.object_id != o.id and code(p.text) in mine:
            out[p.object_id] = {"why": f"Samme delnummer: {p.text[:60]}", "rank": 3}
    keys = [c.key for c in comps]
    rows = (await db.execute(select(EngComponent.object_id, func.count(EngComponent.id)).where(EngComponent.key.in_(keys or [""]), EngComponent.object_id != o.id)
                             .group_by(EngComponent.object_id).order_by(func.count(EngComponent.id).desc()).limit(8))).all()
    for oid, n in rows:
        if n >= 2:
            out.setdefault(oid, {"why": f"{n} dele af samme slags", "rank": 1})
    objs = (await db.scalars(select(EngObject).where(EngObject.id.in_(list(out) or [0])))).all()
    same = (await db.scalars(select(EngObject).where(EngObject.object_type == o.object_type, EngObject.object_type != "", EngObject.id != o.id).limit(6))).all()
    for x in same:
        out.setdefault(x.id, {"why": "Samme slags produkt", "rank": 2})
    by = {x.id: x for x in [*objs, *same]}
    return [{"id": i, "name": by[i].name, "why": v["why"]} for i, v in sorted(out.items(), key=lambda t: -t[1]["rank"]) if i in by][:8]


# ---------------------------------------------------------------- genbrug
def _doc_source(d: IntelDocument) -> dict:
    return {"doc_id": d.id, "title": d.title, "url": d.url, "snippet": d.snippet, "content": d.content, "published": d.published, "retrieved_at": d.retrieved_at, "provider": d.provider,
            "category": d.category, "confidence": d.confidence, "verification": d.verification, "source_name": d.source_name}


async def recall(db: AsyncSession, ident: dict, object_id: int | None = None) -> dict:
    """Hvad ved Jarvis allerede om denne ting? Bruges før der søges på nettet."""
    o = await db.get(EngObject, object_id) if object_id else None
    if o is None and (key := identify.key_of(ident)):
        o = await db.scalar(select(EngObject).where(EngObject.key == key))
    if o is None:
        return {}
    comps, facts = await _components(db, o.id), await _facts(db, o.id)
    names = {c.id: c.name for c in comps}
    docs = (await db.scalars(select(IntelDocument).where(IntelDocument.id.in_((o.doc_ids or [])[:12] or [0])))).all()
    diags = (await db.scalars(select(EngDiagnosis).where(EngDiagnosis.object_id == o.id, EngDiagnosis.outcome != "open").order_by(EngDiagnosis.id.desc()).limit(10))).all()
    age = (_now() - o.researched_at).days if o.researched_at else 999
    return {"object_id": o.id, "name": o.name, "summary": o.summary, "system": o.system or {}, "age_days": age, "documented": sum(f.status in DOCUMENTED for f in facts),
            "parts": [{"name": c.name, "category": c.category} for c in comps],
            "facts": [{"component": names.get(f.component_id, ""), "kind": f.kind, "name": f.name, "text": f.text, "status": f.status} for f in facts][:80],
            "sources": sourcing.order(sourcing.label([_doc_source(d) for d in docs], ident)),
            "history": [{"symptom": d.symptom, "cause": d.cause, "outcome": OUTCOME[d.outcome]} for d in diags if d.cause]}


# ---------------------------------------------------------------- gem
async def _object_for(db: AsyncSession, inv: EngInvestigation, ident: dict) -> EngObject:
    """Den række, undersøgelsen hører til. Bliver modellen først kendt senere, flyttes den foreløbige ting over på den rigtige."""
    key = identify.key_of(ident)
    cur = await db.get(EngObject, inv.object_id) if inv.object_id else None
    hit = await db.scalar(select(EngObject).where(EngObject.key == key)) if key else None
    if hit is not None:
        if cur is not None and cur.id != hit.id and cur.key.startswith("u:"):
            hit.owned = {**(cur.owned or {}), **(hit.owned or {})}
            for M in (EngInvestigation, EngDiagnosis, EngService, EngLog):
                for row in (await db.scalars(select(M).where(M.object_id == cur.id))).all():
                    row.object_id = hit.id
            await db.flush()
            await db.delete(cur)
        return hit
    if cur is not None and (cur.key.startswith("u:") or not key):
        if key:
            cur.key = key
        return cur
    o = EngObject(key=key or f"u:{uuid.uuid4().hex}", name=ident["name"][:250])
    db.add(o)
    await db.flush()
    return o


async def save_investigation(db: AsyncSession, inv: EngInvestigation, st: dict) -> dict:
    ident = st["identity"]
    o = await _object_for(db, inv, ident)
    new_object = o.confidence == 0 and not o.summary
    if ident["confidence"] >= o.confidence:
        o.name, o.object_type, o.manufacturer, o.model = ident["name"][:250], ident["type"][:120], ident["manufacturer"][:80], ident["model"][:80]
        o.domain, o.id_status, o.confidence = ident["domain"], ident["status"], ident["confidence"]
    if st["summary"] and (st["facts"] or not o.summary):
        o.summary = st["summary"]
    if st["system"] and st["steps"].get("system", {}).get("status") == "done":
        o.system = st["system"]
    geo = st.get("geometry") or (o.system or {}).get("geometry")
    if geo:
        o.system = {**(o.system or {}), "geometry": geo}
    inv.object_id, inv.title = o.id, o.name
    await db.flush()

    # Kilderne i den fælles vidensbase (samme tabel som Research, så de også kan findes derfra)
    web = [s for s in st["sources"] if s.get("origin") != "user" and s.get("provider") and s.get("url")]
    report_id = None
    if web and st["steps"].get("research", {}).get("status") == "done":
        rep = await intel.save_report(db, {"query": f"Teknik: {o.name}", "depth": "teknik", "categories": ["web"], "sources": web,
                                           "report": f"## Kort svar\n{st['summary'] or o.name}\n\nKilder fundet til undersøgelsen i Teknik."}, build_graph=False)
        report_id = rep.id
        for s, did in zip(web, rep.source_ids):
            s["doc_id"] = did
        o.doc_ids = list(dict.fromkeys([*rep.source_ids, *(o.doc_ids or [])]))[:60]
        o.researched_at = _now()
    ids = {s["url"]: s.get("doc_id") for s in web}

    comps = {c.key: c for c in await _components(db, o.id)}
    for p in st["parts"]:
        k = normalize(p["name"])[:100]
        if not k:
            continue
        if k not in comps:
            comps[k] = EngComponent(object_id=o.id, key=k, name=p["name"][:100], category=p.get("category", "")[:40])
            db.add(comps[k])
        comps[k].seen = bool(comps[k].seen or p.get("seen") or any(normalize(x["name"]) == k for x in ident.get("parts", [])))
        comps[k].category = comps[k].category or p.get("category", "")[:40]
    await db.flush()

    out = {"object_id": o.id, "new_object": new_object, "new": 0, "reinforced": 0, "superseded": 0, "conflicts": 0}
    changed: list[EngKnowledge] = []
    rows = await _facts(db, o.id)
    for f in st["facts"]:
        for e in f["evidence"]:
            e["doc_id"] = ids.get(e.get("url")) or e.get("doc_id")
        c = comps.get(normalize(f["component"])[:100]) if f["component"] else None
        act, row = await _apply(db, o.id, c.id if c else None, rows, f)
        if act in ("insert", "reinforce", "supersede", "conflict"):
            out[{"insert": "new", "reinforce": "reinforced", "supersede": "superseded", "conflict": "conflicts"}[act]] += 1
            if row is not None and act != "reinforce":
                changed.append(row)
    await db.flush()
    await _graph(db, o, list(comps.values()), rows, report_id)
    if st.get("diagnosis"):
        d = await db.scalar(select(EngDiagnosis).where(EngDiagnosis.investigation_id == inv.id, EngDiagnosis.outcome == "open").order_by(EngDiagnosis.id.desc()).limit(1))
        if d is None:
            d = EngDiagnosis(object_id=o.id, investigation_id=inv.id, symptom="")
            db.add(d)
        d.object_id, d.symptom, d.result = o.id, st["diagnosis"]["symptom"], {k: v for k, v in st["diagnosis"].items() if k != "symptom"}
        await db.flush()
        out["diagnosis_id"] = d.id
    await db.commit()
    await embed(db, changed, o, {c.id: c.name for c in comps.values()})
    return out


async def _apply(db: AsyncSession, oid: int, cid: int | None, rows: list[EngKnowledge], f: dict) -> tuple[str, EngKnowledge | None]:
    """Lægger én oplysning ind efter reglerne i knowledge.merge. Verificeret viden overskrives aldrig af noget svagere."""
    by_id = {r.id: r for r in rows}
    old = [{"id": r.id, "kind": r.kind, "name": r.name, "text": r.text, "status": r.status, "confidence": r.confidence, "evidence": r.evidence or []}
           for r in rows if r.component_id == cid and r.kind == f["kind"]]
    m = knowledge.merge(old, f)
    t = by_id.get(m["target"]["id"]) if m["target"] else None
    if m["action"] == "ignore":
        return "ignore", None
    if m["action"] == "reinforce":
        t.status, t.evidence, t.confidence = m["status"], m["evidence"], m["confidence"]
        return "reinforce", t
    row = EngKnowledge(object_id=oid, component_id=cid, kind=f["kind"], name=f.get("name", "")[:100], text=f["text"][:4000], status=f["status"], confidence=f["confidence"], evidence=f["evidence"],
                       version=1)
    db.add(row)
    if m["action"] == "supersede":
        row.version = (t.version or 1) + 1
        await db.flush()
        t.status, t.superseded_by, t.confidence = "outdated", row.id, knowledge.confidence("outdated")
    elif m["action"] == "conflict":
        row.conflicts_with = t.id
        await db.flush()
        t.conflicts_with = row.id
    else:
        await db.flush()
    rows.append(row)
    return m["action"], row


async def _graph(db: AsyncSession, o: EngObject, comps: list[EngComponent], facts: list[EngKnowledge], report_id: int | None) -> None:
    """Relationer i den fælles vidensgraf: produkt → del → funktion/fejl → kontrol/reparation."""
    me, names, edges = (o.name[:200], "product"), {c.id: c.name for c in comps}, []

    def link(a, b, rel, ok, ev=()):
        if a[0] and b[0] and a != b:
            edges.append({"src": a, "dst": b, "relation": rel, "confirmed": ok, "evidence_ids": [e["doc_id"] for e in ev if e.get("doc_id")]})
    if o.manufacturer:
        link(me, (o.manufacturer, "company"), "producent", o.id_status == "identified")
    for c in comps:
        mine = [f for f in facts if f.component_id == c.id and f.status in CONFIRMED]
        link(me, (c.name, "component"), "har_del", bool(mine) or c.seen, mine[0].evidence if mine else ())
    kinds = {"connection": ("component", "forbundet_med"), "failure": ("failure", "kan_fejle_med"), "diagnostic": ("procedure", "kontrolleres_ved"), "repair": ("procedure", "repareres_ved"),
             "function": ("concept", "har_funktion")}
    for f in facts:
        if f.kind in kinds and f.status != "outdated":
            kind, rel = kinds[f.kind]
            link((names[f.component_id], "component") if f.component_id in names else me, ((f.name if f.kind in ("connection", "failure") and f.name else f.text)[:200], kind), rel,
                 f.status in CONFIRMED, f.evidence or ())
    await intel._store_graph(db, edges, [], report_id)


# ---------------------------------------------------------------- søgning på betydning og ord
async def embed(db: AsyncSession, rows: list[EngKnowledge], o: EngObject | None = None, names: dict[int, str] | None = None) -> int:
    """Vektorer i Postgres (som hukommelsen). Fejler stille – så søges der kun på ord."""
    if not rows or db.info.get("mode") == "private" or not embedder.available():
        return 0
    try:
        key = await embedder.api_key(db)
        if not key:
            return 0
        rows = rows[:64]
        vec = await embedder.embed_texts([_text(r, o.name if o else "", (names or {}).get(r.component_id, "")) for r in rows], key)
        for r, v in zip(rows, vec):
            r.embedding, r.embed_model = v, embedder.model_tag()
        await db.commit()
        return len(rows)
    except Exception as e:  # noqa: BLE001
        log.info("Vektorer til teknisk viden sprunget over: %s", type(e).__name__)
        await db.rollback()
        return 0


def _text(k: EngKnowledge, obj: str, comp: str) -> str:
    return f"{obj} {comp} {knowledge.KINDS.get(k.kind, '')} {k.name}: {k.text}".strip()


async def search(db: AsyncSession, q: str, *, object_id: int | None = None, limit: int = 20) -> list[dict]:
    stmt = select(EngKnowledge, EngObject.name, EngComponent.name).join(EngObject, EngObject.id == EngKnowledge.object_id) \
        .outerjoin(EngComponent, EngComponent.id == EngKnowledge.component_id).where(EngKnowledge.status != "outdated")
    if object_id:
        stmt = stmt.where(EngKnowledge.object_id == object_id)
    terms = search_terms(q, 8)
    hit = or_(*[c.ilike(f"%{t}%") for t in terms for c in (EngKnowledge.text, EngKnowledge.name, EngObject.name, EngObject.object_type, EngComponent.name)]) if terms else None
    rows = {r[0].id: r for r in (await db.execute((stmt if hit is None else stmt.where(hit)).order_by(EngKnowledge.updated_at.desc()).limit(400))).all()}
    sem: dict[int, float] = {}
    if embedder.available() and db.info.get("mode") != "private" and await db.scalar(select(EngKnowledge.id).where(EngKnowledge.embed_model == embedder.model_tag()).limit(1)):
        try:
            vec = (await embedder.embed_texts([q[:1000]], await embedder.api_key(db), task="RETRIEVAL_QUERY", timeout=4.0))[0]
            all_rows = (await db.execute(stmt.where(EngKnowledge.embed_model == embedder.model_tag()).order_by(EngKnowledge.id.desc()).limit(3000))).all()
            sem = embedder.rank(vec, [(r[0].id, r[0].embedding) for r in all_rows], limit=limit)
            rows.update({r[0].id: r for r in all_rows if r[0].id in sem})
        except Exception as e:  # noqa: BLE001
            log.info("Søgning på betydning sprunget over: %s", type(e).__name__)
    scored = []
    for k, obj, comp in rows.values():
        s = max(similarity(q, _text(k, obj, comp or "")), sem.get(k.id, 0.0))
        if s > 0.15 or object_id:
            scored.append((s + 0.15 * k.confidence, k, obj, comp or ""))
    scored.sort(key=lambda t: t[0], reverse=True)
    return [{**fact_out(k), "object": obj, "component": comp, "score": round(s, 3)} for s, k, obj, comp in scored[:limit]]


async def find_objects(db: AsyncSession, q: str = "", limit: int = 60) -> list[dict]:
    rows = (await db.scalars(select(EngObject).order_by(EngObject.updated_at.desc()).limit(400))).all()
    if q:
        c = code(q)
        rows = [o for o in rows if similarity(q, f"{o.name} {o.object_type} {o.summary}") >= 0.5 or len(c) >= 3 and c in code(f"{o.manufacturer}{o.model}")]
    counts = dict((await db.execute(select(EngKnowledge.object_id, func.count(EngKnowledge.id)).where(EngKnowledge.status.in_(DOCUMENTED)).group_by(EngKnowledge.object_id))).all())
    return [{**object_out(o), "documented": counts.get(o.id, 0)} for o in rows[:limit]]


# ---------------------------------------------------------------- brugeren retter og bekræfter
async def review(db: AsyncSession, kid: int, correct: bool, note: str = "") -> dict | None:
    """Brugeren har selv set efter. Havde oplysningen en kilde, er den nu efterprøvet; ellers er den "oplyst af dig". Forkert → forældet (slettes ikke)."""
    k = await db.get(EngKnowledge, kid)
    if not k:
        return None
    if correct:
        sourced = any(e.get("origin") != "user" for e in k.evidence or [])
        k.evidence = [*(k.evidence or []), {"origin": "user", "title": "Kontrolleret af dig", "url": "", "retrieved_at": _now().isoformat(), "quote": note[:200]}][:12]
        k.status = "verified" if sourced else "user"
        k.confidence = knowledge.confidence(k.status, True)
        if k.conflicts_with and (o := await db.get(EngKnowledge, k.conflicts_with)):
            o.status, o.superseded_by, o.conflicts_with, o.confidence = "outdated", k.id, None, knowledge.confidence("outdated")
            k.conflicts_with = None
    else:
        k.status, k.confidence = "outdated", knowledge.confidence("outdated")
        k.evidence = [*(k.evidence or []), {"origin": "user", "title": "Afvist af dig", "url": "", "retrieved_at": _now().isoformat(), "quote": note[:200]}][:12]
        if k.conflicts_with and (o := await db.get(EngKnowledge, k.conflicts_with)):
            o.conflicts_with = None
            k.conflicts_with = None
    await db.commit()
    await db.refresh(k)
    return fact_out(k)


async def add_user_fact(db: AsyncSession, object_id: int, component_id: int | None, kind: str, name: str, text: str) -> dict:
    if not await db.get(EngObject, object_id):
        raise LookupError("Tingen findes ikke")
    if component_id is not None:
        c = await db.get(EngComponent, component_id)
        if not c or c.object_id != object_id:
            raise LookupError("Delen findes ikke")
    f = {"kind": kind, "name": name, "text": text, "status": "user", "confidence": knowledge.confidence("user", True), "judged": True,
         "evidence": [{"origin": "user", "title": "Oplyst af dig", "url": "", "retrieved_at": _now().isoformat(), "quote": ""}]}
    act, row = await _apply(db, object_id, component_id, await _facts(db, object_id), f)
    await db.commit()
    if row is not None:
        await db.refresh(row)
    return {"action": act, "fact": fact_out(row) if row is not None else None}


# ---------------------------------------------------------------- undersøgelser og filer
def investigation_row(i: EngInvestigation) -> dict:
    st = i.state or {}
    return {"id": i.id, "title": i.title, "question": i.question[:300], "status": i.status, "object_id": i.object_id, "images": len(st.get("images", [])),
            "cover": (st.get("images") or [None])[0], "created_at": _iso(i.created_at), "updated_at": _iso(i.updated_at)}


async def user_bytes(db: AsyncSession) -> int:
    return int(await db.scalar(select(func.coalesce(func.sum(EngFile.size), 0))) or 0)


async def delete_object(db: AsyncSession, oid: int) -> bool:
    o = await db.get(EngObject, oid)
    if not o:
        return False
    await db.execute(delete(EngKnowledge).where(EngKnowledge.object_id == oid))
    await db.delete(o)
    await db.commit()
    return True


async def stats(db: AsyncSession) -> dict:
    n = lambda M: db.scalar(select(func.count(M.id)))  # noqa: E731
    by = dict((await db.execute(select(EngKnowledge.status, func.count(EngKnowledge.id)).group_by(EngKnowledge.status))).all())
    return {"objects": await n(EngObject) or 0, "components": await n(EngComponent) or 0, "knowledge": sum(by.values()), "by_status": by, "investigations": await n(EngInvestigation) or 0,
            "solved": await db.scalar(select(func.count(EngDiagnosis.id)).where(EngDiagnosis.outcome == "solved")) or 0, "bytes": await user_bytes(db), "max_bytes": USER_BYTES}
