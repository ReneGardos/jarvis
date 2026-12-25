"""Infrastructure Center over HTTP against real Postgres (CI): shared runtime (idempotency, approval, retry with
backoff, checkpoints, crash recovery, cancel/pause/retry, tenant isolation), zero-cost blocks, phone bridge (iOS token,
share, permissions, revoke), Google engine (OAuth connection + mocked API → real analysis), social publishing
(approval, failure keeps draft, uncertain, no duplicates) and a real FFmpeg render through the queue."""
import asyncio
import shutil
from datetime import datetime, timedelta, timezone

import pytest

from test_tenant_api import client, run, users  # noqa: F401

from app.db.models import InfraTask, SocialPost, User  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session  # noqa: E402
from app.infra import registry as REG  # noqa: E402
from app.infra import runtime as R  # noqa: E402
from app.infra import service as S  # noqa: E402
from app.infra.registry import TaskContext, handler  # noqa: E402

CALLS: dict[str, int] = {}


@handler("cloud.test_flaky", worker="cloud", risk=R.LOW, description="test: fails once", max_attempts=3)
async def _flaky(ctx: TaskContext) -> dict:
    CALLS["flaky"] = CALLS.get("flaky", 0) + 1
    if ctx.checkpoint.get("step") != "half":
        await ctx.save(step="half")
        raise R.TaskError("midlertidig fejl")
    return {"resumed_from": ctx.checkpoint["step"]}


@handler("cloud.test_high", worker="cloud", risk=R.HIGH, description="test: high risk")
async def _high(ctx: TaskContext) -> dict:
    return {"approved": ctx.approved}


@handler("cloud.test_auth", worker="cloud", risk=R.LOW, description="test: revoked grant", max_attempts=5)
async def _auth(ctx: TaskContext) -> dict:
    CALLS["auth"] = CALLS.get("auth", 0) + 1
    raise R.AuthError("token revoked")


async def _uid(email: str) -> int:
    from sqlalchemy import select
    async with system_session(SessionLocal) as db:
        return await db.scalar(select(User.id).where(User.email == email))


async def _set(tid: int, **fields) -> None:
    async with system_session(SessionLocal) as db:
        t = await db.get(InfraTask, tid)
        for k, v in fields.items():
            setattr(t, k, v)
        await db.commit()


async def _drain_local() -> list:
    """Run everything runnable, including Mac-only kinds (CI is the 'Mac' here)."""
    ran = []
    while True:
        t = await S.claim(allow_local_only=True)
        if not t:
            return ran
        ran.append((t.id, await S.run(t.id)))


