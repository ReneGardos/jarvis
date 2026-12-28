"""Jobfeed og robots.txt uden net + stedtjekket i jobagenten."""
import asyncio

from app.services import jobagent as J
from app.services import jobkilder as K
from test_jobagent import ANALYSE, S, dk, fake_tools

RSS = """<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Jobindex</title>
<item><title>Lagermedarbejder, Coop A/S</title><link>https://www.jobindex.dk/vis-job/h123</link>
<description>&lt;div class="PaidJob"&gt;&lt;b&gt;Coop&lt;/b&gt; søger i &lt;span&gt;Aarhus&lt;/span&gt; &amp;amp; omegn&lt;/div&gt;</description><pubDate>Sun, 27 Dec 2026 08:00:00 +0100</pubDate></item>
<item><title>Fremmed</title><link>https://ond.example/x</link></item></channel></rss>""".encode()


def test_robots():
    txt = "User-agent: ondbot\nDisallow: /\n\nUser-agent: *\nDisallow: /jobsoegning?*page=\nDisallow: /*q=*+*+*\nAllow: /jobs\nDisallow: /cv$ # kommentar\n"
    r = K.robots_rules(txt)
    assert K.robots_allows(r, "/jobsoegning.rss?q=lager+aarhus") and not K.robots_allows(r, "/jobsoegning.rss?q=lager+i+aarhus")
    assert not K.robots_allows(r, "/cv") and K.robots_allows(r, "/cv/hej") and K.robots_allows([], "/alt")
    assert not K.robots_allows(K.robots_rules("User-agent: *\nDisallow: /"), "/x")
    assert K.robots_allows(K.robots_rules("User-agent: jarvis\nDisallow:\n\nUser-agent: *\nDisallow: /"), "/x")


def test_feed_queries_never_more_than_two_words():
    s = J.settings_of({"stillinger": ["Lagermedarbejder", "social og sundhedsassistent", "grafisk designer"], "byer": ["Aarhus", "Nykøbing Falster"]})
    q = K.feed_queries(s)
    assert q == ["lagermedarbejder aarhus", "grafisk designer"] and all(len(x.split()) <= 2 for x in q)
    assert K.feed_queries(J.settings_of({"stillinger": ["Kok"], "omraader": ["Midtjylland"]})) == ["kok"]


def test_parse_feed():
    r = K.parse_feed(RSS)
    assert len(r) == 1 and r[0]["url"].endswith("/h123") and "Coop søger i Aarhus" in r[0]["snippet"] and "<" not in r[0]["snippet"]
    assert K.parse_feed(b"<!DOCTYPE x><rss/>") == [] and K.parse_feed(b"ikke xml") == []


def feed(robots, code=200):
    K._ROBOTS.clear()
    seen = []

    async def get(url):
        seen.append(url)
        if url.endswith("/robots.txt"):
            if isinstance(robots, Exception):
                raise robots
            return robots
        return code, RSS
    return asyncio.run(K.jobindex(S, get, pause=0)), seen


def test_feed_obeys_robots_and_never_raises():
    got, seen = feed((200, b"User-agent: *\nDisallow: /cv"))
    assert len(got) == 1 and seen[1] == "https://www.jobindex.dk/jobsoegning.rss?q=lagermedarbejder+aarhus"
    for r in ((200, b"User-agent: *\nDisallow: /jobsoegning"), (503, b""), TimeoutError()):
        got, seen = feed(r)
        assert got == [] and len(seen) == 1
    assert len(feed((404, b""))[0]) == 1 and feed((200, b""), code=429)[0] == []


def test_feed_goes_first_and_saves_searches():
    n = []

    async def search(q):
        n.append(q)
        return []

    async def many(s):
        return [{"title": f"Lager {i}", "url": f"https://www.jobindex.dk/vis-job/h{i}", "snippet": "Aarhus"} for i in range(12)]
    s = J.settings_of({**S, "byer": ["Aarhus", "Vejle", "Randers"], "uopfordret": False})
    q, raw = asyncio.run(J.search_queue(J.Tools(None, search, None, feed=many), s, [], 20))
    assert len(q) == 12 and raw == 12 and len(n) == 2


def test_wrong_place_is_skipped_but_not_for_a_link_the_user_sends():
    import json
    base = fake_tools([])

    async def llm(m, t, j):
        return json.dumps({**ANALYSE, "sted": "København", "sted_ok": "nej"}) if "analyserer" in m[0]["content"] else await base.llm(m, t, j)
    tools = J.Tools(llm, base.search, base.page)
    out = asyncio.run(J.find_and_write(None, 1, {**S, "uopfordret": False}, [], antal=1, tools=tools, now=dk(2027, 1, 12, 9), mail_ok=True, auto_ok=True))
    assert out[0]["status"] == "sprunget" and "København" in out[0]["grund"]
    anywhere = {**S, "uopfordret": False, "omraader": ["Hele landet"]}
    out = asyncio.run(J.find_and_write(None, 1, anywhere, [], antal=1, tools=tools, now=dk(2027, 1, 12, 14), mail_ok=True, auto_ok=True))
    assert out[0]["status"] == "planlagt"


def test_reply_domain_for_form_applications():
    assert J.reply_domain({"email": "", "noter": {"hjemmeside": "https://www.coop.dk/om"}}) == "coop.dk"
    assert J.reply_domain({"email": "job@gmail.com"}) == "" and J.reply_domain({"noter": {"hjemmeside": "https://jobindex.dk/x"}}) == ""
