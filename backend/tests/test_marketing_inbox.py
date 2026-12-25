"""SUCCESS MARKETING: indbakken og hele annoncer hos Meta og Google mod rigtig Postgres. Platformene er efterlignet."""
import asyncio
import json
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from app.db.session import SessionLocal  # noqa: E402
from app.marketing import accounts as A  # noqa: E402
from app.marketing import adbuild, inbox  # noqa: E402
from app.marketing.models import MkAd, MkAsset  # noqa: E402
from app.marketing.scope import business_session  # noqa: E402
from test_marketing_api import M, Net, Resp, biz, fb, net, ok, uid  # noqa: E402,F401
from test_tenant_api import client, run, users  # noqa: E402,F401

POSTS = {"data": [{"id": "p1", "message": "Forår", "permalink_url": "https://facebook.com/p1", "comments": {"data": [
    {"id": "c1", "message": "Hvad koster det?", "from": {"id": "9", "name": "Kim"}, "created_time": "2026-05-01T08:00:00+0000"},
    {"id": "c2", "message": "Tak!", "from": {"id": "123", "name": "Siden"}, "created_time": "2026-05-01T09:00:00+0000"},
    {"id": "c3", "message": "<img src=x onerror=alert(1)>", "created_time": "2026-05-01T10:00:00+0000"}]}}]}


def test_egne_svar_er_ikke_nye_kommentarer():
    rows = inbox.rows_of("facebook", POSTS, "123")
    assert [r["external_id"] for r in rows] == ["c1", "c3"] and rows[0]["author"] == "Kim" and rows[1]["author"] == ""
    ig = inbox.rows_of("instagram", {"data": [{"caption": "x", "comments": {"data": [{"id": "1", "text": "Fint", "username": "ib", "timestamp": "2026-05-01T08:00:00+0000"}]}}]}, "5")
    assert ig[0]["author"] == "ib" and ig[0]["text"] == "Fint"


def test_indbakke_svar_sendes_kun_af_brugeren_og_kun_en_gang(users, net):  # noqa: F811
    _, a, other = users

    async def go():
        real, u = Net.__call__, await uid()

        async def fake(self, method, url, **kw):
            if url.endswith("/published_posts"):
                self.calls.append((method, url, kw))
                return Resp(200, POSTS)
            if url.endswith("/c3/comments"):
                self.calls.append((method, url, kw))
                return Resp(503, {})
            return await real(self, method, url, **kw)
        Net.__call__ = fake
        try:
            async with client() as c:
                b, b2 = await biz(c, a), await biz(c, a, "Nordlys Byg A/S")
                await fb(c, a, b)
                p = f"{M}/b/{b}/inbox"
                assert (await ok(await c.post(p + "/sync", headers=a)))["new"] == 2
                assert (await ok(await c.post(p + "/sync", headers=a)))["new"] == 0                     # ingen dubletter
                box = await ok(await c.get(p, headers=a))
                assert box["unread"] == 2 and (await ok(await c.get(f"{M}/b/{b2}/inbox", headers=a)))["comments"] == []
                one = next(x["id"] for x in box["comments"] if x["author"] == "Kim")
                two = next(x["id"] for x in box["comments"] if x["id"] != one)
                assert (await c.post(f"{M}/b/{b2}/inbox/{one}/reply", json={"text": "x"}, headers=a)).status_code == 404
                assert (await c.post(f"{p}/{one}/reply", json={"text": "x"}, headers=other)).status_code == 404
                async with business_session(SessionLocal, u, b) as db:                                    # et forslag sender intet
                    await inbox.suggest(db, one, "Skriv til os, så får du en pris.", "mk_social")
                sends = lambda: [k for k in net.calls if k[0] == "POST" and k[1].endswith("/comments")]   # noqa: E731
                assert not sends()
                await ok(await c.post(f"{M}/stop", json={"on": True}, headers=a))
                assert (await c.post(f"{p}/{one}/reply", json={"text": "Hej Kim"}, headers=a)).status_code == 423
                await ok(await c.post(f"{M}/stop", json={"on": False}, headers=a))
                rs = await asyncio.gather(*(c.post(f"{p}/{one}/reply", json={"text": "Hej Kim"}, headers=a) for _ in range(3)))
                assert sorted(r.status_code for r in rs) == [200, 400, 400] and len(sends()) == 1
                assert sends()[0][1].endswith("/c1/comments") and sends()[0][2]["data"]["message"] == "Hej Kim"
                # platformen svarer uklart: der prøves ikke igen, før brugeren har afklaret det
                assert (await c.post(f"{p}/{two}/reply", json={"text": "Hej"}, headers=a)).status_code == 400
                assert (await c.post(f"{p}/{two}/reply", json={"text": "Hej"}, headers=a)).status_code == 400 and len(sends()) == 2
                st = {x["id"]: x["status"] for x in (await ok(await c.get(p, headers=a)))["comments"]}
                assert st == {one: "replied", two: "uncertain"}
                assert (await ok(await c.post(f"{p}/{two}/done", json={"on": False}, headers=a)))["status"] == "new"
                assert (await ok(await c.post(f"{p}/{two}/hide", json={"on": True}, headers=a)))["status"] == "hidden"
        finally:
            Net.__call__ = real
    run(go())


