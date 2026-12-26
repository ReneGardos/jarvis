"""Teknik-agentens værktøjer: slå op i det, Jarvis har lært om maskiner, apparater og bygningsdele. Styrer intet udstyr."""
from __future__ import annotations


def register(reg):
    from app.core.policy import Risk

    @reg("engineering_search", "Søg i Jarvis' tekniske viden: produkter, dele, specifikationer, typiske fejl og tidligere reparationer. Hver oplysning har en status "
         "(Efterprøvet, Fra fabrikanten, Én kilde, AI-antagelse …), som skal følge med i svaret.", {"query": "hvad der søges efter", "object_id": "kun viden om denne ting (valgfri)"},
         Risk.READ, taints=True)
    async def _search(ctx, a: dict):
        from app.engineering import store
        q = str(a.get("query") or "").strip()[:300]
        oid = int(a["object_id"]) if str(a.get("object_id") or "").isdigit() else None
        rows = await store.search(ctx.db, q, object_id=oid, limit=15)
        for r in rows:
            for e in r["evidence"][:1]:
                if e.get("url"):
                    ctx.sources.append({"title": e["title"], "url": e["url"]})
        return {"objects": await store.find_objects(ctx.db, q, 8),
                "knowledge": [{"object": r["object"], "component": r["component"], "kind": r["kind_label"], "name": r["name"], "text": r["text"], "status": r["status_label"],
                               "sources": [e.get("url") or e.get("title") for e in r["evidence"][:2]]} for r in rows]}

    @reg("engineering_object", "Hent alt, Jarvis ved om én ting: dele, virkemåde, dokumenter og tidligere fejl.", {"object_id": "tingens id fra engineering_search"}, Risk.READ, taints=True)
    async def _object(ctx, a: dict):
        from app.engineering import store
        o = await store.get_object(ctx.db, int(a["object_id"]))
        if not o:
            raise ValueError("Tingen findes ikke")
        return {k: o[k] for k in ("id", "name", "type", "status_label", "confidence", "summary", "safety")} | {
            "how_it_works": (o["system"] or {}).get("explanation", ""), "components": [c["name"] for c in o["components"]],
            "facts": [f"{f['component'] + ': ' if f['component'] else ''}{f['kind_label']} {f['name']}: {f['text']} [{f['status_label']}]" for f in o["facts"][:60]],
            "documents": [{"title": d["title"], "url": d["url"], "type": d["doc_label"], "origin": d["origin"]} for d in o["documents"][:12]],
            "earlier_faults": [{"symptom": d["symptom"], "cause": d["cause"], "outcome": d["outcome_label"]} for d in o["diagnoses"] if d["cause"]]}

    @reg("engineering_diagnose", "Find mulige årsager til en fejl på en ting, Jarvis kender. Resultatet er hypoteser, aldrig en bekræftet diagnose.",
         {"object_id": "tingens id", "symptom": "hvad der er galt"}, Risk.WRITE_LOCAL, taints=True)
    async def _diagnose(ctx, a: dict):
        from app.engineering import service, store
        d = store.diagnosis_out(await service.diagnose_object(ctx.db, int(a["object_id"]), str(a.get("symptom") or "")[:1500]))
        return {"diagnosis_id": d["id"], "causes": [{k: c[k] for k in ("name", "component", "level_label", "likelihood", "why", "distinguish", "checks", "professional_checks")} for c in d["causes"]],
                "questions": d["questions"], "safety": d["safety"]}
