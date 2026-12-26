"""Feedback: rensning, billeder, hvem der ser hvad, og hvornår afsenderen får besked (rene funktioner)."""
from datetime import datetime, timedelta, timezone

from app.services import feedback as fb

NOW = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


def test_melding_renses_og_afsender_kommer_fra_login():
    v = fb.make({"text": " Chatten\x00 er blank ", "kind": "fejl", "page": "chat", "errors": "TypeError", "name": "Ejeren", "user_id": 1, "status": "loest"}, user_id=7, name="Anna", now=NOW)
    assert v["text"] == "Chatten er blank" and v["name"] == "Anna" and v["user_id"] == 7 and v["status"] == "ny" and v["errors"] == "TypeError"
    v = fb.make({"text": "x" * 9000, "kind": "hack", "errors": "x"}, user_id=None, name="", now=NOW)
    assert len(v["text"]) == fb.MAX_TEXT and v["kind"] == "ide" and v["errors"] == "" and v["name"] == "Ukendt"


def test_kun_rigtige_billeder():
    assert fb.image_ok(PNG)
    for bad in (None, "", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,PHN2Zz4=", "https://x.dk/a.png", PNG + "A" * fb.MAX_IMG, "data:text/html;base64,PGI+"):
        assert not fb.image_ok(bad)


def test_andre_ser_ikke_ejerens_noter():
    v = {**fb.make({"text": "Hej"}, user_id=7, name="Anna", now=NOW), "note": "hemmelig", "title": "t"}
    mine, own = fb.view("a", v, owner=False), fb.view("a", v, owner=True)
    assert not {"note", "title", "name", "errors", "contact"} & set(mine) and own["note"] == "hemmelig" and own["outside"] is False


def test_besked_til_afsenderen():
    a = fb.make({"text": "Knappen virker ikke"}, user_id=7, name="Anna", now=NOW)
    assert fb.message_for_sender(a, fb.change(a, {"status": "igang", "note": "x"}, NOW)) is None
    b = fb.change(a, {"status": "loest"}, NOW + timedelta(hours=1))
    assert fb.message_for_sender(a, b)[0] == "Din feedback er løst" and b["updated"] != a["updated"]
    assert fb.message_for_sender(b, fb.change(b, {"reply": "Prøv nu"}, NOW)) == ("Svar på din feedback", "Prøv nu")
    assert fb.change(a, {"status": "slet alt"}, NOW)["status"] == "ny"


def test_loft_paa_det_aabne_link():
    vs = [fb.make({"text": "x"}, user_id=None, name="", now=NOW) for _ in range(fb.PUBLIC_PER_HOUR)]
    assert fb.too_many_public(vs, NOW + timedelta(minutes=5)) and not fb.too_many_public(vs, NOW + timedelta(hours=2)) and not fb.too_many_public(vs[1:], NOW)