def test_runtime_over_http(users):  # noqa: F811
    _, A, B = users
    CALLS.clear()

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/infra/status")).status_code == 401
            st = (await c.get("/api/infra/status", headers=A)).json()
            assert st["zero_cost_mode"] is True and set(st["engines"]) == {"computer", "phone", "google", "social", "media", "cloud"}
            kinds = {k["kind"]: k for k in (await c.get("/api/infra/kinds", headers=A)).json()}
            assert kinds["social.publish"]["needs_approval"] and not kinds["computer.read"]["needs_approval"]

            # idempotency: same request twice → one task
            r1 = (await c.post("/api/infra/tasks", json={"kind": "cloud.test_flaky", "payload": {"n": 1}}, headers=A)).json()
            r2 = (await c.post("/api/infra/tasks", json={"kind": "cloud.test_flaky", "payload": {"n": 1}}, headers=A)).json()
            assert r1["id"] == r2["id"] and r1["created"] and not r2["created"] and r1["status"] == "queued"

            # transient failure → retrying with backoff in the future, checkpoint kept; second attempt resumes
            await _drain_local()
            t = (await c.get(f"/api/infra/tasks/{r1['id']}", headers=A)).json()
            assert t["status"] == "retrying" and t["checkpoint"]["step"] == "half" and t["error"] == "midlertidig fejl"
            assert datetime.fromisoformat(t["run_after"]) > datetime.now(timezone.utc)
            assert await S.claim(allow_local_only=True) is None                           # not before run_after
            await _set(r1["id"], run_after=datetime.now(timezone.utc) - timedelta(seconds=1))
            await _drain_local()
            t = (await c.get(f"/api/infra/tasks/{r1['id']}", headers=A)).json()
            assert t["status"] == "completed" and t["result"]["resumed_from"] == "half" and t["attempts"] == 2
            assert [h["outcome"] for h in t["history"]] == ["retrying", "completed"]

            # permanent auth errors are not retried
            ra = (await c.post("/api/infra/tasks", json={"kind": "cloud.test_auth"}, headers=A)).json()
            await _drain_local()
            t = (await c.get(f"/api/infra/tasks/{ra['id']}", headers=A)).json()
            assert t["status"] == "failed" and t["error_kind"] == "auth" and CALLS["auth"] == 1

            # HIGH risk → waiting for approval in the normal approval inbox; approve → runs
            rh = (await c.post("/api/infra/tasks", json={"kind": "cloud.test_high", "payload": {"x": 1}}, headers=A)).json()
            assert rh["status"] == "waiting_approval" and rh["approval_id"]
            assert await S.claim(allow_local_only=True) is None
            aps = (await c.get("/api/approvals", headers=A)).json()
            assert any(a["id"] == rh["approval_id"] and a["agent"] == "infra:cloud" for a in aps)
            r = await c.post(f"/api/approvals/{rh['approval_id']}/approve", headers=A)
            assert r.status_code == 200 and r.json()["ok"], r.text
            await _drain_local()
            assert (await c.get(f"/api/infra/tasks/{rh['id']}", headers=A)).json()["result"] == {"approved": True}

            # reject → cancelled
            rr = (await c.post("/api/infra/tasks", json={"kind": "cloud.test_high", "payload": {"x": 2}}, headers=A)).json()
            assert (await c.post(f"/api/approvals/{rr['approval_id']}/reject", headers=A)).status_code == 200
            assert (await c.get(f"/api/infra/tasks/{rr['id']}", headers=A)).json()["status"] == "cancelled"

            # pause / resume / cancel / retry
            rp = (await c.post("/api/infra/tasks", json={"kind": "cloud.test_flaky", "payload": {"n": 2}}, headers=A)).json()
            assert (await c.post(f"/api/infra/tasks/{rp['id']}/pause", headers=A)).json()["status"] == "paused"
            assert await S.claim(allow_local_only=True) is None
            assert (await c.post(f"/api/infra/tasks/{rp['id']}/resume", headers=A)).json()["status"] == "queued"
            assert (await c.post(f"/api/infra/tasks/{rp['id']}/cancel", headers=A)).json()["status"] == "cancelled"
            assert (await c.post(f"/api/infra/tasks/{rp['id']}/retry", headers=A)).json()["status"] == "queued"
            assert (await c.post(f"/api/infra/tasks/{rh['id']}/pause", headers=A)).status_code == 409       # completed is final

            # crash recovery: a running task whose worker died is re-queued with its checkpoint
            await _set(rp["id"], status="running", heartbeat_at=datetime.now(timezone.utc) - timedelta(minutes=10),
                       checkpoint={"step": "half"}, attempts=1)
            assert await S.recover_stale() == 1
            t = (await c.get(f"/api/infra/tasks/{rp['id']}", headers=A)).json()
            assert t["status"] == "queued" and t["checkpoint"] == {"step": "half"}

            # tenant isolation
            assert (await c.get(f"/api/infra/tasks/{r1['id']}", headers=B)).status_code == 404
            assert (await c.post(f"/api/infra/tasks/{r1['id']}/retry", headers=B)).status_code == 404
            assert (await c.get("/api/infra/tasks", headers=B)).json() == []

            # unknown kind / backup is owner-only
            assert (await c.post("/api/infra/tasks", json={"kind": "nope"}, headers=A)).status_code == 400
            assert (await c.post("/api/infra/tasks", json={"kind": "cloud.backup"}, headers=A)).status_code == 403
    run(scenario())


def test_zero_cost_blocks_paid_connectors_and_e2b(users):  # noqa: F811
    admin, A, _ = users

    async def scenario():
        async with client() as c:
            for kind in ("openart", "phoneharness", "bland"):
                r = await c.post("/api/connect/start", json={"kind": kind}, headers=A)
                assert r.status_code == 403 and "ZERO_COST_MODE" in r.json()["detail"], r.text
            cat = (await c.get("/api/connect/catalog", headers=A)).json()
            items = {i["kind"]: i for i in cat["items"]}
            assert cat["zero_cost"] is True and items["openart"].get("blocked") and not items["openart"]["ready"]
            assert "gsc" in items and "ga4" in items
            r = await c.post("/api/cloudpc/run", json={"opgave": "Find vejret"}, headers=admin)
            assert r.status_code == 409 and "E2B" in r.json()["detail"]
            z = (await c.get("/api/infra/zero-cost", headers=A)).json()
            assert z["zero_cost_mode"] and any(s["service"] == "e2b" and not s["active_allowed"] for s in z["services"])
    run(scenario())


