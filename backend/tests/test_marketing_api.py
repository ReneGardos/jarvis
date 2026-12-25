"""SUCCESS MARKETING mod rigtig Postgres og den rigtige app: isolation mellem brugere og virksomheder, planer med agenter, godkendelser,
udgivelse uden dubletter, nødstop, annonceloft, samtykke og afmelding, dagsplan. Platformene er erstattet af en falsk HTTP-tjeneste."""
import asyncio
import json
import os
import re
from datetime import timedelta

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import func, select  # noqa: E402

from app.db.models import Approval, Automation, InfraTask, Job, SocialPost, User  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session, user_session  # noqa: E402
from app.infra import runtime as R  # noqa: E402
from app.infra import service as S  # noqa: E402
from app.infra.engines import social as SO  # noqa: E402
from app.marketing import schedule  # noqa: E402
from app.marketing.models import (MkAd, MkBusiness, MkCampaign, MkCompany, MkContent, MkDeal, MkMetric, MkNote, MkRun, MkSend, MkSubscriber,  # noqa: E402
                                  MkTask)
from app.marketing.scope import ALL, BusinessViolation, business_session, set_business  # noqa: E402
from app.orchestration import service  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811

M = "/api/marketing"


class Resp:
    def __init__(self, status=200, data=None):
        self.status_code, self._d, self.text = status, data or {}, json.dumps(data or {})
        self.headers = {}

    def json(self):
        return self._d


class Net:
    """Falsk Meta: husker hvert kald."""
    def __init__(self):
        self.calls, self.mode, self.daily, self.status = [], "ok", 100_00, "PAUSED"

    async def __call__(self, method, url, *, token="", headers=None, **kw):
        self.calls.append((method, url, kw))
        if self.mode == "refuse" and method == "POST":
            return Resp(400, {"error": {"message": "nej"}})
        if url.endswith("/campaigns"):
            return Resp(200, {"id": "777"})
        if url.endswith("/777") and method == "GET":
            return Resp(200, {"effective_status": self.status, "daily_budget": str(self.daily)})
        if url.endswith("/777"):
            self.status = kw["data"]["status"]
            return Resp(200, {"success": True})
        if url.endswith("/insights"):
            from app.marketing.core import today
            return Resp(200, {"data": [{"date_start": str(today()), "spend": "80", "impressions": "1000", "clicks": "20", "actions": [{"action_type": "lead", "value": "4"}]}]})
        return Resp(200, {"id": "123_456", "post_id": "123_456"})

    def posts(self):
        return [c for c in self.calls if c[0] == "POST" and c[1].endswith(("/feed", "/photos"))]


@pytest.fixture()
def net(monkeypatch):
    from app.marketing import ads
    n = Net()
    monkeypatch.setattr(SO, "_http", n)
    monkeypatch.setattr(ads, "_http", n)
    monkeypatch.setenv("PUBLIC_API_URL", "https://api.test")
    return n


async def uid(email="a@jarvis.test"):
    async with system_session(SessionLocal) as s:
        return await s.scalar(select(User.id).where(User.email == email))


