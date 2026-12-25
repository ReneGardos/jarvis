"""SUCCESS MARKETING: de rene regler (uden database) – autonomi, lofter, genkendelse af virksomheder, mails, SEO, nøgletal, dagsplan."""
from datetime import datetime, timezone
from types import SimpleNamespace as NS

import pytest

pytest.importorskip("sqlalchemy")

from app.agents.definitions import AGENTS  # noqa: E402
from app.core.policy import Risk  # noqa: E402
from app.marketing import accounts, ads, agents, analytics, campaigns, content, core, crm, mailing, media, policy, schedule, seo, website  # noqa: E402
from app.tools.builtin import registry  # noqa: E402


def B(name, *aliases, **kw):
    return NS(name=name, aliases=list(aliases), **kw)


# ------------------------------------------------------------------ medarbejderne
def test_femten_medarbejdere_med_afgraensede_rettigheder():
    assert len(agents.TEAM) == 15 and all(AGENTS[a.key] is a for a in agents.TEAM)
    for a in agents.TEAM:
        assert not a.routable, a.key                                   # JARVIS' almindelige routing rammer dem aldrig
        assert not [t for t in a.tools if t.endswith("_now")], a.key   # ingen kan udføre en godkendelse
        for t in a.tools:
            assert registry.tools[t].risk < Risk.EXTERNAL, (a.key, t)  # ingen kan sende, udgive eller bruge penge direkte
    review = {a.key for a in agents.TEAM if "mk_review" in a.tools}
    write = {a.key for a in agents.TEAM if "mk_content" in a.tools}
    assert review == {"mk_brand", "mk_director"} and not review & write           # den, der kontrollerer, skriver ikke selv


# ------------------------------------------------------------------ autonomi
@pytest.mark.parametrize("level,auto,channel,kw,ok", [
    (1, ["facebook"], "facebook", {"reviewed": True}, False),
    (2, [], "facebook", {"reviewed": True}, False),
    (2, ["facebook"], "facebook", {"reviewed": False}, False),
    (2, ["facebook"], "facebook", {"reviewed": True}, True),
    (2, ["facebook"], "instagram", {"reviewed": True}, False),
    (2, ["email"], "email", {"reviewed": True}, False),
    (3, ["email"], "email", {"reviewed": True}, True),
    (3, ["facebook"], "facebook", {"reviewed": True, "from_web": True}, False),
    (3, ["facebook"], "facebook", {"reviewed": True, "done_today": 3}, False),
])
def test_autonomi(level, auto, channel, kw, ok):
    v = policy.decide(level, {"auto": auto}, "publish", channel, **kw)
    assert v.auto is ok and v.why


def test_penge_kraever_altid_et_ja():
    for lvl in (1, 2, 3):
        for act in policy.MONEY:
            assert not policy.decide(lvl, {"auto": list(policy.CHANNELS)}, act, "meta", reviewed=True).auto


def test_annonceloft():
    f = dict(daily_limit=200, active_daily=0, monthly_limit=3000, month_spent=0, days_left=10)
    assert policy.check_ad_budget(150, **f) == ""
    assert "dagsbudget" in policy.check_ad_budget(0, **f)
    assert "Dagsloftet" in policy.check_ad_budget(150, **{**f, "active_daily": 100})
    assert "Månedsloftet" in policy.check_ad_budget(150, **{**f, "month_spent": 2000})
    assert "Sæt et" in policy.check_ad_budget(150, **{**f, "daily_limit": 0})


def test_politik_renses():
    assert policy.clean({"auto": ["facebook", "bank", "facebook"], "daily_posts": 999}) == {"auto": ["facebook"], "daily_posts": 20, "allow_web": False}
    assert policy.clean(None)["auto"] == []


# ------------------------------------------------------------------ hvilken virksomhed?
def test_virksomhed_genkendes_og_der_gaettes_aldrig():
    a, b, c = B("Success Cleaning ApS", "SC"), B("Success Cleaning Pro ApS"), B("Nordlys Byg A/S", "Nordlys")
    al = [a, b, c]
    assert core.resolve("Lav et opslag for Success Cleaning Pro", al) == (b, "")
    assert core.resolve("Lav et opslag for success cleaning", al) == (a, "")
    assert core.resolve("Skriv til Nordlys' kunder", al)[0] is c
    assert core.resolve("Sammenlign Success Cleaning og Nordlys", al) == (None, "many")
    assert core.resolve("Lav et opslag", al) == (None, "unclear")
    assert core.resolve("Lav et opslag", al, c) == (c, "")
    assert core.resolve("Vis resultaterne for alle mine virksomheder", al, c) == (None, "many")
    assert core.resolve("Lav et opslag", []) == (None, "none")


