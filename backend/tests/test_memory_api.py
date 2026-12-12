"""Trin 5 over HTTP mod Postgres: søgning uden vektordatabase, dubletter, godkendelse, eksport og isolation."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from datetime import datetime, timedelta, timezone  # noqa: E402

from sqlalchemy import select  # noqa: E402

from app.db.models import Conversation, Message, User  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session, user_session  # noqa: E402
from app.memory.service import memory_service  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811


async def add(c, h, content, kind="fact", **kw):
    r = await c.post("/api/memory", json={"content": content, "kind": kind, **kw}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_keyword_search_finds_inflections_and_stays_private(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            await add(c, a, "René driver Success Cleaning ApS med erhvervsrengøring og vinduespolering")
            await add(c, a, "Sønnen hedder Phillip", kind="person")
            hits = (await c.get("/api/memory", params={"q": "hvilket firma driver René?"}, headers=a)).json()
            assert [h["content"][:4] for h in hits] == ["René"]
            assert (await c.get("/api/memory", params={"q": "vinduespolering"}, headers=a)).json()
            assert (await c.get("/api/memory", params={"q": "fodboldkamp"}, headers=a)).json() == []
            # B finder intet af A's
            assert (await c.get("/api/memory", params={"q": "vinduespolering"}, headers=b)).json() == []
            assert (await c.get("/api/memory/export", headers=b)).json() == {"memories": []}
            assert len((await c.get("/api/memory/export", headers=a)).json()["memories"]) == 2
    run(scenario())


def test_duplicates_update_instead_of_piling_up(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            m1 = await add(c, a, "René spiser ikke fisk.", kind="preference", importance=0.5, tags=["mad"])
            m2 = await add(c, a, "rené spiser ikke fisk", kind="preference", importance=0.9, tags=["kost"])
            assert m2["id"] == m1["id"] and m2["deduplicated"] is True
            assert m2["importance"] == 0.9 and set(m2["tags"]) == {"mad", "kost"}
            m3 = await add(c, a, "René spiser ikke hytteost", kind="preference")
            assert m3["id"] != m1["id"]
            # B's identiske minde er hans eget, ikke en dublet af A's
            mb = await add(c, b, "René spiser ikke fisk.", kind="preference")
            assert mb["deduplicated"] is False and mb["id"] != m1["id"]
            assert len((await c.get("/api/memory", headers=a)).json()) == 2
    run(scenario())


def test_review_mode_keeps_auto_memories_out_until_approved(users):
    admin, a, _ = users

    async def scenario():
        async with client() as c:
            assert (await c.put("/api/memory/settings", json={"review": True}, headers=a)).json() == {"review": True}
            assert (await c.get("/api/memory/settings", headers=a)).json() == {"review": True}
            assert (await c.get("/api/memory/settings", headers=admin)).json() == {"review": False}
        async with system_session(SessionLocal) as db:
            uid = await db.scalar(select(User.id).where(User.email == "a@jarvis.test"))
        async with user_session(SessionLocal, uid) as db:
            conv = Conversation(title="t")
            db.add(conv)
            await db.commit()
            db.add_all([Message(conversation_id=conv.id, role="user", content="Jeg har købt en ny varebil, en Ford Transit"),
                        Message(conversation_id=conv.id, role="assistant", content="Noteret.")])
            await db.commit()

            async def llm(prompt):
                return '{"memories": [{"kind": "fact", "content": "René har en Ford Transit varebil", "importance": 0.6}]}'
            created = await memory_service.extract_from_conversation(db, conv.id, llm)
            assert [m.status for m in created] == ["pending"] and created[0].source == "auto"
            assert "Ford" not in await memory_service.context_block(db, "hvilken varebil har jeg?")
        async with client() as c:
            assert (await c.get("/api/memory", params={"q": "varebil"}, headers=a)).json() == []
            pend = (await c.get("/api/memory", params={"status": "pending"}, headers=a)).json()
            assert len(pend) == 1 and (await c.get("/api/memory/stats", headers=a)).json()["pending"] == 1
            assert (await c.post(f"/api/memory/{pend[0]['id']}/approve", headers=admin)).status_code == 404  # ikke ejers
            assert (await c.post(f"/api/memory/{pend[0]['id']}/approve", headers=a)).json()["status"] == "active"
            assert (await c.get("/api/memory", params={"q": "varebil"}, headers=a)).json()[0]["content"].startswith("René har")
        async with user_session(SessionLocal, uid) as db:
            assert "Ford Transit" in await memory_service.context_block(db, "hvilken varebil har jeg?")
    run(scenario())


def test_reject_deletes_and_is_scoped(users):
    _, a, b = users

    async def scenario():
        async with client() as c:
            m = await add(c, a, "Midlertidig note om noget")
            assert (await c.post(f"/api/memory/{m['id']}/reject", headers=b)).status_code == 404
            assert (await c.post(f"/api/memory/{m['id']}/reject", headers=a)).json() == {"ok": True}
            assert (await c.get("/api/memory/export", headers=a)).json() == {"memories": []}
    run(scenario())


def test_assumptions_are_marked_confirmed_and_expired_ones_unused(users):
    _, a, _ = users

    async def scenario():
        async with system_session(SessionLocal) as db:
            uid = await db.scalar(select(User.id).where(User.email == "a@jarvis.test"))
        async with user_session(SessionLocal, uid) as db:
            conv = Conversation(title="t")
            db.add(conv)
            await db.commit()
            db.add_all([Message(conversation_id=conv.id, role="user", content="Jeg skal køre til Aarhus med varebilen i morgen"),
                        Message(conversation_id=conv.id, role="assistant", content="God tur.")])
            await db.commit()
            told = await memory_service.add(db, "fact", "René bor i Viborg", 0.8)

            async def llm(prompt):
                return ('{"memories": [{"kind": "fact", "content": "René arbejder som håndværker", "importance": 0.6, "said": false},'
                        f' {{"kind": "fact", "content": "René bor i Aarhus", "importance": 0.6, "said": false, "replaces": {told.id}}}]}}')
            guess, other = await memory_service.extract_from_conversation(db, conv.id, llm)
            assert "antagelse" in guess.tags and guess.importance == 0.42
            await db.refresh(told)
            assert told.superseded_by is None                        # en antagelse erstatter aldrig det, brugeren selv sagde
            block = await memory_service.context_block(db, "hvad arbejder René med som håndværker")
            assert "René arbejder som håndværker (antagelse – ikke bekræftet)" in block, block
            old = await memory_service.add(db, "task", "Ring til tømreren om tagrenden", 0.2)
            old.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            await db.commit()
            assert "tømreren" not in await memory_service.context_block(db, "tømreren tagrenden")   # udløbet før oprydningen
        async with client() as c:
            row = (await c.patch(f"/api/memory/{guess.id}", json={"confirm": True}, headers=a)).json()
            assert row["assumption"] is False and "antagelse" not in row["tags"]
        async with user_session(SessionLocal, uid) as db:
            block = await memory_service.context_block(db, "hvad arbejder René med som håndværker")
            line = next(x for x in block.splitlines() if "René arbejder som håndværker" in x)
            assert line.endswith("René arbejder som håndværker (lært i en samtale)"), line             # bekræftet: ikke længere en antagelse
    run(scenario())


def test_semantic_search_in_postgres_without_qdrant(users, monkeypatch):
    """Uden Qdrant (som på Vercel): minder får en vektor, og en søgning finder dem på betydning – også uden fælles ord.
    Falsk embedder: ord → begreb (bil/mad/familie)."""
    from app.memory import embedder as E
    concepts = {"bil": 0, "tesla": 0, "kører": 0, "køretøj": 0, "mad": 1, "spiser": 1, "pizza": 1, "søn": 2, "phillip": 2, "barn": 2}

    async def fake_embed(texts, key, *, task="RETRIEVAL_DOCUMENT", transport=None, timeout=8.0):
        out = []
        for t in texts:
            v = [0.01, 0.01, 0.01]
            for w in t.lower().replace(".", " ").replace("?", " ").split():
                if w in concepts:
                    v[concepts[w]] += 1
            out.append(E.normalize(v))
        return out

    async def key(db):
        return "falsk-nøgle"
    monkeypatch.setattr(E, "embed_texts", fake_embed)
    monkeypatch.setattr(E, "api_key", key)
    monkeypatch.setattr(E, "_cooldown_until", 0.0)

    async def scenario():
        async with client() as c:
            await add(c, a, "René har en Tesla Model Y")
            await add(c, a, "Phillip er 12 år")
            await add(c, b, "Bents Tesla er rød")
            hits = (await c.get("/api/memory", params={"q": "hvilket køretøj har jeg?"}, headers=a)).json()
            assert [h["content"] for h in hits] == ["René har en Tesla Model Y"], hits
            kid = (await c.get("/api/memory", params={"q": "hvor gammel er min søn?"}, headers=a)).json()
            assert [h["content"] for h in kid] == ["Phillip er 12 år"], kid
            assert (await c.get("/api/memory", params={"q": "pizza"}, headers=a)).json() == []
            # B ser aldrig A's minder – heller ikke via vektorerne
            assert [h["content"] for h in (await c.get("/api/memory", params={"q": "køretøj"}, headers=b)).json()] == ["Bents Tesla er rød"]
        # Ældre minder uden vektor får én i hjerteslaget
        async with system_session(SessionLocal) as s:
            from app.db.models import Memory
            await s.execute(Memory.__table__.update().values(embed_model=""))
            await s.commit()
            done = 0
            for _ in range(20):
                n = await memory_service.backfill(s)
                done += n
                if n == 0:
                    break
            assert done >= 3 and await memory_service.backfill(s) == 0
    _, a, b = users
    run(scenario())
