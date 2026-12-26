"""HTTP-test (Postgres i CI): Teknik mod den rigtige app og database – med falsk AI og falsk net. Produktet er simuleret."""
import base64
import io
import json
import os

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("sqlalchemy")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_engineering import ANSWER, GEO, COMP, DIAG, SRC, STEP, SYS, stl, tetra  # noqa: E402
from test_tenant_api import client, run, users  # noqa: E402,F401

from app.engineering import service  # noqa: E402

PLAN = json.dumps({"loesning": "Rens filteret", "foer": ["Træk stikket ud"], "trin": ["Skru filteret af"], "vaerktoej": ["Fad"], "dele": [{"navn": "Pumpe", "delnummer": "NV-55102", "n": 1}],
                   "svaerhed": "let", "tid": "", "tjek_efter": ["Kør tømning"], "kilder": [{"n": 1, "citat": "pump filter is blocked a loud humming noise"}]})
SEEN = json.dumps({"ting": "vaskemaskine", "type_sikker": 0.9, "fag": "consumer", "laest": [{"tekst": "NORDVASK NV-7412 X", "billede": 1}], "maerke": "Nordvask", "maerke_set_som": "tekst",
                   "model": "NV-7412 X", "kort": "En vaskemaskine.", "skilt": [{"billede": 1, "boks": [100, 100, 500, 800]}], "dele": [{"navn": "Afløbspumpe", "billede": 1, "tilstand": "slidt"}]})