def test_phone_bridge_ios_and_revocation(users):  # noqa: F811
    _, A, B = users

    async def scenario():
        async with client() as c:
            r = (await c.post("/api/infra/phones/ios", json={"name": "Renés iPhone"}, headers=A)).json()
            tok, pid = r["token"], r["phone_id"]
            assert tok.startswith("jph_") and r["endpoints"]["share"].endswith("/api/phone-bridge/share")
            ph = (await c.get("/api/infra/phones", headers=A)).json()
            assert ph["phones"][0]["platform"] == "ios" and ph["phones"][0]["permissions"] == ["ask", "notify", "share"]
            assert "token" not in str(ph) and tok not in str(ph)
            assert (await c.get("/api/infra/phones", headers=B)).json()["phones"] == []
            assert all(d["platform"] not in ("ios", "android") for d in (await c.get("/api/devices", headers=A)).json())
            hdr = {"Authorization": f"Bearer {tok}"}
            assert (await c.post("/api/phone-bridge/share", json={"text": "x"})).status_code == 401
            assert (await c.post("/api/phone-bridge/share", json={"text": "x"}, headers=A)).status_code == 401   # a user JWT is not a phone key
            s = await c.post("/api/phone-bridge/share", json={"text": "Ring til tømreren\nom tilbuddet", "url": "https://x.dk"}, headers=hdr)
            assert s.status_code == 200 and s.json()["ok"], s.text
            assert "tømreren" in str((await c.get("/api/tasks", headers=A)).json())
            assert (await c.get("/api/phone-bridge/inbox", headers=hdr)).status_code == 200
            assert (await c.post("/api/phone-bridge/workflow", json={"automation_id": 1}, headers=hdr)).status_code == 403
            assert (await c.post("/api/phone-bridge/approvals/1/approve", headers=hdr)).status_code == 403
            bad = await c.patch(f"/api/infra/phones/{pid}", json={"permissions": ["input"]}, headers=A)
            assert bad.status_code == 400                                            # android-only permission
            ok = await c.patch(f"/api/infra/phones/{pid}", json={"permissions": ["notify"]}, headers=A)
            assert ok.json()["permissions"] == ["notify"]
            assert (await c.post("/api/phone-bridge/share", json={"text": "x"}, headers=hdr)).status_code == 403
            assert (await c.delete(f"/api/infra/phones/{pid}", headers=B)).status_code == 404
            assert (await c.delete(f"/api/infra/phones/{pid}", headers=A)).json()["ok"]
            assert (await c.get("/api/phone-bridge/inbox", headers=hdr)).status_code == 401                    # revoked at once
            assert (await c.get("/api/infra/phones", headers=A)).json()["phones"] == []
    run(scenario())


def test_google_engine_with_mocked_official_api(users, monkeypatch):  # noqa: F811
    _, A, _ = users
    from app.infra.engines import google as G
    from app.services import connect as C

    def rows(dim, data):
        return {"rows": [{"keys": [k], "clicks": cl, "impressions": im, "ctr": cl / im, "position": po} for k, cl, im, po in data]}

    calls = []

    async def fake_gsc(token, site, body):
        calls.append(("gsc", body["dimensions"][0], body["startDate"]))
        assert token == "tok-gsc" and site == "sc-domain:successcleaning.dk"
        cur = body["startDate"] > G.periods(28)[1][1]
        if body["dimensions"] == ["query"]:
            return rows("query", [("vinduespudser odense", 20 if cur else 60, 900, 5.0), ("hovedrengøring", 30, 600, 8.0)])
        if body["dimensions"] == ["page"]:
            return rows("page", [("https://successcleaning.dk/", 3, 3000, 2.0)])
        return {}

    async def fake_ga4(token, prop, body):
        calls.append(("ga4", [d["name"] for d in body["dimensions"]]))
        if not body["dimensions"]:
            return {"dimensionHeaders": [], "metricHeaders": [{"name": m["name"]} for m in body["metrics"]],
                    "rows": [{"dimensionValues": [], "metricValues": [{"value": "10"} for _ in body["metrics"]]}]}
        return {"dimensionHeaders": [{"name": body["dimensions"][0]["name"]}], "metricHeaders": [{"name": body["metrics"][0]["name"]}],
                "rows": [{"dimensionValues": [{"value": f"202612{d:02d}"}], "metricValues": [{"value": str(d)}]} for d in range(1, 15)]}

    async def fake_token(user_id, conn_id):
        return {"gsc-1": "tok-gsc", "ga4-1": "tok-ga4"}[conn_id]
    monkeypatch.setattr(G, "gsc_query", fake_gsc)
    monkeypatch.setattr(G, "ga4_report", fake_ga4)
    monkeypatch.setattr(G, "_token", fake_token)

    async def scenario():
        uid = await _uid("a@jarvis.test")
        async with system_session(SessionLocal) as db:
            for kind in ("gsc", "ga4"):
                await C.upsert(db, uid, {"id": f"{kind}-1", "kind": kind, "name": kind, "account": "rene@gmail.com", "url": "",
                                         "auth": {"type": "token", "token": "x"}, "tools": [], "status": "ok"})
        async with client() as c:
            bad = await c.post("/api/infra/google/properties", json={"name": "X", "gsc_conn_id": "nope"}, headers=A)
            assert bad.status_code == 400
            gp = (await c.post("/api/infra/google/properties", json={"name": "Success Cleaning", "site_url": "sc-domain:successcleaning.dk",
                                                                      "gsc_conn_id": "gsc-1", "ga4_property": "123456", "ga4_conn_id": "ga4-1"},
                                headers=A)).json()
            assert gp["gsc_connected"] and gp["ga4_connected"]
            assert (await c.get(f"/api/infra/google/properties/{gp['id']}/report", headers=A)).status_code == 409   # no fake data
            t = (await c.post(f"/api/infra/google/properties/{gp['id']}/sync", headers=A)).json()
            assert t["status"] == "queued"
            await _drain_local()
            done = (await c.get(f"/api/infra/tasks/{t['id']}", headers=A)).json()
            assert done["status"] == "completed", done
            rep = (await c.get(f"/api/infra/google/properties/{gp['id']}/report", headers=A)).json()
            assert "Success Cleaning" in rep["report"] and rep["snapshot"]["declining_queries"][0]["query"] == "vinduespudser odense"
            assert rep["snapshot"]["low_ctr_pages"][0]["page"] == "https://successcleaning.dk/"
            props = (await c.get("/api/infra/google/properties", headers=A)).json()["properties"]
            rec = props[0]["recommendations"][0]
            r = await c.post(f"/api/infra/google/properties/{gp['id']}/recommendations", params={"rid": rec["id"]},
                             json={"status": "implemented"}, headers=A)
            assert r.json()["status"] == "implemented"
        assert {x[1] for x in calls if x[0] == "gsc"} >= {"query", "page", "country", "device"}
    run(scenario())


