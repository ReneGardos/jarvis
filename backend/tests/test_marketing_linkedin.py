"""SUCCESS MARKETING: LinkedIn (opslag, annoncer, kommentarer) og beskrivelser i WordPress mod rigtig Postgres. Tjenesterne er efterlignet."""
import io
import os
from urllib.parse import parse_qs, unquote, urlsplit

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from PIL import Image  # noqa: E402

from app.core import netsafe  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.infra import runtime as R  # noqa: E402
from app.infra.engines import social as SO  # noqa: E402
from app.marketing import accounts as A  # noqa: E402
from app.marketing import adbuild, ads, inbox, website  # noqa: E402
from app.marketing import login as L  # noqa: E402
from app.marketing.models import MkAd, MkAsset, MkContent, MkSeoIssue  # noqa: E402
from app.marketing.scope import business_session  # noqa: E402
from test_marketing_api import M, Resp, biz, ok, uid  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401

ORG, C1 = "urn:li:organization:7700", "urn:li:comment:(urn:li:activity:11,21)"


def picture(fmt="PNG"):
    f = io.BytesIO()
    Image.new("RGB", (4, 4), "gold").save(f, fmt)
    return f.getvalue()


class LinkedIn:
    """LinkedIn, som den svarer på billeder, kampagner, annoncer og kommentarer."""
    def __init__(self):
        self.calls, self.fail, self.currency, self.status, self.pic = [], set(), "DKK", "PAUSED", picture()

    async def __call__(self, method, url, *, token="", headers=None, **kw):
        self.calls.append((method, url, kw, headers or {}))
        u = urlsplit(url)
        last = u.path.rsplit("/", 1)[-1]

        def made(x):
            r = Resp(201, {})
            r.headers = {"x-restli-id": x}
            return r
        if (method, last) in self.fail:
            self.fail.discard((method, last))
            return Resp(400, {"message": "nej"})
        if u.hostname == "cdn.test":
            r = Resp(200)
            r.content = self.pic
            return r
        if last == "images":
            return Resp(200, {"value": {"uploadUrl": "https://www.linkedin.com/dms-uploads/x", "image": "urn:li:image:C1"}})
        if last == "adTargetingEntities":
            q = parse_qs(u.query)["query"][0]
            return Resp(200, {"elements": {"Denmark": [{"name": "Denmark", "urn": "urn:li:geo:1"}],
                                           "Copenhagen": [{"name": "Copenhagen, New York, United States", "urn": "urn:li:geo:9"}, {"name": "Copenhagen, Denmark", "urn": "urn:li:geo:2"}]}.get(q, [])})
        if last == "adCampaignGroups":
            return made("500")
        if last == "adCampaigns":
            return made("urn:li:sponsoredCampaign:600")
        if last == "creatives":
            return made(f"urn:li:sponsoredCreative:{len(self.calls)}")
        if last == "600" and method == "POST":
            self.status = kw["json"]["patch"]["$set"]["status"]
            return Resp(200)
        if last == "600":
            return Resp(200, {"status": self.status, "dailyBudget": {"amount": "100.00", "currencyCode": "DKK"}})
        if "/adAccounts/" in u.path:
            return Resp(200, {"name": "Annoncer", "currency": self.currency})
        if last == "posts" and method == "GET":
            return Resp(200, {"elements": [{"id": "urn:li:share:1", "commentary": r"Forår \(nu\)"}, {"id": "urn:li:share:2"}]})
        if last == "comments" and method == "GET":
            if "share:2" in unquote(url):
                return Resp(404)
            return Resp(200, {"elements": [
                {"commentUrn": C1, "actor": "urn:li:person:a", "message": {"text": "Hvad koster det?"}, "created": {"time": 1777622400000}},
                {"commentUrn": "urn:li:comment:(urn:li:activity:11,22)", "actor": ORG, "message": {"text": "Vores eget svar"}, "created": {"time": 1777622400000}}]})
        return made("urn:li:share:99")

    def sent(self, tail, method="POST"):
        return [c for c in self.calls if c[0] == method and urlsplit(c[1]).path.endswith(tail)]