async def biz(c, h, name="Success Cleaning ApS", **kw):
    r = await c.post(f"{M}/businesses", json={"name": name, **kw}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()["id"]


async def drain():
    async with system_session(SessionLocal) as s:                # det, der venter på senere, køres nu
        for t in (await s.scalars(select(InfraTask).where(InfraTask.status.in_(("queued", "retrying"))))).all():
            t.run_after = None
        await s.commit()
    return await S.drain(20)


async def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


async def fb(c, h, b):
    """Kobl en Facebook-side på uden at spørge den rigtige tjeneste."""
    async with business_session(SessionLocal, await uid(), b) as db:
        from app.marketing import accounts as A
        await A.save(db, "facebook", "Siden", {"page_id": "123"}, "hemmeligt-token-1234")


# ------------------------------------------------------------------ isolation
def test_isolation_mellem_brugere_og_virksomheder(users, net):
    _, a, b = users

    async def go():
        async with client() as c:
            b1, b2 = await biz(c, a), await biz(c, a, "Nordlys Byg A/S")
            p = await ok(await c.post(f"{M}/b/{b1}/content", json={"kind": "post", "platform": "facebook", "body": "Kun Success"}, headers=a))
            camp = await ok(await c.post(f"{M}/b/{b1}/campaigns", json={"name": "K", "goal": "Leads"}, headers=a))
            # en anden bruger ser intet
            assert (await ok(await c.get(M, headers=b)))["businesses"] == []
            for path in (f"/b/{b1}", f"/b/{b1}/content", f"/b/{b1}/crm", f"/b/{b1}/accounts", f"/b/{b1}/schedule"):
                assert (await c.get(M + path, headers=b)).status_code == 404
            # en anden af brugerens egne virksomheder ser heller intet – heller ikke med et gyldigt id
            assert await ok(await c.get(f"{M}/b/{b2}/content", headers=a)) == []
            assert (await c.post(f"{M}/b/{b2}/content/{p['id']}/publish", json={"version": 1}, headers=a)).status_code == 404
            assert (await c.get(f"{M}/b/{b2}/campaigns/{camp['id']}", headers=a)).status_code == 404
            r = await c.post(f"{M}/b/{b2}/content", json={"kind": "post", "platform": "facebook", "body": "x", "campaign_id": camp["id"]}, headers=a)
            assert r.status_code == 403                                                     # må ikke kobles på en andens kampagne
            assert (await c.get(M)).status_code == 401
        u = await uid()
        async with user_session(SessionLocal, u) as db:                                      # lukket som standard
            with pytest.raises(BusinessViolation):
                await db.scalars(select(MkContent))
            set_business(db, ALL)
            assert len((await db.scalars(select(MkContent))).all()) == 1
            db.add(MkNote(text="x"))
            with pytest.raises(BusinessViolation):
                await db.flush()
        async with business_session(SessionLocal, u, b2) as db:
            assert await db.get(MkContent, p["id"]) is None
            assert (await db.execute(select(func.count()).select_from(MkContent))).scalar() == 0
            assert (await db.execute(select(MkContent.body))).all() == []                    # også enkelte kolonner
            assert (await db.execute(select(MkContent.body).join(MkCampaign, MkCampaign.id == MkContent.campaign_id, isouter=True))).all() == []
            db.add(MkNote(text="x", business_id=b1))
            with pytest.raises(BusinessViolation):
                await db.flush()
    run(go())


# ------------------------------------------------------------------ udgivelse
def test_udgivelse_sker_en_gang_og_kun_den_sete_version(users, net):
    _, a, _ = users

    async def go():
        async with client() as c:
            b = await biz(c, a)
            p = await ok(await c.post(f"{M}/b/{b}/content", json={"kind": "post", "platform": "facebook", "body": "Første", "hashtags": ["rent"]}, headers=a))
            p = await ok(await c.put(f"{M}/b/{b}/content/{p['id']}", json={"kind": "post", "platform": "facebook", "body": "Anden"}, headers=a))
            url = f"{M}/b/{b}/content/{p['id']}/publish"
            assert p["version"] == 2 and (await c.post(url, json={"version": 1}, headers=a)).status_code == 400
            # uden login fejler det tydeligt, og opslaget hænger ikke
            assert (await ok(await c.post(url, json={"version": 2}, headers=a)))["status"] == "scheduled"
            await drain()
            x = (await ok(await c.get(f"{M}/b/{b}/content", headers=a)))[0]
            assert x["status"] == "failed" and x["error"] and not net.posts()
            await fb(c, a, b)
            await ok(await c.post(url, json={"version": 2}, headers=a))
            assert (await c.post(url, json={"version": 2}, headers=a)).status_code == 400
            await drain()
            await drain()
            x = (await ok(await c.get(f"{M}/b/{b}/content", headers=a)))[0]
            assert x["status"] == "published" and x["url"] and len(net.posts()) == 1
            assert (await c.post(url, json={"version": 2}, headers=a)).status_code == 400 and len(net.posts()) == 1
            assert (await c.delete(f"{M}/b/{b}/content/{p['id']}", headers=a)).status_code == 409
            acc = json.dumps(await ok(await c.get(f"{M}/b/{b}/accounts", headers=a)))
            assert "hemmeligt" not in acc
            assert any(e["action"] == "marketing.publish" for e in await ok(await c.get(f"{M}/b/{b}/log", headers=a)))
    run(go())


def test_agent_beder_om_godkendelse_og_brugeren_udfoerer(users, net):
    _, a, other = users

    async def go():
        from app.marketing import content
        u = await uid()
        async with client() as c:
            b = await biz(c, a)
            await fb(c, a, b)
            async with business_session(SessionLocal, u, b) as db:
                x = await content.save(db, kind="post", platform="facebook", body="Fra AI", agent="mk_social")
                with pytest.raises(PermissionError):
                    await content.review(db, x.id, True, "", "mk_social")
                await content.review(db, x.id, True, "", "mk_brand")
                r = await content.request_publish(db, u, x.id, None, "mk_social")
                assert r["status"] == "awaiting"
                assert (await content.request_publish(db, u, x.id, None, "mk_social"))["approval_id"] == r["approval_id"]      # ikke to anmodninger
            q = await ok(await c.get(f"{M}/b/{b}/approvals", headers=a))
            assert len(q) == 1 and "Fra AI" in q[0]["summary"]
            assert (await c.post(f"/api/approvals/{q[0]['id']}/approve", headers=other)).status_code in (400, 404)
            done = await ok(await c.post(f"/api/approvals/{q[0]['id']}/approve", headers=a))
            assert done["ok"], done
            await drain()
            assert len(net.posts()) == 1
            # ændres teksten, bortfalder anmodningen
            async with business_session(SessionLocal, u, b) as db:
                y = await content.save(db, kind="post", platform="facebook", body="Ny", agent="mk_social")
                await content.review(db, y.id, True, "", "mk_brand")
                r = await content.request_publish(db, u, y.id, None, "mk_social")
                await content.save(db, kind="post", platform="facebook", body="Ændret", content_id=y.id, agent="mk_social")
            assert (await c.post(f"/api/approvals/{r['approval_id']}/approve", headers=a)).status_code == 400 and len(net.posts()) == 1
    run(go())


def test_frigivet_kanal_udgiver_selv_inden_for_dagens_loft(users, net):
    _, a, _ = users

    async def go():
        from app.marketing import content
        u = await uid()
        async with client() as c:
            b = await biz(c, a)
            await fb(c, a, b)
            await ok(await c.put(f"{M}/b/{b}/rules", json={"level": 2, "policy": {"auto": ["facebook"], "daily_posts": 1}}, headers=a))
            out = []
            async with business_session(SessionLocal, u, b) as db:
                for i in range(3):
                    x = await content.save(db, kind="post", platform="facebook", body=f"Nr {i}", agent="mk_social", from_web=i == 0)
                    await content.review(db, x.id, True, "", "mk_brand")
                    out.append((await content.request_publish(db, u, x.id, None, "mk_social"))["status"])
            assert out == ["awaiting", "scheduled", "awaiting"]                   # fra nettet → spørg, frigivet → afsted, loft nået → spørg
            await drain()
            assert len(net.posts()) == 1
    run(go())


def test_noedstop_traekker_planlagt_tilbage_og_blokerer(users, net):
    _, a, _ = users

    async def go():
        async with client() as c:
            b = await biz(c, a)
            await fb(c, a, b)
            p = await ok(await c.post(f"{M}/b/{b}/content", json={"kind": "post", "platform": "facebook", "body": "Senere"}, headers=a))
            await ok(await c.post(f"{M}/b/{b}/content/{p['id']}/publish", json={"version": 1, "when": "2030-01-01T09:00"}, headers=a))
            r = await ok(await c.post(f"{M}/stop", json={"on": True}, headers=a))
            assert "1 opslag" in r["text"] and (await ok(await c.get(M, headers=a)))["stopped"]
            await drain()
            assert not net.posts()
            assert (await c.post(f"{M}/b/{b}/content/{p['id']}/publish", json={"version": 1}, headers=a)).status_code == 423
            assert (await c.post(f"{M}/ask", json={"text": "Lav et opslag", "business_id": b}, headers=a)).status_code == 423
            await ok(await c.post(f"{M}/stop", json={"on": False}, headers=a))
            await ok(await c.post(f"{M}/b/{b}/content/{p['id']}/publish", json={"version": 1}, headers=a))      # fortryd → kan sendes igen
            async with system_session(SessionLocal) as s:                       # stoppet, mens opgaven allerede ligger i køen
                (await s.get(MkBusiness, b)).stopped = True
                await s.commit()
            await drain()
            assert not net.posts()
    run(go())


# ------------------------------------------------------------------ annoncer
def test_annoncer_starter_kun_inden_for_loftet_og_vagten_stopper(users, net):
    _, a, _ = users

    async def go():
        from app.marketing import accounts as A
        from app.marketing import ads
        u = await uid()
        async with client() as c:
            b = await biz(c, a)
            async with business_session(SessionLocal, u, b) as db:
                await A.save(db, "meta_ads", "", {"ad_account_id": "999"}, "hemmeligt-token-1234")
            x = await ok(await c.post(f"{M}/b/{b}/ads", json={"platform": "meta", "name": "Leads", "daily_budget_dkk": 100}, headers=a))
            url = f"{M}/b/{b}/ads/{x['id']}/start"
            r = await c.post(url, json={"daily_budget_dkk": 100}, headers=a)
            assert r.status_code == 400 and "loft" in r.json()["detail"] and not net.calls
            await ok(await c.put(f"{M}/b/{b}/rules", json={"ad_daily_limit_dkk": 150, "ad_monthly_limit_dkk": 10000, "level": 3, "policy": {"auto": ["facebook"]}}, headers=a))
            assert (await c.post(url, json={"daily_budget_dkk": 120}, headers=a)).status_code == 400          # ikke det beløb, der står på annoncen
            async with business_session(SessionLocal, u, b) as db:                                             # selv på niveau 3 spørges der
                assert (await ads.request_start(db, u, x["id"], "mk_ads"))["status"] == "awaiting"
            assert not net.calls
            q = (await ok(await c.get(f"{M}/b/{b}/approvals", headers=a)))[0]
            assert q["risk"] == 4 or q["kind"] == "annonce"
            assert (await ok(await c.post(f"/api/approvals/{q['id']}/approve", headers=a)))["ok"]
            made = next(k for k in net.calls if k[1].endswith("/campaigns"))
            assert made[2]["data"]["status"] == "PAUSED" and made[2]["data"]["daily_budget"] == "10000"        # oprettes på pause
            assert (await ok(await c.post(url, json={"daily_budget_dkk": 100}, headers=a)))["status"] == "active" and net.status == "ACTIVE"
            net.daily = 500_00                                                                                  # nogen hæver budgettet hos Meta
            async with business_session(SessionLocal, u, b) as db:
                r = await ads.sync(db)
                assert r["paused"] and net.status == "PAUSED"
                assert (await ads.sync(db))["updated"] == 1
                rows = (await db.scalars(select(MkMetric).where(MkMetric.key == "ad_spend"))).all()
                assert len(rows) == 1 and rows[0].value == 80                                                  # hentet to gange, talt én gang
            k = {i["key"]: i["value"] for i in (await ok(await c.get(f"{M}/b/{b}/analytics", headers=a)))["report"]["kpis"]}
            assert k["ad_spend"] == 80 and k["cpl"] == 20 and k["sessions"] is None and k["roas"] is None
    run(go())


# ------------------------------------------------------------------ e-mail
def test_mail_kun_med_samtykke_en_gang_og_med_afmelding(users, net, monkeypatch):
    _, a, _ = users
    sent = []

    async def deliver(db, user_id, req, *, mode="send", basis="", actor="user"):
        sent.append((req.to[0], req.text, basis))
        return {"ok": True, "status": "sent"}
    from app.services import email_service as E
    monkeypatch.setattr(E, "deliver", deliver)

    async def go():
        async with client() as c:
            b, b2 = await biz(c, a), await biz(c, a, "Nordlys")
            url = f"{M}/b/{b}/email"
            assert (await ok(await c.post(url + "/subscribers", json={"emails": [{"email": "x@y.dk"}], "consent_source": ""}, headers=a)))["added"] == 0
            r = await ok(await c.post(url + "/subscribers", json={"emails": [{"email": "Eva@y.dk", "name": "Eva Holm"}, {"email": "bo@y.dk"}, {"email": "ugyldig"}],
                                                                  "consent_source": "Tilmelding på hjemmesiden"}, headers=a))
            assert r["added"] == 2 and len(r["rejected"]) == 1
            m = await ok(await c.post(url + "/mailings", json={"subject": "Nyt", "body": "Hej {navn}"}, headers=a))
            assert (await ok(await c.post(f"{url}/mailings/{m['id']}/send", json={}, headers=a)))["recipients"] == 2
            assert (await c.post(f"{url}/mailings/{m['id']}/send", json={}, headers=a)).status_code == 400
            await drain()
            await drain()
            assert sorted(s[0] for s in sent) == ["bo@y.dk", "eva@y.dk"] and all(s[2] == "user" for s in sent)
            text = next(s[1] for s in sent if s[0] == "eva@y.dk")
            link = re.search(r"https://api\.test(/api/marketing/public/unsubscribe/\S+)", text).group(1)
            assert "Hej Eva" in text and (await c.get(link)).status_code == 200                               # et kig afmelder ikke
            assert next(s for s in (await ok(await c.get(url, headers=a)))["subscribers"] if s["email"] == "eva@y.dk")["status"] == "active"
            assert "Success Cleaning" in (await c.post(link)).text and (await c.post(link)).status_code == 200
            assert (await c.post(link[:-4] + "xxxx")).status_code == 404
            m2 = await ok(await c.post(url + "/mailings", json={"subject": "Igen", "body": "Hej"}, headers=a))
            await ok(await c.post(f"{url}/mailings/{m2['id']}/send", json={}, headers=a))
            await drain()
            assert [s[0] for s in sent[2:]] == ["bo@y.dk"]
            old = await ok(await c.post(url + "/subscribers", json={"emails": [{"email": "eva@y.dk"}], "consent_source": "Gammel liste", "consent_at": "2020-01-01T00:00:00Z"}, headers=a))
            assert old["added"] == old["updated"] == 0 and old["rejected"]                                    # et gammelt samtykke genopliver ikke
            assert (await ok(await c.get(f"{M}/b/{b2}/email", headers=a)))["subscribers"] == []
        async with system_session(SessionLocal) as s:
            assert await s.scalar(select(func.count()).select_from(MkSend)) == 3
    run(go())


def test_uvis_afsendelse_gentages_ikke(users, net, monkeypatch):
    _, a, _ = users
    n = []

    async def deliver(*args, **kw):
        n.append(1)
        raise TimeoutError("afbrudt")
    from app.services import email_service as E
    monkeypatch.setattr(E, "deliver", deliver)

    async def go():
        async with client() as c:
            b = await biz(c, a)
            url = f"{M}/b/{b}/email"
            await ok(await c.post(url + "/subscribers", json={"emails": [{"email": "bo@y.dk"}], "consent_source": "Hjemmesiden"}, headers=a))
            m = await ok(await c.post(url + "/mailings", json={"subject": "Nyt", "body": "Hej"}, headers=a))
            await ok(await c.post(f"{url}/mailings/{m['id']}/send", json={}, headers=a))
            await drain()
            await drain()
            assert len(n) == 1
    run(go())


# ------------------------------------------------------------------ direktøren og medarbejderne
class Brain:
    """Falsk model: medarbejderne kalder deres rigtige værktøjer, kvalitetskontrollen beder om én rettelse."""
    def __init__(self, plan=None):
        self.plan, self.reject, self.systems = plan, True, []

    def factory(self, db, agent):
        async def llm(messages, tier, json_mode):
            sys_, last = messages[0]["content"], messages[-1]["content"]
            alt = "\n".join(m["content"] for m in messages)
            if sys_.startswith("Uddrag en virksomhedsprofil"):
                return '{"name":"Nordlys Byg A/S","cvr":"12345678","geography":"Aarhus"}'
            if sys_.startswith("I dag er det"):
                return '{"name":"Forår","goal":"10 nye kunder","budget_dkk":99999,"channels":["facebook","linkedin"]}'
            if sys_.startswith("Du er JARVIS-manageren på serveren"):
                self.systems.append(alt)
                return self.plan or '{"goal":"","steps":[]}'
            if sys_.startswith("Du er Jarvis. Skriv det endelige svar"):
                return "Færdigt svar fra direktøren."
            if sys_.startswith("Du er en kritisk kollega"):
                return '{"issues": []}'
            if "Du planlægger en opgave" in sys_:
                return '{"trin": ["Gør det"]}'
            if "kvalitetskontrollant" in last:
                return '{"ok": true, "issues": [], "summary": "ok"}'
            if not agent.startswith("mk_"):
                return "Ok."
            self.systems.append(alt)
            used = [m["content"] for m in messages if m["role"] == "user" and "Resultat" in m["content"] or "mk_" in m["content"] and m["role"] == "assistant"]
            step = len([m for m in messages if m["role"] == "assistant"])
            if agent == "mk_social" and step == 0:
                ids = re.findall(r"- id (\d+) ", alt)
                return json.dumps({"tool": "mk_content", "args": {"kind": "post", "platform": "facebook", "tekst": "Rettet tekst" if ids else "Første tekst",
                                                                  **({"id": int(ids[0])} if ids else {})}})
            if agent == "mk_brand" and step == 0:
                return '{"tool": "mk_list", "args": {"type": "content"}}'
            if agent == "mk_brand" and step == 1:
                cid = int(re.findall(r'"id": ?(\d+)', last)[0])
                ok_, self.reject = not self.reject, False
                return json.dumps({"tool": "mk_review", "args": {"id": cid, "ok": ok_, "bemærkninger": "" if ok_ else "Tonen er forkert"}})
            assert used is not None
            return "Færdig med opgaven."
        return llm


async def finish(c, h, jid, n=60):
    for _ in range(n):
        d = await ok(await c.post(f"/api/jobs/{jid}/advance", headers=h))
        if d["job"]["terminal"]:
            return d["job"]
    raise AssertionError(d)


def test_kampagne_fra_saetning_til_godkendt_udgivelse(users, net, monkeypatch):
    _, a, _ = users
    br = Brain()
    monkeypatch.setattr(service, "llm_factory", br.factory)

    async def go():
        async with client() as c:
            b, b2 = await biz(c, a, geography="Aarhus"), await biz(c, a, "Hemmelig Konkurrent ApS", description="må ikke ses")
            await fb(c, a, b)
            q = await ok(await c.post(f"{M}/ask", json={"text": "Start en kampagne der skaffer leads"}, headers=a))
            assert q["type"] == "question" and len(q["choices"]) == 2                                          # uklart → spørg
            r = await ok(await c.post(f"{M}/ask", json={"text": "Start en kampagne for Success Cleaning der skaffer leads"}, headers=a))
            assert r["type"] == "campaign" and r["business_id"] == b
            k = await ok(await c.get(f"{M}/b/{b}/campaigns/{r['campaign_id']}", headers=a))
            assert k["budget_dkk"] == 0 and k["status"] == "working" and len(k["phases"]) == 10                # intet tal i teksten → intet opdigtet budget
            assert (await c.post(f"{M}/b/{b}/campaigns/{r['campaign_id']}/start", headers=a)).status_code == 400
            j = await finish(c, a, r["job_id"])
            assert j["status"] == "succeeded", j
            assert not any("må ikke ses" in s for s in br.systems) and any("Success Cleaning" in s for s in br.systems)
            x = (await ok(await c.get(f"{M}/b/{b}/content", headers=a)))[0]
            assert x["status"] == "changes" and x["review"]["by"] == "mk_brand" and x["campaign_id"] == r["campaign_id"]
            t = await ok(await c.get(f"{M}/b/{b}/tasks", headers=a))
            fix = next(z for z in t["tasks"] if z["agent"] == "plan" and "Rettelser" in z["title"])             # sendt tilbage til medarbejderen
            assert (await finish(c, a, fix["job_id"]))["status"] == "succeeded"
            x = (await ok(await c.get(f"{M}/b/{b}/content", headers=a)))[0]
            assert x["body"] == "Rettet tekst" and x["version"] == 2 and x["status"] == "reviewed" and not net.posts()
            assert (await ok(await c.get(f"{M}/b/{b}/campaigns/{r['campaign_id']}", headers=a)))["status"] == "approval"
            ap = await ok(await c.post(f"{M}/b/{b}/campaigns/{r['campaign_id']}/approve", headers=a))
            assert ap["scheduled"] == 1
            await drain()
            assert len(net.posts()) == 1
            assert await ok(await c.get(f"{M}/b/{b2}/tasks", headers=a)) == {"stats": {}, "tasks": []}
            ov = await ok(await c.get(M, headers=a))
            assert len(ov["team"]) == 15 and ov["active"] == []
    run(go())


def test_direktoeren_bruger_kun_sit_eget_hold(users, net, monkeypatch):
    _, a, _ = users
    br = Brain('{"goal":"x","steps":[{"id":"s1","agent":"mk_social","task":"Skriv et opslag"},{"id":"s2","agent":"dev","task":"Kør kode"}]}')
    monkeypatch.setattr(service, "llm_factory", br.factory)

    async def go():
        async with client() as c:
            b = await biz(c, a)
            r = await ok(await c.post(f"{M}/ask", json={"text": "Få Marketing Director til at analysere vores vækstmuligheder", "business_id": b}, headers=a))
            assert r["type"] == "plan"
            j = await finish(c, a, r["job_id"])
            assert {s["agent"] for s in j["steps"]} <= {"mk_social", "mk_director", "mk_strategy"}, j["steps"]
            j = (await c.get(f"/api/jobs/{r['job_id']}", headers=a)).json()
            assert j["review"].get("mk", {}).get("business_id") == b                       # bindingen overlever hele forløbet
        async with system_session(SessionLocal) as s:
            kids = (await s.scalars(select(MkTask).where(MkTask.agent != "plan"))).all()
            assert kids and all(k.business_id == b for k in kids)
    run(go())


def test_almindelig_opgave_kan_ikke_bruge_marketingvaerktoejer(users, net):
    _, a, _ = users

    async def go():
        from app.tools.framework import ToolContext, registry
        async with client() as c:
            b = await biz(c, a)
        async with user_session(SessionLocal, await uid()) as db:
            from app.services.assistant import load_policy
            pol = await load_policy(db)
            r = await registry.execute(ToolContext(actor="agent", agent="main", db=db, policy=pol), "mk_note", {"tekst": "hej hej", "_business": b})
            assert not r["ok"] and "virksomhed" in r["error"]
            r = await registry.execute(ToolContext(actor="agent", agent="mk_ads", db=db, policy=pol), "mk_ad_now", {"_business": b, "ad_id": 1, "daily_budget_dkk": 1})
            assert not r["ok"]
    run(go())


def test_tilfoej_virksomhed_og_resultater_paa_dansk(users, net, monkeypatch):
    _, a, _ = users
    monkeypatch.setattr(service, "llm_factory", Brain().factory)

    async def go():
        async with client() as c:
            r = await ok(await c.post(f"{M}/ask", json={"text": "Tilføj denne virksomhed til SUCCESS MARKETING: Nordlys Byg A/S, CVR 12345678, Aarhus"}, headers=a))
            assert r["type"] == "business" and r["business"]["cvr"] == "12345678" and r["business"]["level"] == 1 and "mangler" in r["text"]
            await biz(c, a)
            r = await ok(await c.post(f"{M}/ask", json={"text": "Vis marketingresultaterne for alle mine virksomheder"}, headers=a))
            assert r["type"] == "answer" and "Nordlys" in r["text"] and "Success Cleaning" in r["text"] and "ingen data" in r["text"]
            assert len(await ok(await c.get(f"{M}/compare", headers=a))) == 2
            assert (await ok(await c.post(f"{M}/ask", json={"text": "Nødstop"}, headers=a)))["type"] == "stop"
    run(go())


# ------------------------------------------------------------------ CRM, dagsplan, medier
def test_crm(users, net):
    _, a, _ = users

    async def go():
        async with client() as c:
            b = await biz(c, a)
            u = f"{M}/b/{b}/crm"
            d = await ok(await c.post(u + "/leads", json={"name": "Kontorhuset A/S", "cvr": "87654321", "value_dkk": 12000}, headers=a))
            assert d["new"] and not (await ok(await c.post(u + "/leads", json={"name": "KONTORHUSET A/S"}, headers=a)))["new"]
            await ok(await c.post(f"{u}/deals/{d['id']}/activities", json={"kind": "quote", "text": "Tilbud", "amount_dkk": 15000}, headers=a))
            await ok(await c.patch(f"{u}/deals/{d['id']}", json={"stage": "won"}, headers=a))
            k = {i["key"]: i["value"] for i in (await ok(await c.get(f"{M}/b/{b}/dashboard", headers=a)))["report"]["kpis"]}
            assert k["leads"] == 1 and k["customers"] == 1 and k["revenue"] == 15000 and k["cac"] is None
            one = await ok(await c.get(f"{u}/deals/{d['id']}", headers=a))
            assert {x["kind"] for x in one["activities"]} == {"quote", "stage"}
            from app.marketing import crm
            async with business_session(SessionLocal, await uid(), b) as db:
                with pytest.raises(ValueError):
                    await crm.add_lead(db, {"name": "Uden kilde"}, by="mk_leads")
                x, _ = await crm.add_lead(db, {"name": "Ny", "source": "CVR"}, by="mk_leads")
                with pytest.raises(PermissionError):
                    await crm.update_deal(db, x.id, {"stage": "won"}, by="mk_sales")
            await ok(await c.delete(f"{u}/companies/{d['company_id']}", headers=a))
        async with system_session(SessionLocal) as s:
            assert (await s.scalars(select(MkCompany.name))).all() == ["Ny"] and await s.scalar(select(func.count()).select_from(MkDeal)) == 1
    run(go())


def test_dagsplan_i_automation_center_koerer_en_gang_om_dagen(users, net):
    _, a, _ = users

    async def go():
        u = await uid()
        async with client() as c:
            b = await biz(c, a)
            r = await ok(await c.put(f"{M}/b/{b}/schedule", json={"on": True, "slots": {"seo": "14:30", "leads": ""}}, headers=a))
            assert r["automations"] == 8
            await ok(await c.put(f"{M}/b/{b}/schedule", json={"on": True, "slots": {"seo": "14:45", "leads": ""}}, headers=a))
            async with system_session(SessionLocal) as s:
                rows = (await s.scalars(select(Automation).where(Automation.kind == "marketing"))).all()
                assert len(rows) == 8 and next(x for x in rows if x.config["slot"] == "seo").cron == "45 14 * * *" and all(x.user_id == u for x in rows)
            out = await asyncio.gather(*(schedule.run_slot(u, b, "report") for _ in range(3)))
            assert len([o for o in out if o]) == 1                                                             # tre samtidige hjerteslag → én rapport
            assert await schedule.run_slot(u, b, "report") is None
            assert "Niveau 1" in await schedule.run_slot(u, b, "content")
            # fejler et punkt, gemmes fejlen, og det prøves igen – højst tre gange
            boom = {"n": 0}

            async def bad(db, user_id, x):
                boom["n"] += 1
                raise RuntimeError("kilden er nede")
            orig, schedule._DO["analysis"] = schedule._DO["analysis"], bad
            try:
                for _ in range(5):
                    try:
                        await schedule.run_slot(u, b, "analysis")
                    except RuntimeError:
                        pass
            finally:
                schedule._DO["analysis"] = orig
            assert boom["n"] == 3
            s = await ok(await c.get(f"{M}/b/{b}/schedule", headers=a))
            assert next(x for x in s["runs"] if x["slot"] == "analysis")["status"] == "error"
            await ok(await c.put(f"{M}/b/{b}/schedule", json={"on": False}, headers=a))
        async with system_session(SessionLocal) as s:
            assert not (await s.scalars(select(Automation).where(Automation.kind == "marketing"))).all()
    run(go())


def test_mediebibliotek_og_underskrevet_adresse(users, net):
    _, a, other = users

    async def go():
        from app.marketing import media
        from app.marketing.models import MkAsset
        async with client() as c:
            b = await biz(c, a)
            x = await ok(await c.post(f"{M}/b/{b}/assets", json={"title": "Logo", "data": "data:image/png;base64,iVBORw0KGgo=", "prompt": "p", "model": "m"}, headers=a))
            lst = await ok(await c.get(f"{M}/b/{b}/assets", headers=a))
            assert lst[0]["has_data"] and "data" not in lst[0] and lst[0]["model"] == "m"
            assert (await c.get(f"{M}/b/{b}/assets/{x['id']}/file", headers=other)).status_code == 404
            await ok(await c.put(f"{M}/b/{b}/assets/{x['id']}/status", json={"status": "approved"}, headers=a))
            async with business_session(SessionLocal, await uid(), b) as db:
                url = media.public_url(await db.get(MkAsset, x["id"])).removeprefix("https://api.test")
            r = await c.get(url)
            assert r.status_code == 200 and r.headers["content-type"] == "image/png"
            assert (await c.get(url[:-3] + "abc")).status_code == 403
            await ok(await c.put(f"{M}/b/{b}/assets/{x['id']}/status", json={"status": "rejected"}, headers=a))
            assert (await c.get(url)).status_code == 404                                    # trukket tilbage → adressen dør
            assert (await c.post(f"{M}/b/{b}/assets", json={"data": "data:image/svg+xml;base64,PHN2Zz4="}, headers=a)).status_code == 400
    run(go())


def test_alle_sider_svarer_for_en_tom_virksomhed(users, net):
    _, a, _ = users

    async def go():
        async with client() as c:
            b = await biz(c, a)
            for p in ("", "/dashboard", "/tasks", "/log", "/approvals", "/content", "/assets", "/campaigns", "/crm", "/email", "/ads", "/seo", "/analytics", "/competitors",
                      "/notes", "/accounts", "/schedule"):
                r = await c.get(f"{M}/b/{b}{p}", headers=a)
                assert r.status_code == 200, (p, r.text)
            assert (await c.get("/api/auth/export", headers=a)).status_code in (200, 404, 405)
    run(go())


def test_brugeren_kan_slettes_med_alle_marketingdata(users, net):
    admin, a, _ = users

    async def go():
        async with client() as c:
            b = await biz(c, a)
            await ok(await c.post(f"{M}/b/{b}/notes", json={"text": "viden"}, headers=a))
            r = await c.delete(f"/api/admin/users/{await uid()}", headers=admin)
            assert r.status_code == 200, r.text
        async with system_session(SessionLocal) as s:
            assert await s.scalar(select(func.count()).select_from(MkBusiness)) == 0 and await s.scalar(select(func.count()).select_from(MkNote)) == 0
    run(go())


