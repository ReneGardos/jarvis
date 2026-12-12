"""Hukommelsessystem: lagring, søgning, automatisk udtræk, konsolidering og oprydning."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import delete, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.tenant import tenant_of
from app.db.models import Memory, Message, User
from app.memory import embedder, scoring, textsearch
from app.memory.vectorstore import point_id, vectors

log = logging.getLogger("jarvis.memory")


class MemoryService:
    async def add(self, db: AsyncSession, kind: str, content: str, importance: float = 0.5, *,
                  tags: list[str] | None = None, conversation_id: int | None = None,
                  project_id: int | None = None, tier: str | None = None, pinned: bool = False,
                  status: str = "active", source: str = "user") -> Memory:
        """Gemmer et minde. Findes den samme oplysning allerede (samme type), opdateres den i stedet for at
        blive gemt to gange; resultatet har så attributten deduplicated=True."""
        dup = await self.find_duplicate(db, kind, content)
        if dup is not None:
            dup.importance = max(dup.importance, importance)
            merged = list(dict.fromkeys([*(dup.tags or []), *(tags or [])]))[:10]
            # sikkerheden går kun op: en antagelse gør aldrig et sagt minde usikkert, men siger brugeren det, er det bekræftet
            keep = scoring.is_assumption(dup.tags) and scoring.is_assumption(tags)
            dup.tags = merged if keep else scoring.confirm_tags(merged)
            dup.pinned = dup.pinned or pinned
            if status == "active" and dup.status == "pending":
                dup.status = "active"
            if dup.tier == "short" and scoring.should_promote(dup.importance, dup.access_count, dup.kind):
                dup.tier, dup.expires_at = "long", None
            dup.updated_at = datetime.now(timezone.utc)
            await db.commit()
            dup.deduplicated = True  # type: ignore[attr-defined]
            return dup
        now = datetime.now(timezone.utc)
        tier = tier or scoring.initial_tier(kind, importance)
        m = Memory(kind=kind, content=content, importance=importance, tags=tags or [], tier=tier,
                   source_conversation_id=conversation_id, project_id=project_id, pinned=pinned,
                   status=status, source=source,
                   expires_at=None if tier == "long" else now + scoring.SHORT_TTL)
        db.add(m)
        await db.commit()
        await db.refresh(m)
        m.deduplicated = False  # type: ignore[attr-defined]
        await self._index(m)
        await self._embed(db, [m])
        return m

    @staticmethod
    def _fresh():
        """Ikke udløbet (fastgjorte minder udløber aldrig)."""
        return or_(Memory.expires_at.is_(None), Memory.pinned.is_(True), Memory.expires_at > datetime.now(timezone.utc))

    async def find_duplicate(self, db: AsyncSession, kind: str, content: str) -> Memory | None:
        terms = textsearch.search_terms(content, 6)
        q = select(Memory).where(Memory.kind == kind, Memory.superseded_by.is_(None), Memory.status != "rejected")
        if terms:
            q = q.where(or_(*[Memory.content.ilike(f"%{t}%") for t in terms]))
        for m in (await db.scalars(q.limit(100))).all():
            if textsearch.is_duplicate(content, m.content):
                return m
        return None

    async def _index(self, m: Memory) -> None:
        if not vectors.available:
            return
        try:
            await vectors.upsert("memories", [(point_id("memory", m.id), m.content,
                                               {"memory_id": m.id, "kind": m.kind, "tier": m.tier})], user_id=m.user_id)
        except Exception as e:  # Qdrant/Ollama nede: hukommelsen gemmes stadig i Postgres
            log.warning("Kunne ikke indeksere minde %s: %s", m.id, e)

    async def _embed(self, db: AsyncSession, items: list[Memory]) -> int:
        """Semantisk vektor i Postgres (altid, når der er en nøgle – Qdrant er kun et valgfrit ekstra). Fejler stille."""
        if not items or not embedder.available():
            return 0
        key = await embedder.api_key(db)
        if not key:
            return 0
        try:
            vecs = await embedder.embed_texts([m.content for m in items], key)
        except Exception as e:  # noqa: BLE001
            log.warning("Embeddings fejlede (%s) – bruger nøgleordssøgning", type(e).__name__)
            return 0
        tag = embedder.model_tag()
        for m, v in zip(items, vecs):
            m.embedding, m.embed_model = v, tag
        await db.commit()
        for m in items:          # updated_at sættes af databasen – hent den, så objektet kan læses uden I/O bagefter
            await db.refresh(m)
        return len(vecs)

    async def _semantic(self, db: AsyncSession, query: str, kind: str | None, limit: int) -> dict[int, float]:
        """{minde-id: lighed} fra vektorerne i Postgres. Tom ved fejl eller når der ingen nøgle er."""
        if not embedder.available():
            return {}
        key = await embedder.api_key(db)
        if not key:
            return {}
        # Baggrundskørslen (hjerteslaget) kan være forsinket i timevis på GitHubs gratis plan – derfor får nye/gamle
        # minder uden vektor også en her, lidt ad gangen, så semantisk søgning virker med det samme.
        try:
            await self.backfill(db, batch=16)
        except Exception as e:  # noqa: BLE001
            log.info("Vektor-opfyldning ved søgning sprunget over (%s)", type(e).__name__)
        try:
            qv = (await embedder.embed_texts([query], key, task="RETRIEVAL_QUERY", timeout=5.0))[0]
        except Exception as e:  # noqa: BLE001
            log.warning("Embedding af søgning fejlede (%s)", type(e).__name__)
            return {}
        q = select(Memory.id, Memory.embedding).where(
            Memory.superseded_by.is_(None), Memory.status == "active", self._fresh(),
            Memory.embed_model == embedder.model_tag())
        if kind:
            q = q.where(Memory.kind == kind)
        rows = [(i, v) for i, v in (await db.execute(q.limit(5000))).all()]
        return embedder.rank(qv, rows, limit=limit * 3)

    async def update(self, db: AsyncSession, memory_id: int, **fields) -> Memory | None:
        m = await db.get(Memory, memory_id)
        if not m:
            return None
        for k, v in fields.items():
            if v is not None and hasattr(m, k):
                setattr(m, k, v)
        if fields.get("content") is not None or fields.pop("confirm", None):   # brugeren rettede eller bekræftede det
            m.tags = scoring.confirm_tags(m.tags)
        if fields.get("tier") == "long":
            m.expires_at = None
        await db.commit()
        await db.refresh(m)
        await self._index(m)
        if fields.get("content") is not None:
            await self._embed(db, [m])
        return m

    async def delete(self, db: AsyncSession, memory_id: int) -> bool:
        m = await db.get(Memory, memory_id)
        if not m:
            return False
        await db.delete(m)
        await db.commit()
        try:
            await vectors.delete("memories", ids=[point_id("memory", memory_id)])
        except Exception as e:
            log.warning("Vektor for minde %s blev ikke slettet: %s", memory_id, e)
        return True

    async def search(self, db: AsyncSession, query: str, limit: int = 8, kind: str | None = None) -> list[Memory]:
        """Semantisk søgning når vektordatabasen kører; ellers nøgleordssøgning med bøjninger og delord.
        Kun aktive (godkendte), ikke-erstattede minder."""
        sims: dict[int, float] = {}
        if vectors.available:
            try:
                hits = await vectors.search("memories", query, limit=limit * 3, flt={"kind": kind} if kind else None,
                                            user_id=tenant_of(db))
                sims = {int(h["memory_id"]): h["score"] for h in hits if "memory_id" in h}
            except Exception as e:
                log.warning("Vektorsøgning fejlede, bruger nøgleordssøgning: %s", e)
        if sims:
            rows = (await db.scalars(select(Memory).where(Memory.id.in_(list(sims)), Memory.superseded_by.is_(None),
                                                          Memory.status == "active", self._fresh()))).all()
        else:
            # Uden Qdrant: nøgleord (bøjninger, delord) + betydning (vektorer i Postgres) – det bedste af de to tæller
            sem = await self._semantic(db, query, kind, limit)
            terms = textsearch.search_terms(query)
            rows = []
            if terms:
                q = select(Memory).where(Memory.superseded_by.is_(None), Memory.status == "active", self._fresh(),
                                         or_(*[Memory.content.ilike(f"%{t}%") for t in terms]))
                if kind:
                    q = q.where(Memory.kind == kind)
                rows = list((await db.scalars(q.limit(300))).all())
            sims = {m.id: textsearch.similarity(query, m.content + " " + " ".join(m.tags or [])) for m in rows}
            rows = [m for m in rows if sims[m.id] >= 0.3]
            have = {m.id for m in rows}
            extra = [i for i in sem if i not in have]
            if extra:
                rows += list((await db.scalars(select(Memory).where(Memory.id.in_(extra)))).all())
            for i, v in sem.items():
                sims[i] = max(sims.get(i, 0.0), v)
            if not rows:
                return []
        ranked = sorted(rows, key=lambda m: scoring.rank_score(scoring.Candidate(
            m.id, sims[m.id], m.importance, m.tier, m.last_accessed, m.created_at, m.pinned)), reverse=True)[:limit]
        now = datetime.now(timezone.utc)
        for m in ranked:
            m.access_count += 1
            m.last_accessed = now
            if m.tier == "short" and scoring.should_promote(m.importance, m.access_count, m.kind):
                m.tier, m.expires_at = "long", None
        if ranked:
            await db.commit()
            for m in ranked:  # updated_at sættes af databasen ved commit – hent den, så den kan læses uden I/O
                await db.refresh(m)
        return ranked

    async def context_block(self, db: AsyncSession, query: str, limit: int = 8) -> str:
        """Tekstblok der indsættes i systemprompten, så assistenten bruger relevante minder aktivt."""
        pinned = (await db.scalars(select(Memory).where(Memory.pinned.is_(True), Memory.superseded_by.is_(None),
                                                        Memory.status == "active").limit(10))).all()
        found = await self.search(db, query, limit=limit)
        seen, lines = set(), []
        for m in [*pinned, *found]:
            if m.id in seen:
                continue
            seen.add(m.id)
            lines.append(scoring.context_line(m.kind, m.id, m.content, m.source, m.tags))
        return ("Relevante ting du husker om brugeren:\n" + "\n".join(lines)) if lines else ""

    async def extract_from_conversation(self, db: AsyncSession, conversation_id: int, llm_call) -> list[Memory]:
        """Kaldes efter hver samtaletur. llm_call(prompt)->str bruger en billig lokal model."""
        msgs = (await db.scalars(select(Message).where(Message.conversation_id == conversation_id)
                                 .order_by(Message.id.desc()).limit(6))).all()
        msgs = list(reversed(msgs))
        dialogue = "\n".join(f"{m.role.upper()}: {m.content[:1500]}" for m in msgs if m.role in ("user", "assistant"))
        if not dialogue.strip():
            return []
        last_user = next((m.content for m in reversed(msgs) if m.role == "user"), "")
        existing = await self.search(db, last_user, limit=6) if last_user else []
        ex_txt = "\n".join(f"#{m.id} ({m.kind}): {m.content}" for m in existing) or "(ingen)"
        raw = await llm_call(scoring.EXTRACTION_PROMPT.format(existing=ex_txt, dialogue=dialogue))
        status = "pending" if await self.review_enabled(db) else "active"
        created = []
        for item in scoring.parse_extraction(raw):
            said = item["said"]
            tags = item["tags"] if said else [*item["tags"], scoring.ASSUMED]
            imp = item["importance"] if said else round(item["importance"] * 0.7, 3)     # antagelser vejer mindre
            new = await self.add(db, item["kind"], item["content"], imp, tags=tags,
                                 conversation_id=conversation_id, status=status, source="auto")
            # en antagelse må aldrig erstatte noget, brugeren selv har sagt
            if said and item["replaces"] and status == "active" and item["replaces"] != new.id:
                await db.execute(update(Memory).where(Memory.id == item["replaces"]).values(superseded_by=new.id))
                await db.commit()
            created.append(new)
        return created

    async def review_enabled(self, db: AsyncSession) -> bool:
        """Brugerens valg: skal automatisk udtrukne minder godkendes, før assistenten bruger dem?"""
        uid = tenant_of(db)
        u = await db.get(User, uid) if uid else None
        return bool(u and (u.preferences or {}).get("memory_review"))

    async def maintenance(self, db: AsyncSession) -> dict:
        """Daglig oprydning: slet udløbet korttidshukommelse og erstattede minder ældre end 30 dage."""
        now = datetime.now(timezone.utc)
        expired = (await db.scalars(select(Memory.id).where(Memory.tier == "short", Memory.expires_at < now,
                                                             Memory.pinned.is_(False)))).all()
        if expired:
            await db.execute(delete(Memory).where(Memory.id.in_(expired)))
            await db.commit()
            try:
                await vectors.delete("memories", ids=[point_id("memory", i) for i in expired])
            except Exception:
                pass
        return {"expired_removed": len(expired), "embedded": await self.backfill(db)}

    async def backfill(self, db: AsyncSession, batch: int = 64) -> int:
        """Giver ældre minder (og minder fra før en modelskift) en vektor – lidt ad gangen i hvert hjerteslag."""
        if not embedder.available():
            return 0
        todo = (await db.scalars(select(Memory).where(Memory.superseded_by.is_(None), Memory.status != "rejected",
                                                      Memory.embed_model != embedder.model_tag())
                                 .order_by(Memory.id.desc()).limit(batch))).all()
        return await self._embed(db, list(todo))


memory_service = MemoryService()