@pytest.fixture()
def li(monkeypatch):
    s = LinkedIn()

    async def public(url, **kw):
        assert "127.0.0.1" not in url
    monkeypatch.setattr(SO, "_http", s)
    monkeypatch.setattr(ads, "_http", s)
    monkeypatch.setattr(netsafe, "assert_public_url", public)
    return s


ACC = {"author_urn": ORG, "token": "t"}


# ------------------------------------------------------------------ opslag
def test_tegn_der_klipper_et_opslag_over():
    assert SO.linkedin_text(r"Pris (fra 99 kr.) #forår a_b # \ {x}") == r"Pris \(fra 99 kr.\) #forår a\_b \# \\ \{x\}"


def test_opslag_med_billede_og_med_linkkort(li, monkeypatch):
    from app.services import seo
    li.pic = picture("WEBP")
    res = run(SO._linkedin(ACC, "Hej (alle)", [{"kind": "image", "url": "https://cdn.test/x.webp"}]))
    assert res["external_id"] == "urn:li:share:99"
    up = li.sent("/x", "PUT")[0]
    assert up[2]["content"].startswith(b"\xff\xd8\xff") and up[3]["Content-Type"] == "image/jpeg"          # LinkedIn tager ikke WebP
    body = li.sent("/rest/posts")[0][2]["json"]
    assert body["content"] == {"media": {"id": "urn:li:image:C1"}} and body["commentary"] == r"Hej \(alle\)"

    async def page(url):
        if "nede" in url:
            raise OSError("nede")
        return "<title>Rene vinduer</title><meta name='description' content='Sådan gør du'>", url, {"status": 200}
    monkeypatch.setattr(seo, "fetch_html", page)
    run(SO._linkedin(ACC, "Læs https://example.com/a.", []))
    assert li.sent("/rest/posts")[1][2]["json"]["content"]["article"] == {"source": "https://example.com/a", "title": "Rene vinduer", "description": "Sådan gør du"}
    run(SO._linkedin(ACC, "Læs https://nede.dk/a", []))
    assert "content" not in li.sent("/rest/posts")[2][2]["json"]                                           # opslaget går ud uden kort
    li.pic = b"<html>"
    with pytest.raises(R.PermanentError):
        run(SO._linkedin(ACC, "x", [{"kind": "image", "url": "https://cdn.test/x"}]))
    assert len(li.sent("/rest/posts")) == 3


# ------------------------------------------------------------------ annoncer
def _ad(**kw):
    return MkAd(**{**dict(platform="linkedin", name="Kontor", objective="traffic", landing_url="https://example.com", variants=[{"headline": "A", "text": "B"}], setup={"asset_id": 1}), **kw})


def test_hvad_en_linkedin_annonce_mangler():
    assert adbuild.missing(_ad()) == []
    assert any("mål" in m for m in adbuild.missing(_ad(objective="leads"))) and "et godkendt billede" in adbuild.missing(_ad(setup={}))
    assert any("ikke en profil" in m for m in adbuild.missing(_ad(), page=False))