def test_profil_renses():
    p = core.clean_profile({"name": " Success ", "cvr": "12 34 56 78", "website": "success.dk", "colors": ["#d4af37", "guld"], "services": "Rengøring, Vinduer", "level": 3})
    assert p == {"name": "Success", "cvr": "12345678", "website": "https://success.dk", "colors": ["#D4AF37"], "services": ["Rengøring", "Vinduer"]}
    for bad in ({"cvr": "123"}, {"website": "javascript:alert(1)//x"}, {"logo_url": 'https://x.dk/"onerror="'}):
        with pytest.raises(ValueError):
            core.clean_profile(bad)


# ------------------------------------------------------------------ indhold, kampagner, dagsplan
def test_indholdskrav():
    assert content.problem("post", "facebook", "", "Hej") == ""
    assert content.problem("post", "", "", "Hej") and content.problem("reel", "facebook", "", "Hej") and content.problem("post", "instagram", "", "x" * 2201)
    assert "LinkedIns API" in content.publishable(NS(kind="article", platform="linkedin"))
    assert content.publishable(NS(kind="article", platform="wordpress")) == ""


def test_kampagnens_trin_og_faser():
    c = NS(channels=["facebook", "instagram", "email", "meta_ads"], budget_dkk=5000, phases={}, status="working")
    st = {s["id"]: s for s in campaigns.steps(c)}
    assert set(st) == {"research", "search", "strategy", "budget", "copy", "posts", "visuals", "video", "qa"}
    assert set(st["strategy"]["depends"]) == {"research", "search"} and {"copy", "posts"} <= set(st["qa"]["depends"])
    assert len(campaigns.PHASES) == 10 and [p["key"] for p in campaigns.progress(c, list(st.values()))] == list(campaigns.PHASES)
    only = {s["id"] for s in campaigns.steps(NS(channels=["linkedin"], budget_dkk=0))}
    assert "video" not in only and "copy" not in only
    with pytest.raises(ValueError):
        campaigns.check({"name": "x", "goal": "y", "start_on": "2026-02-01", "end_on": "2026-01-01"})


def test_opslag_fordeles_i_kampagneperioden():
    s = campaigns.slots(3, datetime(2026, 3, 1, 12, tzinfo=timezone.utc), datetime(2026, 3, 11, 12, tzinfo=timezone.utc))
    assert [x.strftime("%d %H") for x in s] == ["02 09", "06 12", "11 17"] or len({x.date() for x in s}) == 3
    assert campaigns.slots(0, datetime(2026, 3, 1, tzinfo=timezone.utc), None) == []


def test_dagsplan_renses():
    p = schedule.clean_schedule({"on": True, "slots": {"seo": "14:30", "leads": "", "publish": "25:99"}})
    assert p["slots"]["seo"] == "14:30" and p["slots"]["leads"] == "" and p["slots"]["publish"] == "" and p["slots"]["report"] == "21:00"
    assert not schedule.clean_schedule(None)["on"]


# ------------------------------------------------------------------ mail
def test_mail_faar_afsender_afmelding_og_maalte_links():
    m = NS(subject="Hej {navn}", subject_b="", body="Se https://a.dk/x og https://a.dk/x/y.", track_clicks=True)
    s = NS(variant="a", token="T" * 24, links=[])
    subj, text = mailing.compose(m, B("Success", cvr="12345678", website="https://a.dk"), NS(name="Eva Holm", token="U" * 24), s, "https://api.dk")
    assert subj == "Hej Eva" and s.links == ["https://a.dk/x", "https://a.dk/x/y"]
    assert f"/c/{'T' * 24}/0 og" in text and f"/c/{'T' * 24}/1." in text
    assert f"/unsubscribe/{'U' * 24}" in text and "CVR 12345678" in text


def test_linjeskift_i_emnet_fjernes():
    m = NS(subject="Hej\r\nBcc: x@y.dk", subject_b="", body="t", track_clicks=False)
    assert "\n" not in mailing.compose(m, B("S", cvr="", website=""), NS(name="", token="u"), NS(variant="a", token="t", links=[]), "https://a")[0]


