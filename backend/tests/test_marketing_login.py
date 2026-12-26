"""Forbind konti med ét login (Meta, LinkedIn, WordPress) og flyt indhold i kalenderen. Tjenesterne er efterlignet; database og app er rigtige."""
import os
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import select  # noqa: E402

from app.db.models import InfraTask, Secret  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session  # noqa: E402
from app.infra.engines import social as SO  # noqa: E402
from app.marketing import login as L  # noqa: E402
from app.marketing.core import now  # noqa: E402
from test_marketing_api import M, Resp, biz, fb, net, ok  # noqa: E402,F401
from test_tenant_api import client, run, users  # noqa: E402,F401,F811


class Services:
    """Meta og LinkedIn, som de svarer på login, sider og testkald."""
    def __init__(self):
        self.calls = []

    async def __call__(self, method, url, *, token="", headers=None, **kw):
        self.calls.append((method, url, token, kw))
        path = urlsplit(url).path
        if path.endswith("/oauth/access_token"):
            return Resp(200, {"access_token": "LANGT-brugertoken" if kw["data"].get("grant_type") else "kort-token", "expires_in": 5184000})
        if path.endswith("/me/accounts"):
            assert token == "LANGT-brugertoken"
            return Resp(200, {"data": [
                {"id": "111", "name": "Success Cleaning", "access_token": "side-token-111-hemmelig", "instagram_business_account": {"id": "999", "username": "successcleaning"}},
                {"id": "222", "name": "En anden side", "access_token": "side-token-222-hemmelig"}]})
        if path.endswith("/me/adaccounts"):
            return Resp(200, {"data": [{"account_id": "555", "name": "Annoncer", "currency": "DKK"}]})
        if path.endswith("/accessToken"):
            return Resp(200, {"access_token": "linkedin-hemmeligt-token", "expires_in": 5184000})
        if path.endswith("/userinfo"):
            return Resp(200, {"sub": "abC123", "name": "Rene"})
        if path.endswith("/organizationAcls"):
            return Resp(200, {"elements": [{"organization": "urn:li:organization:7700"}, {"organization": "urn:li:organization:7700"}]})
        if "/organizations/7700" in path:
            return Resp(200, {"localizedName": "Success Cleaning ApS"})
        return Resp(200, {"id": path.rsplit("/", 1)[-1], "name": "Testet navn", "username": "successcleaning"})


@pytest.fixture()
def svc(monkeypatch):
    s = Services()
    monkeypatch.setattr(SO, "_http", s)
    return s


async def keys(c, admin):
    for n, v in ((L.META_ID, "424242424242424"), (L.META_SECRET, "meta-app-hemmelig"), (L.LI_ID, "78abcdefghijkl"), (L.LI_SECRET, "li-hemmelig")):
        assert (await c.put("/api/secrets", json={"name": n, "value": v}, headers=admin)).status_code == 200


async def go_to(c, h, b, kind, **kw):
    return (await ok(await c.post(f"{M}/b/{b}/login", json={"kind": kind, **kw}, headers=h)))["auth_url"]


async def come_back(c, path, **q):
    r = await c.get(path, params=q)
    assert r.status_code == 302 and r.headers["cache-control"] == "no-store"
    return {k: v[0] for k, v in parse_qs(urlsplit(r.headers["location"]).query).items()}, r.headers["location"]


def test_facebook_og_instagram_med_et_login(users, svc):
    admin, a, b_user = users

    async def go():
        async with client() as c:
            b, other = await biz(c, a), await biz(c, a, "Nordical Media")
            r = await c.post(f"{M}/b/{b}/login", json={"kind": "meta"}, headers=a)
            assert r.status_code == 400 and "ikke registreret" in r.json()["detail"]                    # ærlig besked, før appen findes
            await keys(c, admin)
            st = await ok(await c.get(f"{M}/login", headers=a))
            assert st["meta"] and st["linkedin"] and st["redirect_uri"].endswith("/api/marketing/public/login/callback") and "hemmelig" not in str(st)
            u = await go_to(c, a, b, "meta")
            q = parse_qs(urlsplit(u).query)
            assert u.startswith("https://www.facebook.com/v") and "pages_manage_posts" in q["scope"][0] and "meta-app-hemmelig" not in u
            back, loc = await come_back(c, f"{M}/public/login/callback", state=q["state"][0], code="kode")
            assert back["mk_virksomhed"] == str(b) and "token" not in loc
            pick = back["mk_valg"]
            again, _ = await come_back(c, f"{M}/public/login/callback", state=q["state"][0], code="kode")
            assert "udløb" in again["mk_fejl"]                                                          # tilstanden kan kun bruges én gang
            # valget kan kun bruges af den bruger og virksomhed, der startede
            assert (await c.get(f"{M}/b/{other}/login/{pick}", headers=a)).status_code == 404
            assert (await c.get(f"{M}/b/{b}/login/{pick}", headers=b_user)).status_code == 404
            ch = await ok(await c.get(f"{M}/b/{b}/login/{pick}", headers=a))
            assert [f["id"] for f in ch["found"]] == ["facebook:111", "instagram:999", "facebook:222"] and "token" not in str(ch)
            url = f"{M}/b/{b}/login/{pick}"
            assert (await c.post(url, json={"ids": ["facebook:111", "facebook:222"]}, headers=a)).status_code == 400   # én side pr. virksomhed
            assert (await c.post(url, json={"ids": ["facebook:404"]}, headers=a)).status_code == 400
            out = await ok(await c.post(url, json={"ids": ["facebook:111", "instagram:999"]}, headers=a))
            assert [(x["platform"], x["status"]) for x in out] == [("facebook", "ok"), ("instagram", "ok")] and "token" not in str(out)
            assert (await c.post(url, json={"ids": ["facebook:111"]}, headers=a)).status_code == 404    # valget er brugt
            assert all(x["account"] is None for x in await ok(await c.get(f"{M}/b/{other}/accounts", headers=a)))
        async with system_session(SessionLocal) as s:
            assert not [x.name for x in (await s.scalars(select(Secret))).all() if x.name.startswith("cstate:")]
    run(go())