def test_linkedin_annonce_bygges_paa_pause_og_genoptages_uden_dubletter(users, li):  # noqa: F811
    _, a, _ = users

    async def go():
        u = await uid()
        async with client() as c:
            b = await biz(c, a)
            async with business_session(SessionLocal, u, b) as db:
                await A.save(db, "linkedin_ads", "", {"account_id": "999"}, "hemmeligt-token-1234")
                await A.save(db, "linkedin", "Profil", {"author_urn": "urn:li:person:abc"}, "hemmeligt-token-1234")
                img = MkAsset(title="Kontor", kind="image", url="https://cdn.test/k.png", status="approved")
                db.add(img)
                await db.commit()
                iid = img.id
            await ok(await c.put(f"{M}/b/{b}/rules", json={"ad_daily_limit_dkk": 150, "ad_monthly_limit_dkk": 10000}, headers=a))
            x = await ok(await c.post(f"{M}/b/{b}/ads", headers=a, json={"platform": "linkedin", "name": "Kontor", "objective": "traffic", "daily_budget_dkk": 100, "landing_url": "https://example.com",
                         "variants": [{"headline": "A", "text": "Tekst (A)"}, {"headline": "B", "text": "Tekst B"}], "setup": {"asset_id": iid, "places": ["København"]}}))
            assert x["missing"] == []
            url = f"{M}/b/{b}/ads/{x['id']}/start"
            go_ = lambda: c.post(url, json={"daily_budget_dkk": 100}, headers=a)                         # noqa: E731
            r = await go_()
            assert r.status_code == 400 and "ikke en profil" in r.json()["detail"] and not li.calls
            async with business_session(SessionLocal, u, b) as db:
                await A.save(db, "linkedin", "Success Cleaning", {"author_urn": ORG}, "hemmeligt-token-1234")
            li.currency = "EUR"
            r = await go_()
            assert r.status_code == 400 and "EUR" in r.json()["detail"] and not [k for k in li.calls if k[0] != "GET"]   # intet oprettet
            li.currency = "DKK"
            li.fail.add(("POST", "adCampaigns"))
            assert (await go_()).status_code == 400
            li.fail.add(("POST", "creatives"))
            assert (await go_()).status_code == 400
            r = await ok(await go_())
            assert r["status"] == "paused" and "Hele annoncen" in r["message"] and "København" in r["message"]
            assert len(li.sent("/adCampaignGroups")) == 1 and len(li.sent("/adCampaigns")) == 2 and len(li.sent("/creatives")) == 3 and len(li.sent("/images")) == 1
            camp = li.sent("/adCampaigns")[-1][2]["json"]
            assert camp["status"] == "PAUSED" and camp["dailyBudget"] == {"amount": "100.00", "currencyCode": "DKK"} and camp["politicalIntent"] == "NOT_POLITICAL"
            assert camp["campaignGroup"] == "urn:li:sponsoredCampaignGroup:500" and not camp["audienceExpansionEnabled"] and not camp["offsiteDeliveryEnabled"]
            assert camp["targetingCriteria"]["include"]["and"][0]["or"]["urn:li:adTargetingFacet:locations"] == ["urn:li:geo:2"]            # ikke Copenhagen i New York
            cr = li.sent("/creatives")[-2][2]["json"]["creative"]
            post = cr["inlineContent"]["post"]
            assert cr["campaign"] == "urn:li:sponsoredCampaign:600" and post["author"] == ORG and post["commentary"] == r"Tekst \(A\)"
            assert post["content"]["article"] == {"source": "https://example.com", "title": "A", "thumbnail": "urn:li:image:C1"} and li.status == "PAUSED"
            assert (await ok(await go_()))["status"] == "active" and li.status == "ACTIVE" and len(li.sent("/adCampaigns")) == 2
    run(go())


# ------------------------------------------------------------------ kommentarer
def test_linkedin_kommentarer_hentes_og_besvares(users, li):  # noqa: F811
    _, a, _ = users

    async def go():
        u = await uid()
        async with client() as c:
            b = await biz(c, a)
            p = f"{M}/b/{b}/inbox"

            async def link(**fields):
                async with business_session(SessionLocal, u, b) as db:
                    row = await A.save(db, "linkedin", "Siden", {"author_urn": ORG}, "hemmeligt-token-1234")
                    row.fields = {**row.fields, **fields}
                    await db.commit()
            await link(expires_at="2099-01-01T00:00:00+00:00")                                           # login uden ret til kommentarer
            assert (await ok(await c.post(p + "/sync", headers=a))) == {"new": 0, "errors": [], "platforms": []} and not li.calls
            await link(expires_at="2099-01-01T00:00:00+00:00", comments=True)
            out = await ok(await c.post(p + "/sync", headers=a))
            assert out == {"new": 1, "errors": [], "platforms": ["linkedin"]}
            one = (await ok(await c.get(p, headers=a)))["comments"][0]
            assert one["text"] == "Hvad koster det?" and one["post_text"] == "Forår (nu)" and one["author"] == "Et medlem på LinkedIn" and one["at"].startswith("2026-05-01")
            r = await c.post(f"{p}/{one['id']}/hide", json={"on": True}, headers=a)
            assert r.status_code == 400 and "skjule" in r.json()["detail"] and not li.sent("/comments")
            assert (await ok(await c.post(f"{p}/{one['id']}/reply", json={"text": "Ring til os"}, headers=a)))["status"] == "replied"
            sent = li.sent("/comments")[0]
            assert C1 in unquote(sent[1]) and sent[2]["json"] == {"actor": ORG, "object": "urn:li:activity:11", "parentComment": C1, "message": {"text": "Ring til os"}}
    run(go())