def test_social_publishing_approval_failures_and_no_duplicates(users, monkeypatch):  # noqa: F811
    _, A, _ = users
    from app.infra.engines import social as SO
    state = {"mode": "fail", "posted": 0}

    async def fake_account(user_id, platform):
        return {"token": "t", "page_id": "123"}

    async def fake_fb(acc, text, media):
        if state["mode"] == "fail":
            raise R.PermanentError("Platformen afviste opslaget (400): bad")
        if state["mode"] == "uncertain":
            raise R.Uncertain("timeout")
        state["posted"] += 1
        return {"external_id": "123_456", "url": "https://www.facebook.com/123_456"}
    monkeypatch.setattr(SO, "account", fake_account)
    monkeypatch.setitem(SO.ADAPTERS, "facebook", fake_fb)

    async def scenario():
        async with client() as c:
            p = (await c.post("/api/infra/social/posts", json={"title": "Jul", "body": "Glædelig jul fra Success Cleaning",
                                                               "platforms": ["facebook"]}, headers=A)).json()
            assert p["status"] == "draft"
            # publishing outside the approve flow is HIGH risk → waits
            w = (await c.post("/api/infra/tasks", json={"kind": "social.publish", "payload": {"post_id": p["id"], "platform": "facebook"}},
                              headers=A)).json()
            assert w["status"] == "waiting_approval"
            assert (await c.post(f"/api/infra/tasks/{w['id']}/cancel", headers=A)).json()["status"] == "cancelled"
            ap = (await c.post(f"/api/infra/social/posts/{p['id']}/approve", json={}, headers=A)).json()
            task = ap["tasks"][0]
            assert task["status"] == "queued" and ap["post"]["status"] == "scheduled"
            await _drain_local()
            posts = (await c.get("/api/infra/social/posts", headers=A)).json()
            mine = posts["posts"][0]
            assert mine["status"] == "failed" and mine["body"] == "Glædelig jul fra Success Cleaning"            # draft kept
            assert mine["publications"][0]["status"] == "failed" and "afviste" in mine["publications"][0]["error"]
            state["mode"] = "ok"
            assert (await c.post(f"/api/infra/tasks/{task['id']}/retry", headers=A)).json()["status"] == "queued"
            await _drain_local()
            mine = (await c.get("/api/infra/social/posts", headers=A)).json()["posts"][0]
            assert mine["status"] == "published" and mine["publications"][0]["url"].endswith("123_456") and state["posted"] == 1
            again = (await c.post(f"/api/infra/social/posts/{p['id']}/approve", json={}, headers=A))
            assert again.status_code == 409 and state["posted"] == 1                                            # never twice
            # uncertain outcome is never retried automatically
            p2 = (await c.post("/api/infra/social/posts", json={"body": "Nyhed", "platforms": ["facebook"]}, headers=A)).json()
            state["mode"] = "uncertain"
            t2 = (await c.post(f"/api/infra/social/posts/{p2['id']}/approve", json={}, headers=A)).json()["tasks"][0]
            await _drain_local()
            t2 = (await c.get(f"/api/infra/tasks/{t2['id']}", headers=A)).json()
            assert t2["status"] == "failed" and t2["error_kind"] == "uncertain"
            assert (await c.post(f"/api/infra/tasks/{t2['id']}/retry", headers=A)).status_code == 409
            # trusted platform: auto-publish allowed without a separate approval
            assert "facebook" in (await c.put("/api/infra/social/trust", json={"platform": "facebook", "trusted": True}, headers=A)).json()["trusted"]
            p3 = (await c.post("/api/infra/social/posts", json={"body": "Auto", "platforms": ["facebook"]}, headers=A)).json()
            t3 = (await c.post("/api/infra/tasks", json={"kind": "social.publish", "payload": {"post_id": p3["id"], "platform": "facebook"}},
                               headers=A)).json()
            assert t3["status"] == "queued"
            plats = {x["key"]: x for x in (await c.get("/api/infra/social/platforms", headers=A)).json()}
            assert plats["facebook"]["trusted"] and not plats["instagram"]["connected"]
    run(scenario())


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg mangler")
def test_media_render_through_the_queue(users, monkeypatch, tmp_path):  # noqa: F811
    _, A, B = users
    monkeypatch.setenv("JARVIS_DATA_DIR", str(tmp_path))

    async def scenario():
        async with client() as c:
            bad = await c.post("/api/infra/media/projects", json={"title": "x", "aspect": "21:9", "spec": {"scenes": [{"text": "a"}]}}, headers=A)
            assert bad.status_code == 400
            p = (await c.post("/api/infra/media/projects", json={"title": "Reel", "aspect": "9:16", "spec": {
                "quality": "preview", "voice": False, "scenes": [{"title": "Hej", "text": "Første scene"}, {"text": "Anden", "duration": 2}]}},
                headers=A)).json()
            t = (await c.post(f"/api/infra/media/projects/{p['id']}/render", headers=A)).json()
            assert t["status"] == "queued"
            await _drain_local()
            done = (await c.get(f"/api/infra/tasks/{t['id']}", headers=A)).json()
            assert done["status"] == "completed", done
            assert done["result"]["engine"] == "ffmpeg-slideshow" and done["result"]["seconds"] > 4
            f = await c.get(f"/api/infra/media/projects/{p['id']}/file", headers=A)
            assert f.status_code == 200 and len(f.content) > 1000
            assert (await c.get(f"/api/infra/media/projects/{p['id']}/file", headers=B)).status_code == 404
            assert (await c.get("/api/infra/media/public", params={"p": done["result"]["path"], "e": 9999999999, "s": "x"})).status_code == 403
    run(scenario())


