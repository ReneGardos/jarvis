"""SEO-analyse uden netværk: gode og dårlige sider giver de rigtige fund."""
from app.services.seo import analyze_html

GOOD = """<!doctype html><html lang="da"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Erhvervsrengøring i Aarhus | Success Cleaning ApS</title>
<meta name="description" content="Professionel erhvervsrengøring og vinduespolering i Aarhus. Fast pris, faste folk og kvalitetskontrol hver måned. Få et uforpligtende tilbud i dag.">
<link rel="canonical" href="https://example.dk/"><link rel="icon" href="/favicon.ico">
<meta property="og:title" content="Success Cleaning"><meta property="og:description" content="Rengøring"><meta property="og:image" content="/og.jpg">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"LocalBusiness","name":"Success Cleaning ApS"}</script>
</head><body><h1>Erhvervsrengøring i Aarhus</h1><h2>Ydelser</h2><img src="a.jpg" alt="Rengjort kontor">
<p>""" + "ord " * 300 + """</p><a href="/kontakt">Kontakt</a><a href="https://facebook.com/x">FB</a><a href="mailto:a@b.dk">Mail</a>
</body></html>"""

BAD = """<html><head><title>Hjem</title><meta name="robots" content="noindex"></head>
<body><h1>A</h1><h1>B</h1><h4>C</h4><img src="x.jpg"><img src="y.jpg" alt=""><p>kort tekst</p></body></html>"""


def by_key(r):
    return {c.key: c for c in r.checks}


def test_good_page_scores_high():
    r = analyze_html(GOOD, "https://example.dk/", ms=420, size=20000, headers={"Strict-Transport-Security": "max-age=1"})
    k = by_key(r)
    assert r.score >= 95, [c.as_dict() for c in r.checks if not c.ok]
    assert k["title"].ok and k["description"].ok and k["h1"].ok and k["structured"].ok
    assert r.facts["schema_types"] == ["LocalBusiness"]
    assert r.facts["internal_links"] == 1 and r.facts["external_links"] == 1   # mailto tælles ikke


def test_bad_page_reports_concrete_problems():
    r = analyze_html(BAD, "http://example.dk/", status=200, ms=2400)
    k = by_key(r)
    assert r.score < 40
    for key in ("https", "noindex", "title", "description", "h1", "headings", "alt", "lang", "viewport", "content", "speed"):
        assert not k[key].ok, key
    assert "1 af 2 billeder" in k["alt"].detail         # alt="" er en bevidst tom alt-tekst og tæller som ok
    assert "noindex" in k["noindex"].detail
    out = r.as_dict()
    assert out["checks"][0]["ok"] is False and out["checks"][0]["severity"] == "high"   # vigtigste fejl først


def test_broken_json_ld_and_empty_html_do_not_crash():
    r = analyze_html('<script type="application/ld+json">{ikke json</script>', "https://x.dk/")
    assert not by_key(r)["structured"].ok
    assert 0 <= analyze_html("", "https://x.dk/").score <= 100



if __import__("os").environ.get("TEST_DATABASE_URL"):
    from test_tenant_api import client, run, users  # noqa: E402,F401,F811

    def test_endpoint_rejects_internal_addresses_and_requires_login(users):
        _, a, _ = users

        async def scenario():
            async with client() as c:
                for bad in ("http://127.0.0.1/", "http://localhost:8000/", "http://169.254.169.254/latest/meta-data",
                            "file:///etc/passwd", "http://user:pw@example.com/"):
                    r = await c.post("/api/seo/audit", json={"url": bad}, headers=a)
                    assert r.status_code == 400, (bad, r.text)
                assert (await c.post("/api/seo/audit", json={"url": "https://example.com"})).status_code == 401
        run(scenario())
