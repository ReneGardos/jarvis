"""Tynd klient til Qdrant REST API + embeddings via Ollama."""
from __future__ import annotations

import uuid

import httpx

from app.core.config import get_settings

_s = get_settings()
COLLECTIONS = {"memories", "documents", "conversations", "research"}


def build_filter(flt: dict | None, user_id: int) -> dict:
    """Qdrant-filter der altid indeholder brugerens id (og ignorerer et forsøg på at sætte et andet)."""
    must = [{"key": k, "match": {"value": v}} for k, v in (flt or {}).items() if k != "user_id"]
    must.append({"key": "user_id", "match": {"value": user_id}})
    return {"must": must}


def point_id(kind: str, ref: str | int) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"jarvis/{kind}/{ref}"))


class VectorStore:
    def __init__(self):
        self.url = _s.qdrant_url.rstrip("/")
        self.headers = {"api-key": _s.qdrant_api_key} if _s.qdrant_api_key else {}
        self._dim: int | None = None

    @property
    def available(self) -> bool:
        """I skyen (serverless) kører der ingen lokal Qdrant/Ollama – så springer vi vektorsøgning over
        i stedet for at vente på en forbindelse der aldrig kommer."""
        if not self.url:
            return False
        local = any(h in self.url for h in ("localhost", "127.0.0.1", "://qdrant"))
        return not (_s.serverless and local)

    async def embed(self, texts: list[str]) -> list[list[float]]:
        from app.llm.registry import ollama
        # nomic-embed-text forventer task-præfikser
        return await ollama.embed(_s.ollama_embed_model, texts)

    async def ensure_collections(self) -> None:
        vec = (await self.embed(["dimension test"]))[0]
        self._dim = len(vec)
        async with httpx.AsyncClient(timeout=30, headers=self.headers) as c:
            for name in COLLECTIONS:
                r = await c.get(f"{self.url}/collections/{name}")
                if r.status_code == 404:
                    await c.put(f"{self.url}/collections/{name}",
                                json={"vectors": {"size": self._dim, "distance": "Cosine"}})

    async def upsert(self, collection: str, items: list[tuple[str, str, dict]], *, user_id: int) -> None:
        """items: (id, tekst, payload). user_id er påkrævet og gemmes på hvert punkt (brugerisolation)."""
        if not isinstance(user_id, int):
            raise ValueError("user_id er påkrævet")
        if not items or not self.available:
            return
        vecs = await self.embed([f"search_document: {t}" for _, t, _ in items])
        points = [{"id": pid, "vector": v, "payload": {**p, "user_id": user_id, "text": t[:4000]}}
                  for (pid, t, p), v in zip(items, vecs)]
        async with httpx.AsyncClient(timeout=60, headers=self.headers) as c:
            r = await c.put(f"{self.url}/collections/{collection}/points?wait=true", json={"points": points})
            r.raise_for_status()

    async def search(self, collection: str, query: str, limit: int = 8, flt: dict | None = None, *, user_id: int) -> list[dict]:
        """Søger KUN i brugerens egne punkter – user_id er påkrævet og kan ikke overskrives af flt."""
        if not isinstance(user_id, int):
            raise ValueError("user_id er påkrævet")
        if not self.available:
            raise RuntimeError("Vektorsøgning er ikke tilgængelig her")
        vec = (await self.embed([f"search_query: {query}"]))[0]
        body = {"vector": vec, "limit": limit, "with_payload": True, "filter": build_filter(flt, user_id)}
        async with httpx.AsyncClient(timeout=30, headers=self.headers) as c:
            r = await c.post(f"{self.url}/collections/{collection}/points/search", json=body)
            r.raise_for_status()
            return [{"id": h["id"], "score": h["score"], **h.get("payload", {})} for h in r.json()["result"]]

    async def delete(self, collection: str, ids: list[str] | None = None, flt: dict | None = None, *, user_id: int | None = None) -> None:
        if ids:
            body: dict = {"points": ids}
        else:
            if not isinstance(user_id, int):
                raise ValueError("user_id er påkrævet ved sletning med filter")
            body = {"filter": build_filter(flt, user_id)}
        if not self.available:
            return
        async with httpx.AsyncClient(timeout=30, headers=self.headers) as c:
            await c.post(f"{self.url}/collections/{collection}/points/delete?wait=true", json=body)

    async def snapshot_all(self) -> list[str]:
        names = []
        async with httpx.AsyncClient(timeout=300, headers=self.headers) as c:
            for col in COLLECTIONS:
                r = await c.post(f"{self.url}/collections/{col}/snapshots")
                if r.status_code == 200:
                    names.append(f"{col}/{r.json()['result']['name']}")
        return names


vectors = VectorStore()