def photo(color="red"):
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (400, 300), color).save(b, "JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


def b64(x):
    return base64.b64encode(x).decode()


@pytest.fixture()
def fake(monkeypatch):
    calls = {"search": 0, "ask": [], "seen": SEEN}

    async def look(db, images, question="", transcript=""):
        assert all(i[:2] == b"\xff\xd8" for i in images)
        return [calls["seen"]]

    async def ask(db, messages, agent, json_mode=True):
        calls["ask"].append(agent)
        if agent == "repair" and "reparationsplan" in messages[0]["content"]:
            return PLAN
        if agent == "knowledge" and "Svar KUN med JSON" in messages[0]["content"]:
            return ANSWER
        return {"components": COMP, "electrical": SYS, "verification": '{"svar":{"0":"ja","1":"ja"}}', "repair": DIAG, "cad": GEO, "knowledge": "Pumpen tømmer maskinen [1]."}[agent]

    async def read_plates(db, crops):
        assert all(x[:2] == b"\xff\xd8" for x in crops)
        return [json.dumps({"laest": ["NORDVASK", "NV-7412 X", "2300 W"], "maerke": "Nordvask", "model": "NV-7412 X", "data": [{"navn": "Effekt", "vaerdi": "2300 W"}]}) for _ in crops]

    async def research(db, qs, ident, seconds):
        calls["search"] += 1
        return {"sources": [{**s, "category": "web", "snippet": s["content"][:80], "retrieved_at": "2026-12-25T00:00:00+00:00", "confidence": 0.7} for s in SRC], "providers": [{"id": "web", "ok": True}], "notes": []}
    monkeypatch.setattr(service, "look", look)
    monkeypatch.setattr(service, "ask", ask)
    monkeypatch.setattr(service, "read_plates", read_plates)
    monkeypatch.setattr(service, "research", research)
    return calls


def test_photo_to_knowledge_across_devices_and_users(users, fake):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/engineering/overview")).status_code == 401
            assert (await c.post("/api/engineering/investigations", json={}, headers=a)).status_code == 400
            r = await c.post("/api/engineering/investigations", json={"question": "Den larmer ved centrifugering", "images": [photo()]}, headers=a)
            assert r.status_code == 200, r.text
            iid, fid = r.json()["id"], r.json()["files"][0]["id"]
            assert r.json()["status"] == "queued"
            done = (await c.post(f"/api/engineering/investigations/{iid}/run", headers=a)).json()
            assert done["status"] == "done", done["steps"]
            assert done["identity"]["status"] == "identified" and all(s["status"] == "done" for s in done["steps"])
            oid = done["object_id"]
            assert [e["kind"] for e in done["identity"]["evidence"]].count("plate") == 1 and done["first"]["text"] == "En vaskemaskine."

            # iPad: samme bruger åbner undersøgelsen igen. En anden bruger ser intet.
            again = (await c.get(f"/api/engineering/investigations/{iid}", headers=a)).json()
            assert again["object_id"] == oid and again["diagnosis"]["causes"][0]["level"] == "probable"
            img = await c.get(f"/api/engineering/files/{fid}", headers=a)
            assert img.headers["content-type"] == "image/jpeg" and img.content[:2] == b"\xff\xd8"
            for path in (f"investigations/{iid}", f"files/{fid}", f"objects/{oid}"):
                assert (await c.get(f"/api/engineering/{path}", headers=b)).status_code == 404, path
            assert (await c.get("/api/engineering/research-history", headers=b)).json()["investigations"] == []

            o = (await c.get(f"/api/engineering/objects/{oid}", headers=a)).json()
            assert next(f for f in o["facts"] if f["name"] == "Effekt")["status"] == "user"                # fra skiltet
            assert o["system"]["geometry"]["parts"][0]["name"] == "Afløbspumpe" and not o["system"]["geometry"]["complete"]
            assert (await c.put(f"/api/engineering/objects/{oid}/dimensions", json={"width": 598}, headers=b)).status_code == 404
            assert (await c.put(f"/api/engineering/objects/{oid}/dimensions", json={"width": -1}, headers=a)).status_code == 400
            geo = (await c.put(f"/api/engineering/objects/{oid}/dimensions", json={"width": 598, "height": 848, "depth": 590}, headers=a)).json()
            assert geo["complete"] and geo["dims"]["depth"]["status"] == "user"
            pump = next(x for x in o["components"] if x["name"] == "Afløbspumpe")
            assert pump["seen"] and o["documents"][0]["origin"] == "manufacturer" and o["system"]["explanation"]
            comp = (await c.get(f"/api/engineering/components/{pump['id']}", headers=a)).json()
            assert comp["profile"]["part_number"][0]["text"] == "NV-55102" and comp["profile"]["function"][0]["evidence"][0]["doc_id"]
            assert comp["used_by"][0]["component"] == "Tromle"
            g = (await c.get("/api/intel/graph", params={"q": "Afløbspumpe"}, headers=a)).json()
            assert any(e["relation"] == "har_del" and e["confirmed"] for e in g["edges"])

            # Samme maskine igen: genbruger det, den ved, og søger ikke på nettet
            r2 = (await c.post("/api/engineering/investigations", json={"question": "Hvad er det?", "images": [photo("blue")]}, headers=a)).json()
            known = {k["name"]: k for k in (await c.get("/api/engineering/objects", headers=a)).json()["objects"]}
            assert len(known) == 1
            service_known = service.pipeline.KNOWN_ENOUGH
            service.pipeline.KNOWN_ENOUGH = 1
            try:
                d2 = (await c.post(f"/api/engineering/investigations/{r2['id']}/run", headers=a)).json()
            finally:
                service.pipeline.KNOWN_ENOUGH = service_known
            assert d2["answer"]["text"].startswith("Pumpen") and next(s for s in d2["steps"] if s["key"] == "answer")["status"] == "done"
            assert d2["object_id"] == oid and fake["search"] == 1 and d2["known"]["documented"] >= 2

            k = (await c.get("/api/engineering/knowledge", params={"q": "afløbspumpe"}, headers=a)).json()
            assert k["results"][0]["object"].startswith("Nordvask")
            assert (await c.get("/api/engineering/knowledge", params={"q": "afløbspumpe"}, headers=b)).json()["results"] == []
            ans = (await c.post("/api/engineering/ask", json={"object_id": oid, "component_id": pump["id"], "question": "Hvad gør den?"}, headers=a)).json()
            assert "Pumpen" in ans["answer"] and ans["lines"]
            assert (await c.post("/api/engineering/ask", json={"object_id": oid, "question": "Hvad?"}, headers=b)).status_code == 404
    run(scenario())


def test_learning_rules_and_repairs_are_remembered(users, fake):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            inv = (await c.post("/api/engineering/investigations", json={"question": "larmer", "images": [photo()]}, headers=a)).json()
            oid = (await c.post(f"/api/engineering/investigations/{inv['id']}/run", headers=a)).json()["object_id"]
            o = (await c.get(f"/api/engineering/objects/{oid}", headers=a)).json()
            pump = next(x for x in o["components"] if x["name"] == "Afløbspumpe")["id"]
            num = next(f for f in o["facts"] if f["kind"] == "part_number")
            # Din egen oplysning overskriver ikke noget bedre dokumenteret, men uenigheden vises
            u = (await c.post("/api/engineering/knowledge/update", json={"object_id": oid, "component_id": pump, "kind": "part_number", "text": "NV-55199"}, headers=a)).json()
            assert u["action"] == "conflict" and u["fact"]["conflicts_with"] == num["id"]
            assert (await c.post("/api/engineering/knowledge/verify", json={"id": u["fact"]["id"], "correct": True}, headers=b)).status_code == 404
            v = (await c.post("/api/engineering/knowledge/verify", json={"id": u["fact"]["id"], "correct": True, "note": "Læst på pumpen"}, headers=a)).json()
            assert v["status"] == "user" and v["conflicts_with"] is None
            hist = (await c.get(f"/api/engineering/knowledge/{u['fact']['id']}", headers=a)).json()
            assert hist["previous"][0]["id"] == num["id"] and hist["previous"][0]["status"] == "outdated"

            d = (await c.post("/api/engineering/diagnose", json={"object_id": oid, "symptom": "brummer og tømmer ikke"}, headers=a)).json()
            assert {x["level"] for x in d["causes"]} <= {"probable", "possible"}
            p = (await c.post("/api/engineering/repair-plan", json={"diagnosis_id": d["id"], "cause": 0}, headers=a)).json()["plan"]
            assert p["parts"][0]["part_number"] == "NV-55102" and p["from_manufacturer"]
            s = (await c.post(f"/api/engineering/diagnoses/{d['id']}/outcome", json={"cause": 0, "outcome": "solved", "note": "Der sad en mønt"}, headers=a)).json()
            assert s["causes"][0]["level"] == "confirmed" and s["outcome_label"] == "løst"
            assert (await c.post(f"/api/engineering/diagnoses/{d['id']}/outcome", json={"cause": 0, "outcome": "solved"}, headers=b)).status_code == 404
            kn = (await c.get("/api/engineering/knowledge", params={"q": "mønt filter"}, headers=a)).json()["results"]
            assert any("mønt" in x["text"] and x["status"] == "user" for x in kn)
            assert (await c.delete(f"/api/engineering/objects/{oid}", headers=b)).status_code == 404
            assert (await c.delete(f"/api/engineering/objects/{oid}", headers=a)).json()["ok"]
            assert (await c.get("/api/engineering/overview", headers=a)).json()["objects"] == 0
    run(scenario())


def test_unknown_thing_becomes_known_when_the_type_plate_arrives(users, fake):  # noqa: F811
    _, a, _ = users

    async def scenario():
        async with client() as c:
            fake["seen"] = json.dumps({"ting": "kasse", "type_sikker": 0.2, "mangler": ["billede tættere på"]})
            inv = (await c.post("/api/engineering/investigations", json={"images": [photo()]}, headers=a)).json()
            r = (await c.post(f"/api/engineering/investigations/{inv['id']}/run", headers=a)).json()
            assert r["status"] == "needs_input" and r["identity"]["missing"]
            fake["seen"] = SEEN
            r = await c.post(f"/api/engineering/investigations/{inv['id']}/input", json={"images": [photo("green")]}, headers=a)
            assert r.status_code == 200 and r.json()["status"] == "queued" and len(r.json()["images"]) == 2, r.text
            r = (await c.post(f"/api/engineering/investigations/{inv['id']}/run", headers=a)).json()
            assert r["status"] == "done" and r["identity"]["status"] == "identified"
            objs = (await c.get("/api/engineering/objects", headers=a)).json()["objects"]
            assert [o["model"] for o in objs] == ["NV-7412 X"]
            assert (await c.delete(f"/api/engineering/investigations/{inv['id']}", headers=a)).json()["ok"]
            assert len((await c.get("/api/engineering/objects", headers=a)).json()["objects"]) == 1        # viden bliver, når billederne slettes
    run(scenario())


def test_files_cad_validation_limits_and_heartbeat(users, fake, monkeypatch):  # noqa: F811
    _, a, _ = users
    from sqlalchemy import text

    from app.db.session import SessionLocal, engine

    async def scenario():
        async with client() as c:
            r = (await c.post("/api/engineering/analyze-cad", json={"file": {"name": "motor.step", "data": b64(STEP)}}, headers=a)).json()
            assert r["cad"]["format"] == "STEP" and len(r["cad"]["parts"]) == 3 and r["changes"] is None
            r = (await c.post("/api/engineering/analyze-cad", json={"file": {"name": "b.stl", "data": b64(stl(tetra(9) + tetra(50)))}, "previous": {"name": "a.stl", "data": b64(stl(tetra()))}}, headers=a)).json()
            assert "Ny del: Del 2" in r["changes"]
            assert (await c.post("/api/engineering/analyze-cad", json={"file": {"name": "x.step", "data": b64(b"MZ skidt")}}, headers=a)).status_code == 400
            assert (await c.post("/api/engineering/investigations", json={"images": [b64(b"<html>ikke et billede</html>")]}, headers=a)).status_code == 400
            assert (await c.post("/api/engineering/analyze-image", json={"images": [photo()]}, headers=a)).json()["identity"]["model"] == "NV-7412 X"
            assert "stillbillederne" in (await c.post("/api/engineering/analyze-video", json={"frames": [photo()], "transcript": "den larmer"}, headers=a)).json()["note"]
            k = (await c.post("/api/engineering/identify-object", json={"manufacturer": "Nordvask", "model": "NV-7412 X"}, headers=a)).json()
            assert k["identity"]["status"] == "probable" and k["known"] is None
            doc = (await c.post("/api/engineering/analyze-document", json={"file": {"name": "service manual.txt", "data": b64("Service manual Rev. B. Pumpen sidder nederst til højre.".encode())}}, headers=a)).json()
            assert doc["doc_type"] == "service" and doc["doc_version"].startswith("Rev")

            # En afbrudt undersøgelse gøres færdig af hjerteslaget
            inv = (await c.post("/api/engineering/investigations", json={"images": [photo()], "files": [{"name": "a.stl", "data": b64(stl(tetra()))}]}, headers=a)).json()
            async with engine.begin() as conn:
                await conn.execute(text("UPDATE eng_investigations SET status='running', updated_at = now() - interval '10 minutes', locked_until = now() - interval '5 minutes'"))
            assert await service.resume_one(SessionLocal, 200) == inv["id"]
            back = (await c.get(f"/api/engineering/investigations/{inv['id']}", headers=a)).json()
            assert back["status"] == "done" and back["sources"][0]["origin"] == "user" and any(f["kind"] == "cad" and f["cad"]["mesh"]["closed"] for f in back["files"])
            assert await service.resume_one(SessionLocal, 200) is None

            monkeypatch.setattr(service, "DAILY_LIMIT", 0)
            assert (await c.post("/api/engineering/investigations", json={"images": [photo()]}, headers=a)).status_code == 429
    run(scenario())


def test_agent_tools_find_engineering_knowledge(users, fake):  # noqa: F811
    _, a, _ = users
    from sqlalchemy import select

    from app.agents.definitions import AGENTS
    from app.db.models import User
    from app.db.session import SessionLocal
    from app.db.tenant import system_session, user_session
    from app.tools import builtin  # noqa: F401
    from app.tools.framework import ToolContext, registry

    async def scenario():
        async with client() as c:
            inv = (await c.post("/api/engineering/investigations", json={"images": [photo()]}, headers=a)).json()
            await c.post(f"/api/engineering/investigations/{inv['id']}/run", headers=a)
        async with system_session(SessionLocal) as s:
            uid = await s.scalar(select(User.id).where(User.email == "a@jarvis.test"))
        async with user_session(SessionLocal, uid) as db:
            ctx = ToolContext(actor="agent", agent="engineer", db=db)
            r = await registry.execute(ctx, "engineering_search", {"query": "afløbspumpe"})
            assert r["ok"] and r["result"]["knowledge"][0]["status"] and ctx.tainted and ctx.sources
            oid = inv["object_id"] or 1
            assert (await registry.execute(ctx, "engineering_object", {"object_id": oid}))["ok"]
        assert len(registry.subset(AGENTS["engineer"].tools)) == len(AGENTS["engineer"].tools)
    run(scenario())


def test_care_log_sound_and_ownership(users, fake):  # noqa: F811
    _, a, b = users
    asked = []

    async def scenario():
        async with client() as c:
            inv = (await c.post("/api/engineering/investigations", json={"images": [photo()]}, headers=a)).json()
            oid = (await c.post(f"/api/engineering/investigations/{inv['id']}/run", headers=a)).json()["object_id"]
            u = f"/api/engineering/objects/{oid}"
            r = await c.put(f"{u}/owned", json={"place": "Kælder", "warranty_until": "2027-01-10"}, headers=a)
            assert r.status_code == 200 and r.json()["owned"]["place"] == "Kælder"
            assert (await c.put(f"{u}/owned", json={"bought": "i går"}, headers=a)).status_code == 400
            s = (await c.post(f"{u}/service", json={"title": "Rens filter", "interval_days": 30, "last_done": "2026-01-01"}, headers=a)).json()["items"][0]
            assert s["due"] == "late" and s["next_due"] == "2026-01-31"
            assert (await c.get("/api/engineering/overview", headers=a)).json()["due"][0]["object"].startswith("Nordvask")
            d = (await c.post(f"/api/engineering/service/{s['id']}/done", json={"note": "Mønt i filteret", "cost": 45.5}, headers=a)).json()
            assert d["items"][0]["due"] != "late" and d["log"][0]["cost"] == 45.5 and d["cost"] == 45.5
            g = await c.post(f"{u}/service/suggest", headers=a)
            assert g.status_code == 200 and g.json()["added"] == 1 and any(x["status"] == "manufacturer" for x in g.json()["items"])
            snd = {"peaks": [{"hz": 25, "db": 0}], "bands": [-3], "beat_hz": 2, "beat_strength": 0.7, "seconds": 8}
            m = (await c.post(f"{u}/log", json={"kind": "sound", "sound": snd}, headers=a)).json()
            assert m["log"][0]["data"]["peaks"][0]["hz"] == 25
            assert (await c.post(f"{u}/log", json={"kind": "sound", "sound": {}}, headers=a)).status_code == 400
            await c.post("/api/engineering/diagnose", json={"object_id": oid, "symptom": "larmer"}, headers=a)
            assert any("Lydmåling" in x and "Mønt i filteret" in x for x in asked)              # målingen og logbogen er med i fejlfindingen
            for m_, p, j in (("get", f"{u}/care", None), ("post", f"{u}/log", {"text": "x"}), ("post", f"/api/engineering/service/{s['id']}/done", {})):
                assert (await getattr(c, m_)(p, headers=b, **({"json": j} if j is not None else {}))).status_code == 404, p
            assert (await c.delete(f"/api/engineering/log/{m['log_id']}", headers=b)).status_code == 404
            assert len((await c.delete(f"/api/engineering/log/{m['log_id']}", headers=a)).json()["log"]) == 1
            assert len((await c.delete(f"/api/engineering/service/{s['id']}", headers=a)).json()["items"]) == 1

    inner = service.ask

    async def ask(db, messages, agent, json_mode=True):
        asked.append(messages[-1]["content"])
        if agent == "service":
            return json.dumps({"opgaver": [{"titel": "Tøm pumpen", "dage": 60, "kilder": [{"n": 1, "citat": "pump filter is blocked a loud humming noise"}]}, {"titel": "Rens filter", "dage": 90, "kilder": []}]})
        return await inner(db, messages, agent, json_mode)
    service.ask = ask
    try:
        run(scenario())
    finally:
        service.ask = inner


def test_live_measurement_needs_the_cron_key_and_scores_against_the_truth(monkeypatch):
    from app.engineering import selftest

    async def look(db, images, question="", transcript=""):
        return [json.dumps({"ting": "vaskemaskine", "type_sikker": 0.9, "laest": [{"tekst": "NORDVASK WM88OS-52Z1"}], "maerke": "NORDVASK", "maerke_set_som": "tekst", "model": "WM88OS-52Z1", "skilt": [{"billede": 1, "boks": [200, 400, 700, 950]}]})]

    async def read_plates(db, crops):
        return [json.dumps({"laest": ["NORDVASK", "WM8B0S-52Z1"], "maerke": "NORDVASK", "model": "WM8B0S-52Z1"})]
    monkeypatch.setattr(service, "look", look)
    monkeypatch.setattr(service, "read_plates", read_plates)

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/cron/selftest-teknik")).status_code == 401
        r = await selftest.run(None, 0, 1)
        assert r["ok"] and (r["rigtige_foer"], r["rigtige_efter"]) == (0, 1), r
    run(scenario())
