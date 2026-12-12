"""Gratis embeddings til semantisk hukommelse direkte i Postgres (når der ingen Qdrant/Ollama er – fx på Vercel).

Bruger Googles gratis embedding-model (gemini-embedding-001) med 256 dimensioner, så hver vektor fylder ca. 2,5 KB som
JSON i `memories.embedding`. Ligheden regnes i Python over brugerens egne minder (få tusinde rækker er ingen sag).
Kan senere skiftes til egen AI-server eller pgvector uden at røre resten: kun `embed_texts` og `MODEL` kender udbyderen.
Fejler kaldet (ingen nøgle, loft, netværk), falder hukommelsen tilbage til nøgleordssøgning – den går aldrig i stå.
"""
from __future__ import annotations

import math
import time

import httpx

MODEL = "gemini-embedding-001"
DIM = 256
URL = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:batchEmbedContents"
BATCH = 64
SEM_MIN = 0.62          # under denne cosinus-lighed regnes et minde ikke som relevant
_cooldown_until = 0.0   # efter en fejl (fx loft) prøves der ikke igen i 5 minutter – søgningen skal være hurtig


def model_tag() -> str:
    return f"{MODEL}:{DIM}"


def cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def normalize(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v))
    return [round(x / n, 6) for x in v] if n else v


def rank(query_vec: list[float], rows: list[tuple[int, list | None]], *, minimum: float = SEM_MIN,
         limit: int = 24) -> dict[int, float]:
    """(id, vektor) → {id: lighed} for de bedste over minimum. Ren funktion."""
    scored = [(i, cosine(query_vec, v)) for i, v in rows if isinstance(v, list) and v]
    scored = [(i, s) for i, s in scored if s >= minimum]
    scored.sort(key=lambda t: t[1], reverse=True)
    return dict(scored[:limit])


def available() -> bool:
    return time.time() >= _cooldown_until


async def embed_texts(texts: list[str], key: str, *, task: str = "RETRIEVAL_DOCUMENT",
                      transport: httpx.AsyncBaseTransport | None = None, timeout: float = 8.0) -> list[list[float]]:
    """Tekster → normaliserede vektorer. Kaster ved fejl (kalderen falder tilbage). task: RETRIEVAL_DOCUMENT/RETRIEVAL_QUERY."""
    global _cooldown_until
    if not key:
        raise RuntimeError("ingen Gemini-nøgle")
    out: list[list[float]] = []
    try:
        async with httpx.AsyncClient(timeout=timeout, transport=transport) as c:
            for i in range(0, len(texts), BATCH):
                chunk = texts[i:i + BATCH]
                body = {"requests": [{"model": f"models/{MODEL}", "content": {"parts": [{"text": t[:6000]}]},
                                      "taskType": task, "outputDimensionality": DIM} for t in chunk]}
                r = await c.post(URL, params={"key": key}, json=body)
                r.raise_for_status()
                embs = r.json().get("embeddings") or []
                if len(embs) != len(chunk):
                    raise RuntimeError("forkert antal vektorer i svaret")
                out += [normalize([float(x) for x in e.get("values") or []]) for e in embs]
    except Exception:
        _cooldown_until = time.time() + 300
        raise
    return out


async def api_key(db) -> str:
    """Serverens Gemini-nøgle: miljøvariablen først, ellers den krypterede nøgle i databasen."""
    from app.core.config import get_settings
    s = get_settings()
    if s.gemini_api_key:
        return s.gemini_api_key
    try:
        from sqlalchemy import select

        from app.core.security import SecretVault
        from app.db.models import Secret
        row = await db.scalar(select(Secret).where(Secret.name == "gemini_api_key"))
        return SecretVault(s.master_key).decrypt(row.ciphertext) if row else ""
    except Exception:
        return ""