# ------------------------------------------------------------------ nøgletal
def test_manglende_data_er_aldrig_nul():
    assert analytics.derive({"ad_spend": None, "ad_leads": 5}) == {"cpl": None, "cac": None, "roas": None, "roi": None}
    d = analytics.derive({"ad_spend": 1000.0, "ad_leads": 10, "customers": 2, "ad_revenue": 3000.0, "revenue": 5000.0})
    assert d == {"cpl": 100.0, "cac": 500.0, "roas": 3.0, "roi": 400.0}
    assert analytics.derive({"ad_spend": 1000.0, "ad_leads": 0})["cpl"] is None
    assert analytics.change({"a": 10, "b": None, "c": 5}, {"a": 5, "b": 2, "c": 0}) == {"a": 100.0, "b": None, "c": None}


def test_meta_konverteringer_taelles_kun_en_gang():
    r = ads.meta_row({"spend": "120.5", "impressions": "10", "clicks": "2", "actions": [
        {"action_type": "lead", "value": "3"}, {"action_type": "offsite_conversion.fb_pixel_lead", "value": "3"}]})
    assert r["ad_leads"] == 3 and "ad_revenue" not in r


def test_ab_vinder_kraever_nok_data():
    assert ads.compare_variants([{"name": "a", "clicks": 20, "conversions": 5}, {"name": "b", "clicks": 20, "conversions": 1}])["winner"] is None
    assert ads.compare_variants([{"name": "a", "clicks": 1000, "conversions": 100}, {"name": "b", "clicks": 1000, "conversions": 40}])["winner"] == "a"
    assert ads.compare_variants([{"name": "a", "clicks": 1000, "conversions": 41}, {"name": "b", "clicks": 1000, "conversions": 40}])["winner"] is None


# ------------------------------------------------------------------ leads, SEO, medier, konti
def test_lead_score():
    s, why = crm.score({"name": "Kontorhuset", "industry": "Kontorfællesskab", "city": "Aarhus", "employees": 12, "cvr": "1", "ad_protected": True}, wanted="kontorer", area="Aarhus")
    assert s <= 40 and any("Reklamebeskyttet" in w for w in why)
    assert crm.score({"name": "Kontorhuset", "industry": "", "ad_protected": False}, wanted="kontorer")[0] == 35


def test_seo_links_og_prioritet():
    html = '<a href="/om">x</a><a href="https://andet.dk/">y</a><a href="mailto:a@b.dk">z</a><a href="/fil.pdf">p</a><a href="https://www.s.dk/b?x=1#t">b</a>'
    assert seo.links_in(html, "https://s.dk/") == ["https://s.dk/om", "https://www.s.dk/b"]
    ck = lambda k, sev, ok=False: {"key": k, "ok": ok, "severity": sev, "title": k, "detail": "", "weight": 5}  # noqa: E731
    p = seo.prioritise([{"url": "u", "checks": [ck("a", "low"), ck("b", "high"), ck("c", "high", True)]}])
    assert [x["key"] for x in p] == ["b", "a"]


def test_schema_markup_kan_ikke_bryde_ud():
    s = seo.schema(NS(name="X</script><script>alert(1)</script>", website="", description="", logo_url="", cvr="", geography="", services=[]))
    assert s.count("</script>") == 1


def test_artikel_html_escapes():
    h = website.to_html("# Titel\n\n**Fed** <script>x</script>\n- a\n- b")
    assert "<script>" not in h and "<strong>Fed</strong>" in h and "<ul><li>a</li><li>b</li></ul>" in h


def test_mediefiler():
    ok = "data:image/png;base64,iVBORw0KGgo="
    assert media.check_data(ok) == "image/png"
    for bad in ("data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,PHN2Zz4=", "https://x"):
        with pytest.raises(ValueError):
            media.check_data(bad)


def test_kontofelter_er_stramme():
    assert accounts.check_fields("meta_ads", {"ad_account_id": "act_123456"}) == {"ad_account_id": "123456"}
    for plat, f in (("facebook", {"page_id": "12/../me"}), ("wordpress", {"site_url": "http://x.dk", "username": "a"}), ("linkedin", {"author_urn": "x"}), ("tiktok", {})):
        with pytest.raises(ValueError):
            accounts.check_fields(plat, f)