def test_agents_can_queue_engine_tasks_but_never_approve(users):  # noqa: F811
    from app.db.tenant import user_session
    from app.tools.builtin import registry
    from app.tools.framework import ToolContext

    async def scenario():
        uid = await _uid("a@jarvis.test")
        async with user_session(SessionLocal, uid) as db:
            ctx = ToolContext(actor="agent", agent="marketing", db=db)
            assert {"infra_run", "infra_task_status", "google_report"} <= set(registry.tools)
            r = await registry.tools["infra_run"].handler(ctx, {"kind": "cloud.test_high", "payload": {"x": 9}})
            assert r["status"] == "waiting_approval" and "godkendelse" in r["note"]           # the agent cannot skip the user's yes
            ok = await registry.tools["infra_run"].handler(ctx, {"kind": "cloud.health"})
            assert ok["status"] == "queued"
            assert "kun brugeren" in (await registry.tools["infra_run"].handler(ctx, {"kind": "cloud.backup"}))["error"]
            assert "error" in await registry.tools["infra_run"].handler(ctx, {"kind": "nope"})
            st = await registry.tools["infra_task_status"].handler(ctx, {"task_id": ok["task_id"]})
            assert st["kind"] == "cloud.health" and st["status"] == "queued"
            assert "error" in await registry.tools["google_report"].handler(ctx, {})                 # no data → says so, no numbers
    run(scenario())