def _ad(**kw):
    base = dict(platform="google", name="Vinduer", objective="traffic", landing_url="https://example.com", variants=[
        {"headline": "Vinduespolering", "text": "Fast pris og fast aftale."}, {"headline": "Rene vinduer", "text": "Ring og få et tilbud."}, {"headline": "I hele Midtjylland", "text": "x" * 91}],
        setup={"keywords": ["vinduespolering herning"], "places": []})
    return MkAd(**{**base, **kw})


def test_google_kampagnen_er_en_samlet_transaktion_paa_pause():
    a = _ad()
    assert adbuild.missing(a) == []
    assert "søgeord" in adbuild.missing(_ad(setup={})) and any("overskrifter" in m for m in adbuild.missing(_ad(variants=[])))
    ops = adbuild.google_ops(a, "1234567890", 75.5, [adbuild.GOOGLE_DK], "nr. 1")
    camp = next(o["campaignOperation"]["create"] for o in ops if "campaignOperation" in o)
    assert camp["status"] == "PAUSED" and camp["containsEuPoliticalAdvertising"].startswith("DOES_NOT")
    assert ops[0]["campaignBudgetOperation"]["create"]["amountMicros"] == "75500000"
    rsa = ops[-1]["adGroupAdOperation"]["create"]["ad"]["responsiveSearchAd"]
    assert len(rsa["headlines"]) == 3 and len(rsa["descriptions"]) == 2                                     # den for lange tekst er udeladt


def test_meta_annonce_bygges_helt_paa_pause_og_genoptages_uden_dubletter(users, net):  # noqa: F811
    _, a, _ = users

    async def go():
        real, u, fail = Net.__call__, await uid(), {"ads": 1}

        async def fake(self, method, url, **kw):
            edge = url.rsplit("/", 1)[1]
            if method == "POST" and edge in ("adsets", "adcreatives", "ads"):
                self.calls.append((method, url, kw))
                if edge == "ads" and len([k for k in self.calls if k[1].endswith("/ads")]) == 2 and fail["ads"]:
                    fail["ads"] = 0
                    return Resp(400, {"error": {"message": "nej"}})
                return Resp(200, {"id": f"{edge}-{len(self.calls)}"})
            return await real(self, method, url, **kw)
        Net.__call__ = fake
        try:
            async with client() as c:
                b = await biz(c, a)
                await fb(c, a, b)
                async with business_session(SessionLocal, u, b) as db:
                    await A.save(db, "meta_ads", "", {"ad_account_id": "999"}, "hemmeligt-token-1234")
                    img = MkAsset(title="Kontor", kind="image", url="https://cdn.test/k.jpg", status="approved")
                    db.add(img)
                    await db.commit()
                    iid = img.id
                await ok(await c.put(f"{M}/b/{b}/rules", json={"ad_daily_limit_dkk": 150, "ad_monthly_limit_dkk": 10000}, headers=a))
                x = await ok(await c.post(f"{M}/b/{b}/ads", headers=a, json={"platform": "meta", "name": "Forår", "objective": "traffic", "daily_budget_dkk": 100, "landing_url": "https://example.com",
                             "variants": [{"headline": "A", "text": "Tekst A", "cta": "Få et tilbud"}, {"headline": "B", "text": "Tekst B"}], "setup": {"asset_id": iid}}))
                assert x["missing"] == []
                url = f"{M}/b/{b}/ads/{x['id']}/start"
                r = await c.post(url, json={"daily_budget_dkk": 100}, headers=a)
                assert r.status_code == 400 and "Annonce 2" in r.json()["detail"]
                r = await ok(await c.post(url, json={"daily_budget_dkk": 100}, headers=a))                  # fortsætter, hvor den slap
                assert r["status"] == "paused" and "Hele annoncen" in r["message"]
                made = lambda e: [k for k in net.calls if k[0] == "POST" and k[1].endswith("/" + e)]        # noqa: E731
                assert len(made("campaigns")) == len(made("adsets")) == 1 and len(made("ads")) == 3          # 1 + 1 afvist + 1
                assert made("campaigns")[0][2]["data"]["status"] == "PAUSED" and net.status == "PAUSED"
                s = made("adsets")[0][2]["data"]
                assert s["dsa_payor"] == s["dsa_beneficiary"] == "Success Cleaning ApS" and json.loads(s["targeting"])["geo_locations"] == {"countries": ["DK"]}
                assert json.loads(made("adcreatives")[0][2]["data"]["object_story_spec"])["link_data"]["call_to_action"]["type"] == "GET_QUOTE"
                assert (await ok(await c.post(url, json={"daily_budget_dkk": 100}, headers=a)))["status"] == "active" and len(made("campaigns")) == 1
        finally:
            Net.__call__ = real
    run(go())
