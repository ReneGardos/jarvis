"""Undersøgelse af et firmas hjemmeside: valg af undersider, målinger og samlet svar (uden netværk)."""
import asyncio

from app.services import leadcheck as K

HTML = """<html lang="da"><head><title>Holm Tandklinik</title><meta name="generator" content="WordPress 5.1"></head><body>
<table cellpadding="0"><tr><td>Velkommen</td></tr></table>
<a href="/kontakt-os/">Kontakt</a><a href="/om-os">Om</a><a href="/om-os#top">Om</a><a href="https://facebook.com/holm">f</a><a href="/job/">Job</a>
<a href="/prisliste.pdf">Priser</a><a href="https://andre.dk/kontakt">x</a><a href="mailto:a@holm.dk">m</a>
<img src="/wp-content/a.jpg"><footer>© 2011-2016 Holm</footer></body></html>"""


def test_pick_pages_same_site_one_of_each():
    assert K.pick_pages(HTML, "https://www.holm.dk/") == [
        ("kontakt", "https://www.holm.dk/kontakt-os/"), ("om", "https://www.holm.dk/om-os"), ("job", "https://www.holm.dk/job/")]
    assert K.pick_pages("", "https://x.dk") == []


def test_tech_measures():
    t = K.tech(HTML, "https://www.holm.dk/", year=2026)
    assert t["cms"] == "WordPress" and t["copyright"] == 2016 and t["generator"] == "WordPress 5.1"
    assert not t["ring_link"] and not t["formular"] and not t["booking"] and t["sociale"] == ["facebook"]
    assert t["gammel_teknik"] == ["tabel-layout"]
    assert K.tech("© 2031", "https://x.dk", year=2026)["copyright"] is None


def test_undersoeg_collects_pages_and_skips_broken(monkeypatch):
    from app.services import seo
    from app.tools import web

    async def html(url):
        return HTML, "https://www.holm.dk/", {"status": 200, "ms": 2100, "size": 900, "headers": {}}

    async def fetch(url, max_chars=0):
        if "job" in url:
            raise RuntimeError("nede")
        return {"url": url, "text": f"Side {url} med åbningstider 8-16 og mail info@holm.dk og en del tekst"}

    monkeypatch.setattr(seo, "fetch_html", html)
    monkeypatch.setattr(web, "fetch", fetch)
    r = asyncio.run(K.undersoeg("holm.dk"))
    assert [s["slags"] for s in r["sider"]] == ["forside", "kontakt", "om"] and r["emails"] == ["info@holm.dk"]
    assert {"viewport", "speed"} <= {m["key"] for m in r["mangler"]} and r["billede"] == "" and r["score"] < 80


def test_data_url():
    assert K._data_url({"png": b"abc"}) == "data:image/png;base64,YWJj" and K._data_url({}) == ""