def test_linkedin_og_annoncekonto_udloeber_og_afvist_login_forklares(users, svc):
    admin, a, _ = users

    async def go():
        async with client() as c:
            b = await biz(c, a)
            await keys(c, admin)
            for kind, urn in (("linkedin_page", "urn:li:organization:7700"), ("linkedin_profile", "urn:li:person:abC123")):
                state = parse_qs(urlsplit(await go_to(c, a, b, kind)).query)["state"][0]
                back, _ = await come_back(c, f"{M}/public/login/callback", state=state, code="k")
                found = (await ok(await c.get(f"{M}/b/{b}/login/{back['mk_valg']}", headers=a)))["found"]
                assert len(found) == 1
                out = await ok(await c.post(f"{M}/b/{b}/login/{back['mk_valg']}", json={"ids": [found[0]["id"]]}, headers=a))
                assert out[0]["fields"]["author_urn"] == urn and out[0]["fields"]["expires_at"] > str(now())
            state = parse_qs(urlsplit(await go_to(c, a, b, "meta_ads")).query)["state"][0]
            back, _ = await come_back(c, f"{M}/public/login/callback", state=state, code="k")
            assert (await ok(await c.post(f"{M}/b/{b}/login/{back['mk_valg']}", json={"ids": ["meta_ads:555"]}, headers=a)))[0]["status"] == "ok"
            state = parse_qs(urlsplit(await go_to(c, a, b, "meta")).query)["state"][0]
            back, _ = await come_back(c, f"{M}/public/login/callback", state=state, error="access_denied", error_description="Du sagde nej")
            assert back["mk_fejl"] == "Du sagde nej" and "mk_valg" not in back
    run(go())


def test_wordpress_uden_app_og_kun_for_den_valgte_side(users, svc, monkeypatch):
    _, a, _ = users

    async def go():
        from app.marketing import website

        async def wp(acc, method, path, **kw):
            assert acc["token"] == "abcd efgh ijkl" and acc["site_url"] == "https://example.com"
            return Resp(200, {"name": "rene"})
        monkeypatch.setattr(website, "wp", wp)
        async with client() as c:
            b = await biz(c, a)
            assert (await c.post(f"{M}/b/{b}/login", json={"kind": "wordpress", "site": "https://127.0.0.1"}, headers=a)).status_code == 400
            for site, good in (("https://ondsindet.dk", False), ("https://example.com", True)):
                u = await go_to(c, a, b, "wordpress", site="example.com")
                assert u.startswith("https://example.com/wp-admin/authorize-application.php?")
                done = urlsplit(parse_qs(urlsplit(u).query)["success_url"][0]).path
                back, loc = await come_back(c, done, site_url=site, user_login="rene", password="abcd efgh ijkl")
                assert ("mk_valg" in back) is good and "abcd" not in loc
            out = await ok(await c.post(f"{M}/b/{b}/login/{back['mk_valg']}", json={"ids": ["wordpress:site"]}, headers=a))
            assert out[0]["status"] == "ok" and out[0]["fields"]["username"] == "rene"
    run(go())


def test_man_sendes_kun_tilbage_til_egne_adresser():
    own = ["https://app.test", "https://eget-domaene.dk/"]
    assert L.return_url("https://eget-domaene.dk/app/?x=1", own, "https://app.test/") == "https://eget-domaene.dk/app/"
    for bad in ("https://ondsindet.dk/", "https://app.test.ondsindet.dk/", "https://app.test@ondsindet.dk/", "javascript:alert(1)", ""):
        assert L.return_url(bad, own, "https://app.test/") == "https://app.test/"


def test_flyt_i_kalenderen(users, net):
    _, a, _ = users

    async def go():
        async with client() as c:
            b = await biz(c, a)
            await fb(c, a, b)
            p = await ok(await c.post(f"{M}/b/{b}/content", json={"kind": "post", "platform": "facebook", "body": "Hej"}, headers=a))
            url, t1, t2 = f"{M}/b/{b}/content/{p['id']}", now() + timedelta(days=2), now() + timedelta(days=5)
            moved = await ok(await c.post(f"{url}/move", json={"when": t1.isoformat()}, headers=a))
            assert moved["status"] == "draft" and moved["version"] == 1 and moved["scheduled_at"][:10] == str(t1.date())
            assert (await ok(await c.post(f"{url}/publish", json={"version": 1, "when": t1.isoformat()}, headers=a)))["status"] == "scheduled"
            assert (await c.post(f"{url}/move", json={"when": (now() - timedelta(days=1)).isoformat()}, headers=a)).status_code == 400
            assert (await c.post(f"{url}/move", json={"when": None}, headers=a)).status_code == 400
            assert (await ok(await c.post(f"{url}/move", json={"when": t2.isoformat()}, headers=a)))["status"] == "scheduled"
            async with system_session(SessionLocal) as s:
                live = [t for t in (await s.scalars(select(InfraTask).where(InfraTask.kind == "social.publish"))).all() if t.status not in ("cancelled", "succeeded", "failed")]
            assert len(live) == 1 and abs((live[0].run_after - t2).total_seconds()) < 2                 # kun én udgivelse tilbage, på den nye tid
            assert net.posts() == []
    run(go())
