"""Beskeder fra hjemmesider: felterne renses, robotter og misbrug stoppes (rene funktioner)."""
from datetime import datetime, timedelta, timezone

from app.services import siteforms as sf

NOW = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)


def test_felter_renses():
    f, bot = sf.parse_body("navn=Anna+%26+Bo&besked=Hej%0D%0Alinje+2%00&tom=&_skjult=x&valg=a&valg=b".encode())
    assert f == {"navn": "Anna & Bo", "besked": "Hej\nlinje 2", "valg": "a, b"} and not bot
    f, _ = sf.parse_body(b"&".join(b"f%d=1" % i for i in range(40)))
    assert len(f) == sf.MAX_FIELDS
    f, _ = sf.parse_body(b"a=" + b"x" * 19_000)
    assert len(f["a"]) == sf.MAX_VALUE


def test_robotfelt():
    assert sf.parse_body(f"navn=x&{sf.HONEYPOT}=http%3A%2F%2Fspam".encode())[1] is True


def test_id():
    assert sf.valid_id(sf.new_id()) and sf.new_id() != sf.new_id()
    for bad in ("", "x", "A" * 20, "../../etc/passwd....", sf.new_id() + "a", None):
        assert not sf.valid_id(bad)


def test_loft_og_antal():
    v = {"user_id": 1, "name": "x"}
    for i in range(sf.KEEP + 5):
        v = sf.add_message(v, {"n": str(i)}, "https://x.dk/", NOW - timedelta(minutes=300 - i))
    assert len(v["messages"]) == sf.KEEP and v["messages"][-1]["fields"]["n"] == str(sf.KEEP + 4)
    assert not sf.too_many([{"ts": (NOW - timedelta(hours=2)).isoformat()}] * 99, NOW)
    assert sf.too_many([{"ts": (NOW - timedelta(minutes=5)).isoformat()}] * sf.PER_HOUR, NOW)
    out = sf.public("abc", v, "https://s")
    assert out["messages"][0]["fields"]["n"] == str(sf.KEEP + 4) and out["unread"] == sf.KEEP and "user_id" not in out
    assert len(sf.summary({"a": "x" * 900, "b": "y" * 900, "c": "z" * 900, "d": "q" * 900})) <= 500
