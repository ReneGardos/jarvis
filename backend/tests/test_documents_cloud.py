"""Dokumenter i skyudgaven: teksten gemmes i databasen og er søgbar uden vektordatabase – kun for ejeren."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_upload_search_and_isolation_without_vector_db(users):
    _, a, b = users
    text = ("Tilbud på hovedrengøring for Byg ApS. Vinduespolering udvendigt hver 6. uge. "
            "Pris 375 kr. pr. time ekskl. moms. Betalingsbetingelser netto 8 dage.").encode()

    async def scenario():
        async with client() as c:
            r = await c.post("/api/documents", files={"file": ("tilbud.txt", text, "text/plain")}, headers=a)
            assert r.status_code == 200, r.text
            d = r.json()
            assert d["status"] == "ready" and d["chunk_count"] >= 1
            hits = (await c.get("/api/documents-search", params={"q": "vinduespolering pris"}, headers=a)).json()
            assert hits and hits[0]["filename"] == "tilbud.txt" and "375" in hits[0]["text"]
            assert (await c.get("/api/documents-search", params={"q": "vinduespolering"}, headers=b)).json() == []
            assert (await c.get("/api/documents-search", params={"q": "fodboldkamp"}, headers=a)).json() == []
            # Sletning fjerner også teksten
            assert (await c.delete(f"/api/documents/{d['id']}", headers=a)).status_code == 200
            assert (await c.get("/api/documents-search", params={"q": "vinduespolering"}, headers=a)).json() == []
    run(scenario())
