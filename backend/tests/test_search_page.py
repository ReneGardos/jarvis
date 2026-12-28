"""/api/search/page: læs én offentlig side til opslag af mål. Kun offentlige http(s)-adresser, og fejl bliver til et pænt svar."""
import asyncio

import pytest

fastapi = pytest.importorskip("fastapi")

from app.api.routes import jobs  # noqa: E402
from app.tools import web  # noqa: E402


def test_page_returns_text_and_never_renders(monkeypatch):
    seen = {}

    async def fetch(url, max_chars=0, render="auto"):
        seen.update(url=url, max=max_chars, render=render)
        return {"url": url, "title": "Specs", "text": "Width: 71.5 mm", "type": "html"}
    monkeypatch.setattr(web, "fetch", fetch)
    r = asyncio.run(jobs.read_page(" https://example.com/x "))
    assert r == {"url": "https://example.com/x", "title": "Specs", "text": "Width: 71.5 mm"}
    assert seen["render"] == "never" and seen["max"] == 60000


@pytest.mark.parametrize("url", ["", "file:///etc/passwd", "javascript:alert(1)", "https://" + "a" * 2100])
def test_bad_address_is_rejected(url):
    with pytest.raises(fastapi.HTTPException) as e:
        asyncio.run(jobs.read_page(url))
    assert e.value.status_code == 400


def test_internal_address_and_errors_become_502():
    with pytest.raises(fastapi.HTTPException) as e:
        asyncio.run(jobs.read_page("http://127.0.0.1:8000/admin"))
    assert e.value.status_code == 502