def test_android_phones_are_found_and_connected_without_typing_anything(users, monkeypatch):  # noqa: F811
    _, A, B = users
    from app.db.models import Device, DeviceAction
    from app.services import devices as dv
    script = {"android_discover": {"phones": [
        {"id": "2B101FDH200A9F", "transport": "wifi", "address": "192.168.1.31:41234", "approved": True, "model": "Pixel 8"},
        {"id": "R58USB01", "transport": "usb", "state": "device", "approved": False, "model": "Galaxy S23"}]}}

    async def fake_wait(user_id, action_id, timeout_s=20.0):          # a simulated Mac that answers at once
        async with system_session(SessionLocal) as s:
            a = await s.get(DeviceAction, action_id)
            if a.action in script:
                a.status, a.result = "done", script[a.action]
            await s.commit()
            return a
    monkeypatch.setattr(dv, "wait_for", fake_wait)

    async def scenario():
        uid = await _uid("a@jarvis.test")
        token = dv.new_token()
        async with client() as c:
            assert (await c.post("/api/infra/phones/android/discover", headers=A)).status_code == 409   # no computer online yet
            async with system_session(SessionLocal) as s:
                s.add(Device(user_id=uid, name="MacBook", platform="mac", status="active", token_hash=dv.sha(token), capabilities=["look"],
                             last_seen_at=datetime.now(timezone.utc)))
                await s.commit()
            assert (await c.post("/api/infra/phones/android/discover", headers=A)).status_code == 409   # old helper: no Android yet
            # the helper (1.5) reports its new abilities when it starts – no new pairing needed
            hb = await c.post("/api/device/heartbeat", json={"capabilities": ["look", "android_discover", "android_qr_pair", "android_adopt",
                                                                             "android_info", "not_a_real_action"], "version": "1.5.0"},
                              headers={"X-Device-Token": token})
            assert hb.status_code == 200, hb.text
            r = (await c.post("/api/infra/phones/android/discover", headers=A)).json()
            assert r["added"] == ["Pixel 8"] and [f["id"] for f in r["found"]] == ["R58USB01"] and r["found"][0]["bridge"] == "MacBook"
            again = (await c.post("/api/infra/phones/android/discover", headers=A)).json()
            assert again["added"] == []                                                         # found again, never duplicated
            phones = (await c.get("/api/infra/phones", headers=A)).json()["phones"]
            pixel = next(p for p in phones if p["name"] == "Pixel 8")
            assert pixel["platform"] == "android" and pixel["serial"] == "2B101FDH200A9F" and pixel["permissions"] == ["info"]
            assert (await c.get("/api/infra/phones", headers=B)).json()["phones"] == []
            # USB: one tap
            script["android_adopt"] = {"id": "R58USB01", "model": "Galaxy S23", "transport": "usb"}
            ad = await c.post("/api/infra/phones/android/adopt", json={"bridge_id": pixel["bridge_id"], "id": "R58USB01"}, headers=A)
            assert ad.status_code == 200 and ad.json()["name"] == "Galaxy S23", ad.text
            # Wi-Fi: a QR code, the phone scans it, the Mac pairs
            q = (await c.post("/api/infra/phones/android/qr", headers=A)).json()
            assert q["qr"].startswith("WIFI:T:ADB;S:jarvis-") and q["qr"].endswith(";;")
            assert (await c.get(f"/api/infra/phones/android/qr/{q['pairing_id']}", headers=A)).json() == {"status": "waiting"}
            assert (await c.get(f"/api/infra/phones/android/qr/{q['pairing_id']}", headers=B)).status_code == 404
            async with system_session(SessionLocal) as s:
                act = await s.get(DeviceAction, q["pairing_id"])
                assert act.action == "android_qr_pair" and act.args["name"] in q["qr"]
                act.status, act.result = "done", {"id": "NEWPHONE99", "model": "Pixel 9", "android": "16"}
                await s.commit()
            done = (await c.get(f"/api/infra/phones/android/qr/{q['pairing_id']}", headers=A)).json()
            assert done["status"] == "done" and done["name"] == "Pixel 9"
            again = (await c.get(f"/api/infra/phones/android/qr/{q['pairing_id']}", headers=A)).json()
            assert again["phone_id"] == done["phone_id"]                                       # polling twice = one phone
            # a removed phone is never added back behind the user's back
            assert (await c.delete(f"/api/infra/phones/{pixel['id']}", headers=A)).json()["ok"]
            assert (await c.post("/api/infra/phones/android/discover", headers=A)).json()["added"] == []
            names = sorted(p["name"] for p in (await c.get("/api/infra/phones", headers=A)).json()["phones"])
            assert names == ["Galaxy S23", "Pixel 9"]
    run(scenario())


