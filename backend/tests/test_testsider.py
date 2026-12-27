"""Testsider til forretningsidéer: indhold renses, besøg tælles én gang om dagen, og mails kontrolleres (rene funktioner)."""
from datetime import datetime, timedelta, timezone

import pytest

from app.services import testsider as ts

NU = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
D = {"overskrift": "Rene skraldespande", "tekst": "Vi vasker dem.", "fordele": ["Ingen lugt", "", "Hver måned"], "pris": "99 kr om måneden", "afsender": "René", "mail": "r@firma.dk"}
UA = "Mozilla/5.0 (iPhone)"


def test_indhold():
    s = ts.rens({**D, "overskrift": "<script>alert(1)</script>"})
    h = ts.html({"side": s})
    assert "<script" not in h and "&lt;script&gt;" in h and "ikke klar endnu" in h and "r@firma.dk" in h and s["fordele"] == ["Ingen lugt", "Hver måned"]
    for f in ({"overskrift": "x"}, {"afsender": ""}, {"mail": "ikke en mail"}):
        with pytest.raises(ValueError):
            ts.rens({**D, **f})


def test_besoeg():
    v = {"besoeg": 0}
    v = ts.tael(v, "1.1.1.1", UA, NU)
    assert v["besoeg"] == 1 and "1.1.1.1" not in str(v)
    assert ts.tael(v, "1.1.1.1", UA, NU) is None and ts.tael(v, "2.2.2.2", "Googlebot/2.1", NU) is None and ts.tael(v, "2.2.2.2", "", NU) is None
    v2 = ts.tael(v, "2.2.2.2", UA, NU)
    assert v2["besoeg"] == 2
    v3 = ts.tael(v2, "1.1.1.1", UA, NU + timedelta(days=1))
    assert v3["besoeg"] == 3 and len(v3["idag"]["set"]) == 1 and v3["idag"]["salt"] != v2["idag"]["salt"]


def test_tilmelding():
    assert ts.laes_mail(b"mail=Anna%40Firma.dk") == ("anna@firma.dk", False)
    assert ts.laes_mail(b"mail=nej")[0] == "" and ts.laes_mail(b"mail=a%40b.dk&_hjemmeside=x")[1] is True
    v, ny = ts.tilmeld({"side": D}, "a@b.dk", NU)
    assert ny and not ts.tilmeld(v, "a@b.dk", NU)[1]
    u = ts.ud("abc", v, "https://s")
    assert u["tilmeldte"] == 1 and u["mails"] == ["a@b.dk"] and "user_id" not in u and u["url"] == "https://s/t/abc"
    assert ts.gyldig(ts.ny_id()) and not any(ts.gyldig(x) for x in ("", "../x", "A" * 12, ts.ny_id() + "a", None))
