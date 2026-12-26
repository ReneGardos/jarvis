"""Hjemmesider på et link: navne, filer og den lukkede boks (rene funktioner)."""
import base64

import pytest

from app.services import weblinks as wl


def test_navn_i_adressen():
    assert wl.slugify("Lys & Voks på Ærø") == "lys-voks-paa-aeroe"
    assert wl.slugify("!!") == "side" and wl.slugify("a") == "side-a"
    for n in ["x" * 200, "å" * 90, "-- a --", "日本"]:
        assert wl.valid_slug(wl.slugify(n)) and wl.valid_slug(wl.with_tail(wl.slugify(n)))
    for s in ["", "a", "-ab", "ab-", "A-B", "a/b", "../x", "a" * 51]:
        assert not wl.valid_slug(s)


def test_filer_kontrolleres():
    ok = {"index.html": "<p>", "img/Mit billede.webp": "data:image/webp;base64,AAAA", "om/os.html": "x"}
    assert wl.check_files(ok) == ok
    for bad in [{"a.html": ""}, {"index.html": "", "../x.js": ""}, {"index.html": "", "/x.js": ""}, {"index.html": "", "x.php": ""}, {"index.html": "", ".env": ""}, {"index.html": "\x00"},
                {"index.html": "x" * (wl.MAX_TOTAL + 1)}, {"index.html": "", **{f"{i}.js": "" for i in range(wl.MAX_FILES)}}]:
        with pytest.raises(wl.BadSite):
            wl.check_files(bad)


def test_adresser_og_indhold():
    assert wl.candidates("") == ["index.html", "index.htm"] and wl.candidates("om/") == ["om.html", "om/index.html"] and wl.candidates("a/b.css") == ["a/b.css"]
    body, kind = wl.render("img/a.webp", "data:image/webp;base64," + base64.b64encode(b"RIFF").decode())
    assert body == b"RIFF" and kind == "image/webp"
    assert wl.render("a.png", "data:image/png;base64,%%%")[1] == "image/png"
    body, kind = wl.render("index.html", "<!doctype html><html><head><title>Æ</title></head></html>")
    assert body.decode().startswith("<!doctype html><html><head><script>") and "Æ" in body.decode() and kind == "text/html; charset=utf-8"
    assert wl.render("app.js", "let a = 1")[1] == "text/javascript; charset=utf-8"


def test_boksen_giver_aldrig_siden_jarvis_identitet():
    assert wl.SANDBOX.startswith("sandbox ") and "same-origin" not in wl.SANDBOX