def test_iphone_shortcuts_built_by_the_mac_and_old_macs_update_themselves(users):  # noqa: F811
    _, A, B = users
    import base64
    from urllib.parse import urlsplit

    from app.db.models import Device, DeviceAction
    from app.services import devices as dv

    async def scenario():
        uid = await _uid("a@jarvis.test")
        token = dv.new_token()
        async with client() as c:
            # no Mac online: iPhone is still added, manual setup only
            r = (await c.post("/api/infra/phones/ios", json={"name": "iPhone"}, headers=A)).json()
            assert r["token"].startswith("jph_") and r["shortcut_job"] is None
            async with system_session(SessionLocal) as s:
                s.add(Device(user_id=uid, name="MacBook", platform="mac", status="active", token_hash=dv.sha(token), version="1.4.0",
                             capabilities=["look", "shell"], last_seen_at=datetime.now(timezone.utc)))
                await s.commit()
            # an old helper (1.4) learns that a new version exists and can be updated with one tap (via its Terminal action)
            hb = (await c.post("/api/device/heartbeat", headers={"X-Device-Token": token})).json()
            assert hb["latest"] == dv.MAC_LATEST
            ph = (await c.get("/api/infra/phones", headers=A)).json()
            mac = ph["bridges"][0]
            assert mac["outdated"] and mac["can_update"] and ph["latest"] == dv.MAC_LATEST
            up = (await c.post(f"/api/infra/computers/{mac['id']}/update", headers=A)).json()
            assert up["via"] == "shell"
            async with system_session(SessionLocal) as s:
                act = await s.get(DeviceAction, up["action_id"])
                assert act.action == "shell" and "git pull --ff-only" in act.args["command"] and "dk.jarvis.mac" in act.args["command"]
            assert (await c.post(f"/api/infra/computers/{mac['id']}/update", headers=B)).status_code == 404
            # the updated helper reports its new abilities → it now builds the iPhone shortcuts itself
            await c.post("/api/device/heartbeat", json={"capabilities": ["look", "shell", "self_update", "iphone_shortcuts"], "version": dv.MAC_LATEST},
                         headers={"X-Device-Token": token})
            assert not (await c.get("/api/infra/phones", headers=A)).json()["bridges"][0]["outdated"]
            assert (await c.post(f"/api/infra/computers/{mac['id']}/update", headers=A)).json()["via"] == "self_update"
            r = (await c.post("/api/infra/phones/ios", json={"name": "Renés iPhone"}, headers=A)).json()
            job = r["shortcut_job"]
            assert job and (await c.get(f"/api/infra/phones/ios/shortcuts/{job}", headers=A)).json() == {"status": "waiting"}
            async with system_session(SessionLocal) as s:
                act = await s.get(DeviceAction, job)
                assert act.args["token"] == r["token"] and act.args["base_url"].startswith("http")
                act.status, act.finished_at = "done", datetime.now(timezone.utc)
                act.result = {"files": {"spoerg": base64.b64encode(b"SIGNED-ASK").decode(), "send": base64.b64encode(b"SIGNED-SHARE").decode()}}
                await s.commit()
            assert (await c.get(f"/api/infra/phones/ios/shortcuts/{job}", headers=B)).status_code == 404
            done = (await c.get(f"/api/infra/phones/ios/shortcuts/{job}", headers=A)).json()
            assert done["status"] == "done" and set(done["links"]) == {"spoerg", "send"}
            async with system_session(SessionLocal) as s:
                assert (await s.get(DeviceAction, job)).args["token"] == "[brugt]"          # the plain key does not linger
            u = urlsplit(done["links"]["spoerg"])
            f = await c.get(u.path + "?" + u.query)                                         # opened on the iPhone: no login
            assert f.status_code == 200 and f.content == b"SIGNED-ASK" and "shortcut" in f.headers["content-disposition"]
            assert (await c.get(u.path + "?" + u.query.replace("s=", "s=x"))).status_code == 403
            assert (await c.get(u.path.replace("/spoerg", "/send") + "?" + u.query)).status_code == 403   # signature is per file
    run(scenario())


