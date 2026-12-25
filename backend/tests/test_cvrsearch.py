"""CVR-søgning: forespørgsel og svar (uden netværk). Feltnavne fra Erhvervsstyrelsens datakatalog."""
import json
from datetime import date

import pytest

from app.services import cvrsearch as V


def test_words_covers_everyday_language():
    assert V.words("tandlæger, revisorer og frisører") == ["tandlæge", "revision", "bogføring", "frisør"]
    assert "juridisk" in V.words("kontorer") and V.words("alle virksomheder") == [] and V.words("keramikere") == ["keramik"]


def test_query_is_bounded_and_never_asks_for_protected():
    q = V.build_query("tandlæger", [(8800, 8800), (8600, 8680)], size=9999)
    assert q["size"] == V.MAX and q["query"]["bool"]["must_not"] == [{"term": {"Vrvirksomhed.reklamebeskyttet": True}}]
    s = json.dumps(q)
    assert '"gte": 8600' in s and "branchetekst" in s and "stiftelsesDato" not in s.split("_source")[0]
    q = V.build_query("", [(8800, 8800)], nye_dage=30, today=date(2026, 12, 25))
    assert '"2026-11-25"' in json.dumps(q) and "sort" in q
    for args in (("", [(8800, 8800)]), ("tandlæger", [])):
        with pytest.raises(ValueError):
            V.build_query(*args)


HIT = {"_source": {"Vrvirksomhed": {"cvrNummer": 12345678, "reklamebeskyttet": False,
    "telefonNummer": [{"kontaktoplysning": "11111111", "periode": {"gyldigTil": "2020-01-01"}}, {"kontaktoplysning": "86112233", "periode": {"gyldigFra": "2020-01-01", "gyldigTil": None}}],
    "virksomhedMetadata": {"nyesteNavn": {"navn": "HOLM TANDKLINIK ApS"}, "nyesteHovedbranche": {"branchetekst": "Tandlægepraksis"}, "stiftelsesDato": "2015-03-01",
        "nyesteBeliggenhedsadresse": {"vejnavn": "Gade", "husnummerFra": 1, "postnummer": 8800, "postdistrikt": "Viborg"},
        "nyesteKontaktoplysninger": ["86112233", "Info@Holm.dk", "www.holm.dk"], "nyesteAarsbeskaeftigelse": {"intervalKodeAntalAnsatte": "ANTAL_10_19"}}}}}


def test_parse_company():
    c = V.parse_company(HIT)
    assert (c["telefon"], c["email"], c["web"], c["ansatte"], c["ansatte_min"]) == ("86112233", "info@holm.dk", "https://www.holm.dk", "10-19", 10)
    assert c["adresse"] == "Gade 1, 8800 Viborg" and c["startdato"] == "2015-03-01" and c["reklamebeskyttet"] is False


def test_protected_or_unknown_is_dropped():
    for v in (True, "true", None):
        h = json.loads(json.dumps(HIT))
        h["_source"]["Vrvirksomhed"]["reklamebeskyttet"] = v
        assert V.parse_company(h) is None
    assert V.parse_company({}) is None and V.employees("") is None
