"""HTTP-test mod Postgres (kører i CI)."""
from app.orchestration import learn  # noqa: F401


# ---------------- HTTP mod Postgres (kører i CI) ----------------
from test_tenant_api import client, run, users  # noqa: E402,F401


def test_team_api_heartbeat_budget_and_tree(users):  # noqa: F811
    _, a, b = users

    async def scenario():
        from app.db.models import Automation, Job, UsageRecord
        from app.db.session import SessionLocal
        from app.db.tenant import system_session
        from sqlalchemy import select
        async with client() as c:
            ceo = (await c.post("/api/custom-agents", json={"name": "Direktør", "base_agent": "business", "role": "CEO",
                                                             "goal": "Få Success Cleaning til at vokse", "heartbeat": "0 8 * * 1-5"}, headers=a)).json()
            assert ceo["role"] == "CEO" and ceo["heartbeat"] == "0 8 * * 1-5"
            r = await c.post("/api/custom-agents", json={"name": "Boligjæger", "base_agent": "research", "role": "Analytiker",
                                                          "goal": "Find gode købscases på Fyn", "reports_to": ceo["id"], "budget_dkk": 5}, headers=a)
            assert r.status_code == 200, r.text
            hunter = r.json()
            assert (await c.post("/api/custom-agents", json={"name": "X", "base_agent": "research", "heartbeat": "hver dag"}, headers=a)).status_code == 400
            assert (await c.put(f"/api/custom-agents/{hunter['id']}", json={**hunter, "reports_to": hunter["id"]}, headers=a)).status_code == 400
            t = (await c.get("/api/team", headers=a)).json()
            assert len(t["members"]) == 2 and t["tree"][0]["name"] == "Direktør" and t["tree"][0]["team"][0]["name"] == "Boligjæger"
            assert (await c.get("/api/team", headers=b)).json()["members"] == []          # B ser ikke A's team
            async with system_session(SessionLocal) as db:
                autos = (await db.scalars(select(Automation).where(Automation.kind == "agent_job"))).all()
                beat = [x for x in autos if (x.config or {}).get("team_member") == ceo["id"]]
                assert len(beat) == 1 and beat[0].cron == "0 8 * * 1-5" and "Success Cleaning" in beat[0].config["goal"]
                # forbrug over budget → nye opgaver afvises
                j = Job(user_id=beat[0].user_id, goal="test", agent="research", custom_agent_id=hunter["id"], steps=[], log=[],
                        pending_approvals=[], guidance=[], guidance_applied=0)
                db.add(j); await db.flush()
                db.add(UsageRecord(user_id=beat[0].user_id, provider="groq", model="m", cost_dkk=6.0, job_id=j.id))
                await db.commit()
            r = await c.post("/api/jobs", json={"goal": "Find huse", "custom_agent_id": hunter["id"], "run": False}, headers=a)
            assert r.status_code == 402 and "månedsbudget" in r.text
            t = (await c.get("/api/team", headers=a)).json()
            hb = next(m for m in t["members"] if m["name"] == "Boligjæger")["budget"]
            assert hb["stop"] is True and hb["spent_dkk"] == 6.0
            # tjek-ind slås fra → rutinen fjernes; agent slettes → medarbejderen rykker op
            assert (await c.put(f"/api/custom-agents/{ceo['id']}", json={**ceo, "heartbeat": ""}, headers=a)).status_code == 200
            async with system_session(SessionLocal) as db:
                autos = (await db.scalars(select(Automation).where(Automation.kind == "agent_job"))).all()
                assert not [x for x in autos if (x.config or {}).get("team_member") == ceo["id"]]
            await c.delete(f"/api/custom-agents/{ceo['id']}", headers=a)
            t = (await c.get("/api/team", headers=a)).json()
            assert t["members"][0]["reports_to"] is None
    run(scenario())


def test_team_board_filter_and_assign(users):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            x = (await c.post("/api/custom-agents", json={"name": "Researcher", "base_agent": "research", "role": "Research"}, headers=a)).json()
            y = (await c.post("/api/custom-agents", json={"name": "Bogholder", "base_agent": "finance", "role": "Økonomi"}, headers=a)).json()
            j = (await c.post("/api/jobs", json={"goal": "Find tre leverandører", "custom_agent_id": x["id"], "run": False}, headers=a)).json()
            await c.post("/api/jobs", json={"goal": "Almindelig opgave", "agent": "research", "run": False}, headers=a)
            only = (await c.get("/api/jobs", params={"custom_agent_id": x["id"]}, headers=a)).json()
            assert [o["id"] for o in only] == [j["id"]]
            team = (await c.get("/api/jobs", params={"team": True}, headers=a)).json()
            assert all(o["custom_agent_id"] for o in team) and len(team) == 1
            # flyt opgaven i kø til Bogholderen
            r = await c.post(f"/api/jobs/{j['id']}/assign", json={"custom_agent_id": y["id"]}, headers=a)
            assert r.status_code == 200 and r.json()["custom_agent_id"] == y["id"] and r.json()["agent"] == "finance"
            assert (await c.post(f"/api/jobs/{j['id']}/assign", json={"custom_agent_id": 99999}, headers=a)).status_code == 404
            assert (await c.post(f"/api/jobs/{j['id']}/assign", json={"custom_agent_id": y["id"]}, headers=b)).status_code == 404   # B kan ikke
            t = (await c.get("/api/team", headers=a)).json()
            assert t["board"][0]["member"] == "Bogholder" and t["totals"]["agents"] == 2 and t["totals"]["active"] == 1
            bog = next(m for m in t["members"] if m["name"] == "Bogholder")
            assert bog["stats"]["active"] == 1 and bog["stats"]["total"] == 1
            assert any("flyttet til Bogholder" in (e["note"] or "") for e in t["activity"])
            # kun opgaver i kø kan flyttes
            await c.post(f"/api/jobs/{j['id']}/cancel", headers=a)
            assert (await c.post(f"/api/jobs/{j['id']}/assign", json={"custom_agent_id": x["id"]}, headers=a)).status_code == 409
    run(scenario())