def test_one_tap_google_overview_and_social_write_without_a_mac(users, monkeypatch):  # noqa: F811
    """Google: one login → both services, websites found and paired by themselves, data fetched in the request (no worker,
    no Mac), cached for 12 hours. Social: the post is written in the request and comes back ready to share."""
    _, A, B = users
    from urllib.parse import parse_qs, urlparse

    import app.services.appbuilder as AB
    import app.services.assistant as assistant
    from app.infra.engines import google as G
    from app.services import connect as C

    async def fake_secret(db, name):
        return {"google_oauth_client_id": "cid", "google_oauth_client_secret": "csec"}.get(name, "")
    monkeypatch.setattr(AB, "secret", fake_secret)

    async def fake_exchange(endpoint, data):
        import base64
        import json
        b = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")  # noqa: E731
        return {"access_token": "AT", "refresh_token": "RT", "expires_at": 9e12, "id_token": f"{b({'alg': 'none'})}.{b({'email': 'rene@gmail.com'})}.x"}
    monkeypatch.setattr(C, "exchange", fake_exchange)
    calls = {"gsc": 0}

    async def fake_token(user_id, conn_id):
        return "tok"

    async def fake_sites(tok):
        return [{"siteUrl": "sc-domain:successcleaning.dk", "permissionLevel": "siteOwner"}]

    async def fake_props(tok):
        return [{"property": "properties/77", "name": "Success Cleaning", "account": "Success"}]

    async def fake_gsc(token, site, body):
        calls["gsc"] += 1
        if body["dimensions"] == ["query"]:
            return {"rows": [{"keys": ["vinduespudser odense"], "clicks": 12, "impressions": 400, "ctr": 0.03, "position": 6.0}]}
        return {}

    async def fake_ga4(token, prop, body):
        assert prop == "properties/77"
        return {"dimensionHeaders": [{"name": d["name"]} for d in body["dimensions"]], "metricHeaders": [{"name": m["name"]} for m in body["metrics"]],
                "rows": [{"dimensionValues": [{"value": "x"} for _ in body["dimensions"]], "metricValues": [{"value": "9"} for _ in body["metrics"]]}]}
    for name, fn in (("_token", fake_token), ("gsc_sites", fake_sites), ("ga4_properties", fake_props), ("gsc_query", fake_gsc), ("ga4_report", fake_ga4)):
        monkeypatch.setattr(G, name, fn)

    def fake_make_llm(db, forced, agent=""):
        async def llm(messages, tier, json_mode):
            return ('{"posts": [{"title": "Rene vinduer", "body": "Vi pudser vinduer i Odense.", "image_concept": "Et skinnende vindue",'
                    ' "variants": {"instagram": {"text": "Skinnende vinduer i Odense", "hashtags": ["vinduespudsning"]},'
                    ' "facebook": {"text": "Vi har tid til dine vinduer.", "hashtags": []}}}]}')
        return (llm,)
    monkeypatch.setattr(assistant, "make_llm", fake_make_llm)

    async def scenario():
        async with client() as c:
            first = (await c.get("/api/infra/google/overview", headers=A)).json()
            assert first == {"connected": False, "can_connect": True, "sites": [], "errors": []}
            r = await c.post("/api/connect/start", json={"kind": "google_web"}, headers=A)
            q = parse_qs(urlparse(r.json()["auth_url"]).query)
            sc = q["scope"][0].split()
            assert any("webmasters.readonly" in x for x in sc) and any("analytics.readonly" in x for x in sc)
            back = await c.get(f"/api/connect/callback?state={q['state'][0]}&code=K", follow_redirects=False)
            assert back.headers["location"].endswith("?forbundet=google_web#infrastruktur"), back.headers["location"]
            assert sorted(m["kind"] for m in (await c.get("/api/connect", headers=A)).json()) == ["ga4", "gsc"]

            ov = (await c.get("/api/infra/google/overview", headers=A)).json()
            assert ov["connected"] and ov["accounts"] == ["rene@gmail.com"] and ov["errors"] == [], ov
            site = ov["sites"][0]
            assert site["name"] == "successcleaning.dk" and site["has_search"] and site["has_analytics"]
            assert site["search"]["now"]["clicks"] == 12 and site["top_queries"][0]["query"] == "vinduespudser odense"
            assert site["visits"]["sessions"] == 9
            n = calls["gsc"]
            again = (await c.get("/api/infra/google/overview", headers=A)).json()
            assert calls["gsc"] == n and len(again["sites"]) == 1                     # cached, no duplicate websites
            await c.get("/api/infra/google/overview?refresh=1", headers=A)
            assert calls["gsc"] > n
            assert (await c.get("/api/infra/google/overview", headers=B)).json()["connected"] is False

            w = await c.post("/api/infra/social/write", json={"topic": "Vinduespudsning i Odense", "platforms": ["instagram", "facebook"]}, headers=A)
            assert w.status_code == 200, w.text
            post = w.json()["posts"][0]
            assert "Skinnende vinduer" in post["variants"]["instagram"]["text"] and "#vinduespudsning" in post["variants"]["instagram"]["text"]
            assert post["image_idea"] == "Et skinnende vindue" and "_meta" not in post["variants"]
            assert (await c.post("/api/infra/social/write", json={"topic": "x"}, headers=A)).status_code == 422
    run(scenario())
