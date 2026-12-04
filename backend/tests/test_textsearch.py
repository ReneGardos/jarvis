"""Trin 5: nøgleordssøgning og dubletgenkendelse (bruges i skyen uden vektordatabase)."""
from app.memory import textsearch as T


def test_tokens_drop_stopwords_and_stem_danish_inflections():
    assert T.tokens("René har en Rengøringsvirksomhed!") == ["rené", "rengøringsvirksomhed"]
    assert T.stem("kunderne") == T.stem("kunder") == "kund"
    assert T.tokens("og i at det") == []


def test_similarity_finds_partial_and_inflected_words():
    doc = "René driver Success Cleaning ApS med erhvervsrengøring og vinduespolering"
    assert T.similarity("hvilket firma driver René?", doc) >= 0.6
    assert T.similarity("vinduespolering", doc) == 1.0
    assert T.similarity("erhvervsrengør", doc) > 0.5          # præfiks
    assert T.similarity("fodbold resultater", doc) == 0.0
    assert T.similarity("", doc) == 0.0


def test_search_terms_prefers_meaningful_words():
    terms = T.search_terms("Hvad er min yndlingsfarve til logoet?")
    assert terms[0] == "yndlingsfarv" and "er" not in terms and "min" not in terms


def test_duplicates_are_recognised_but_different_facts_are_not():
    assert T.is_duplicate("René spiser ikke fisk.", "rené spiser ikke fisk")
    assert T.is_duplicate("Brandfarven er guld #D4AF37", "Brandfarven er guld #D4AF37 på hjemmesiden")
    assert not T.is_duplicate("René spiser ikke fisk", "René spiser ikke hytteost")
    assert not T.is_duplicate("Sønnen hedder Phillip", "Firmaet hedder Success Cleaning ApS")
    assert not T.is_duplicate("", "x")


def test_platform_timezone_is_ignored():
    from app.core.config import valid_timezone as v
    assert v(":UTC") == "Europe/Copenhagen"          # Vercel/AWS Lambda
    assert v(None) == "Europe/Copenhagen"
    assert v("Europe/Oslo") == "Europe/Oslo"
    assert v("Ikke/En/Zone") == "Europe/Copenhagen"
