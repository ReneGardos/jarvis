"""Jobsøgning: mailadresser og kontaktsider (rene funktioner) + /api/ansog/side mod Postgres (kører i CI)."""
import asyncio

from app.services import ansog as J


def test_find_emails():
    t = "Skriv til hr [at] coop.dk eller info@coop.dk. Ikke noreply@coop.dk eller logo@2x.png. Jens.Hansen@Coop.dk."
    assert J.find_emails(t) == ["hr@coop.dk", "info@coop.dk", "jens.hansen@coop.dk"]
    assert J.find_emails("") == []
    assert J.find_emails("test@example.com") == []


def test_contact_urls():
    assert J.contact_urls("https://www.coop.dk/job/123")[0] == "https://www.coop.dk/kontakt"
    assert J.contact_urls("http://coop.dk") == []


def test_page_tries_contact_page(monkeypatch):
    from app.tools import web
    calls = []

    async def fake_fetch(url, max_chars=15000):
        calls.append(url)
        if url.endswith("/kontakt"):
            return {"url": url, "title": "Kontakt", "text": "Mail: job@firma.dk"}
        return {"url": url, "title": "Firma", "text": "Vi laver gode ting."}

    monkeypatch.setattr(web, "fetch", fake_fetch)
    r = asyncio.run(J.page("https://firma.dk", contact=True))
    assert r["emails"] == ["job@firma.dk"] and "Kontaktside" in r["text"] and calls[1] == "https://firma.dk/kontakt"
    calls.clear()
    r = asyncio.run(J.page("https://firma.dk", contact=False))
    assert r["emails"] == [] and len(calls) == 1
