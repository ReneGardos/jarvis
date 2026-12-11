"""Tegning på serveren mod Postgres: værktøjet lægger tegningen i brugerens synkroniserede cadProjects – og kun dér."""
import json
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import select  # noqa: E402

from app.db.models import User  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session, user_session  # noqa: E402
from app.orchestration import service  # noqa: E402
from app.tools.builtin import registry  # noqa: E402
from app.tools.framework import ToolContext  # noqa: E402
from test_cad import DEMO  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401,F811


def test_agent_tegner_til_appen(users, monkeypatch):
    _, a, b = users

    def factory(db, agent):
        async def llm(messages, tier, json_mode):
            if "bygningskonstruktør. Lav en komplet" in messages[0]["content"]:
                return json.dumps(DEMO)
            return '{"total": 412000, "note": "vejledende"}'
        return llm
    monkeypatch.setattr(service, "llm_factory", factory)

    async def scenario():
        async with client() as c:
            before = (await c.get("/api/sync/cadProjects", headers=a)).json()
            # appen har allerede en tegning – den skal blive liggende
            await c.put("/api/sync/cadProjects", json={"base_rev": before["rev"], "data": [{"id": "lok-1", "request": "Skur"}]}, headers=a)
        async with system_session(SessionLocal) as db:
            uid = await db.scalar(select(User.id).where(User.email == "a@jarvis.test"))
        async with user_session(SessionLocal, uid) as db:
            tool = registry.tools["cad_build_project"]
            out = await tool.handler(ToolContext(agent="construction", db=db), {"beskrivelse": "Hus 10 x 8 m med saddeltag"})
            assert out["gulvareal_m2"] == 80 and out["budget_total_kr"] == 412000 and "Tegning" in out["gemt"]
            try:
                await tool.handler(ToolContext(agent="construction", db=db), {"beskrivelse": "hus"})
                raise AssertionError("for kort beskrivelse skulle afvises")
            except ValueError:
                pass
        async with client() as c:
            col = (await c.get("/api/sync/cadProjects", headers=a)).json()
            assert col["rev"] == before["rev"] + 2
            assert [x["id"] for x in col["data"]][1] == "lok-1" and col["data"][0]["source"] == "server"
            assert col["data"][0]["model"]["walls"] and col["data"][0]["quantities"]["footprintArea"] == 80
            assert not [x for x in (await c.get("/api/sync/cadProjects", headers=b)).json()["data"] if x.get("source") == "server"]
    run(scenario())
