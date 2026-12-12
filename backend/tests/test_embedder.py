"""Semantisk hukommelse uden Qdrant: gratis embeddings + lighed i serveren (ingen net – falsk Google)."""
import asyncio
import json

import httpx
import pytest

from app.memory import embedder as E


def test_cosine_normalize_and_rank():
    assert E.cosine([1, 0], [1, 0]) == pytest.approx(1.0) and E.cosine([1, 0], [0, 1]) == 0.0
    assert E.cosine([], [1]) == 0.0 and E.cosine([1, 2], [1]) == 0.0
    v = E.normalize([3.0, 4.0])
    assert v == [0.6, 0.8]
    rows = [(1, [1.0, 0.0]), (2, [0.7, 0.7]), (3, [0.0, 1.0]), (4, None), (5, [])]
    r = E.rank([1.0, 0.0], rows, minimum=0.5)
    assert list(r) == [1, 2] and r[1] == pytest.approx(1.0)
    assert list(E.rank([1.0, 0.0], rows, minimum=0.0, limit=1)) == [1]


def test_embed_texts_calls_google_in_batches_and_cools_down(monkeypatch):
    calls = []

    def handler(req: httpx.Request):
        body = json.loads(req.content)
        calls.append((req.url.params.get("key"), len(body["requests"]), body["requests"][0]["taskType"],
                      body["requests"][0]["outputDimensionality"]))
        return httpx.Response(200, json={"embeddings": [{"values": [3.0, 4.0]} for _ in body["requests"]]})
    monkeypatch.setattr(E, "_cooldown_until", 0.0)
    monkeypatch.setattr(E, "BATCH", 2)
    out = asyncio.run(E.embed_texts(["a", "b", "c"], "k1", task="RETRIEVAL_QUERY", transport=httpx.MockTransport(handler)))
    assert out == [[0.6, 0.8]] * 3
    assert calls == [("k1", 2, "RETRIEVAL_QUERY", 256), ("k1", 1, "RETRIEVAL_QUERY", 256)]

    with pytest.raises(RuntimeError):
        asyncio.run(E.embed_texts(["a"], ""))
    bad = httpx.MockTransport(lambda r: httpx.Response(429, json={"error": "loft"}))
    with pytest.raises(httpx.HTTPStatusError):
        asyncio.run(E.embed_texts(["a"], "k1", transport=bad))
    assert E.available() is False                     # 5 minutters pause efter fejl – søgningen bliver ikke langsom
    monkeypatch.setattr(E, "_cooldown_until", 0.0)
    assert E.available() is True
    short = httpx.MockTransport(lambda r: httpx.Response(200, json={"embeddings": []}))
    with pytest.raises(RuntimeError):
        asyncio.run(E.embed_texts(["a"], "k1", transport=short))
    assert E.model_tag() == "gemini-embedding-001:256"
