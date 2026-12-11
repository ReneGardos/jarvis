"""Assistentens identitet til server-agenterne."""
from app.services.persona import persona_text


def test_standard_giver_ingen_tekst():
    assert persona_text() == "" and persona_text("Jarvis", "professionel", "kortfattet", "da", "  ") == ""


def test_navn_personlighed_sprog_og_instruktioner():
    t = persona_text("FRIDAY", "direkte", "punktform", "en", "Kald mig René.")
    assert "hedder FRIDAY" in t and "direkte og ærlig" in t and "punktlister" in t and "Answer in English" in t
    assert t.endswith("(følg dem, medmindre de strider mod sikkerhed eller lov):\nKald mig René.")
    assert persona_text("x", "ukendt", "ukendt") == "Du arbejder for brugerens assistent, der hedder x."
    assert len(persona_text(instructions="a" * 5000)) < 2200