def test_linkedin_raekker_taaler_skaeve_svar():
    rows = inbox.linkedin_rows([({"id": "x"}, [{"commentUrn": "../me", "created": {"time": 1}}, {"commentUrn": C1}, {}])], ORG)
    assert rows["data"][0]["comments"]["data"] == []


# ------------------------------------------------------------------ login
def test_linkedin_har_hver_sin_app_og_de_rigtige_rettigheder(users, monkeypatch):  # noqa: F811
    admin, a, _ = users

    async def svc(method, url, *, token="", headers=None, **kw):
        path = urlsplit(url).path
        if path.endswith("/accessToken"):
            return Resp(200, {"access_token": "linkedin-hemmeligt-token", "expires_in": 5184000})
        if path.endswith("/adAccountUsers"):
            return Resp(200, {"elements": [{"account": "urn:li:sponsoredAccount:999", "role": "ACCOUNT_MANAGER"}, {"account": "urn:li:sponsoredAccount:888", "role": "VIEWER"}]})
        if path.endswith("/organizationAcls"):
            return Resp(200, {"elements": [{"organization": ORG}]})
        return Resp(200, {"name": "Annoncer", "localizedName": "Success Cleaning ApS", "currency": "DKK"})
    monkeypatch.setattr(SO, "_http", svc)

    async def go():
        async with client() as c:
            b = await biz(c, a)
            for n, v in ((L.LI_ID, "app-til-opslag"), (L.LI_SECRET, "li-hemmelig")):
                await ok(await c.put("/api/secrets", json={"name": n, "value": v}, headers=admin))
            assert (await c.post(f"{M}/b/{b}/login", json={"kind": "linkedin_community"}, headers=a)).status_code == 400
            for n, v in ((L.LIC_ID, "app-til-kommentarer"), (L.LIC_SECRET, "li-hemmelig")):
                await ok(await c.put("/api/secrets", json={"name": n, "value": v}, headers=admin))
            for kind, app, field in (("linkedin_ads", "app-til-opslag", ("account_id", "999")), ("linkedin_community", "app-til-kommentarer", ("comments", True)), ("linkedin_page", "app-til-opslag", ("author_urn", ORG))):
                q = parse_qs(urlsplit((await ok(await c.post(f"{M}/b/{b}/login", json={"kind": kind}, headers=a)))["auth_url"]).query)
                assert q["client_id"] == [app] and q["scope"] == [" ".join(L.KINDS[kind]["scopes"])]
                r = await c.get(f"{M}/public/login/callback", params={"state": q["state"][0], "code": "k"})
                pick = parse_qs(urlsplit(r.headers["location"]).query)["mk_valg"][0]
                found = (await ok(await c.get(f"{M}/b/{b}/login/{pick}", headers=a)))["found"]
                out = await ok(await c.post(f"{M}/b/{b}/login/{pick}", json={"ids": [f["id"] for f in found]}, headers=a))
                assert len(out) == 1 and out[0]["fields"][field[0]] == field[1] and out[0]["status"] == "ok"
            assert "comments" not in out[0]["fields"]                                                      # et almindeligt login giver ikke ret til kommentarer
    run(go())


# ------------------------------------------------------------------ hjemmesiden
class WP:
    def __init__(self, spaces, *, meta=False, front=0):
        self.spaces, self.meta, self.front, self.calls = spaces, meta, front, []

    async def __call__(self, acc, method, path, *, base="wp/v2/", **kw):
        self.calls.append((method, base + path, kw))
        if not base:
            return Resp(200, {"namespaces": self.spaces})
        if path == "settings":
            return Resp(200, {"page_on_front": self.front})
        if method == "GET":
            r = Resp(200)
            r._d = [{"id": 5, "link": "https://example.com/priser/"}] if path == "pages" else []
            return r
        return Resp(200, {"meta": kw["json"].get("meta") if self.meta else []})


@pytest.mark.parametrize("spaces,meta,write", [
    (["wp/v2", "seopress/v1"], False, ("PUT", "seopress/v1/posts/5/title-description-metas", {"description": "Ny"})),
    (["rankmath/v1"], False, ("POST", "rankmath/v1/updateMeta", {"objectType": "post", "objectID": 5, "meta": {"rank_math_description": "Ny"}})),
    (["yoast/v1"], True, ("POST", "wp/v2/pages/5", {"meta": {"_yoast_wpseo_metadesc": "Ny"}})),
    (["yoast/v1"], False, None), (["wp/v2"], False, None)])
def test_beskrivelsen_skrives_gennem_sidens_seo_udvidelse(monkeypatch, spaces, meta, write):
    wp, live = WP(spaces, meta=meta), ["Ny"]

    async def seen(url):
        return live[0]
    monkeypatch.setattr(website, "wp", wp)
    monkeypatch.setattr(website, "_live_description", seen)
    acc = {"site_url": "https://example.com", "username": "r", "token": "t"}
    if write is None:
        with pytest.raises(R.PermanentError):
            run(website.set_description(acc, "https://example.com/priser", "Ny"))
        return
    assert run(website.set_description(acc, "https://example.com/priser", "Ny"))["live"]
    m, path, kw = wp.calls[-1]
    assert (m, path, kw["json"]) == write
    live[0] = "Gammel"
    r = run(website.set_description(acc, "https://example.com/priser", "Ny"))
    assert not r["live"] and "cache" in r["message"]                                                       # siger ikke, at den er synlig


def test_forsidens_beskrivelse(monkeypatch):
    acc = {"site_url": "https://example.com", "username": "r", "token": "t"}

    async def seen(url):
        return "Ny"
    monkeypatch.setattr(website, "_live_description", seen)
    monkeypatch.setattr(website, "wp", WP(["seopress/v1"]))
    with pytest.raises(R.PermanentError):
        run(website.set_description(acc, "https://example.com/", "Ny"))
    wp = WP(["seopress/v1"], front=8)
    monkeypatch.setattr(website, "wp", wp)
    run(website.set_description(acc, "https://example.com/", "Ny"))
    assert wp.calls[-1][1] == "seopress/v1/posts/8/title-description-metas"


def test_rettelse_paa_siden_og_artikel_delt_paa_linkedin(users, monkeypatch):  # noqa: F811
    _, a, _ = users
    seen = []

    async def fake(acc, url, text):
        seen.append((url, text))
        return {"message": "Beskrivelsen er rettet og kan ses på siden"}
    monkeypatch.setattr(website, "set_description", fake)

    async def go():
        async with client() as c:
            b = await biz(c, a)
            async with business_session(SessionLocal, await uid(), b) as db:
                await A.save(db, "wordpress", "", {"site_url": "https://example.com", "username": "r"}, "hemmeligt-token-1234")
                i = MkSeoIssue(url="https://example.com/priser", key="description", title="Beskrivelse", fix="Ny tekst", severity="high", priority=1)
                art = MkContent(kind="article", platform="wordpress", title="Rene vinduer", body="# Overskrift\n\nSådan får du **rene** vinduer.", status="published", url="https://example.com/vinduer", hashtags=[], media=[], history=[], review={}, metrics={}, version=1)
                raw = MkContent(kind="article", platform="wordpress", title="Kladde", body="x", status="draft", hashtags=[], media=[], history=[], review={}, metrics={}, version=1)
                db.add_all([i, art, raw])
                await db.commit()
                ids = i.id, art.id, raw.id
            assert "rettet" in (await ok(await c.post(f"{M}/b/{b}/seo/issues/{ids[0]}/apply", headers=a)))["message"]
            assert seen == [("https://example.com/priser", "Ny tekst")]
            d = await ok(await c.post(f"{M}/b/{b}/content/{ids[1]}/share", headers=a))
            assert d["platform"] == "linkedin" and d["status"] == "draft" and d["body"] == "Rene vinduer\n\nSådan får du rene vinduer.\n\nhttps://example.com/vinduer"
            assert (await c.post(f"{M}/b/{b}/content/{ids[2]}/share", headers=a)).status_code == 400
    run(go())
