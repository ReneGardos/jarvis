"""Live-overblikket: rene funktioner (ingen database)."""
from datetime import datetime, timezone
from types import SimpleNamespace

from app.orchestration import live
from app.orchestration import states as S

T0 = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)


def job(i, status, **kw):
    base = dict(id=i, goal=f"Opgave {i}", agent="research", status=status, attempts=1, max_attempts=2, steps=[], log=[],
                pending_approvals=[], cancel_requested=False, created_at=T0, started_at=T0, finished_at=None,
                heartbeat_at=T0, custom_agent_id=None, error="")
    return SimpleNamespace(**{**base, **kw})


def test_tomt():
    s = live.snapshot([])
    assert s["active"] == [] and s["recent"] == [] and s["edges"] == []
    assert s["working"] == 0 and s["queued"] == 0 and s["waiting"] == 0
    assert set(s["counts"]) == set(S.ALL) and len(s["version"]) == 16


def test_aabne_opgaver_med_model_vaerktoej_og_navn():
    rows = [job(3, S.WAITING_APPROVAL, pending_approvals=[7, 8]),
            job(2, S.RUNNING, custom_agent_id=5, steps=[{"tool": "plan"}, {"tool": "web_search", "ok": True}, "skrammel"],
                goal="  Find   tre\nleverandører  "),
            job(1, S.QUEUED, started_at=None)]
    s = live.snapshot(rows, names={5: "Indkøb"}, models={2: "openai_compatible:openai/gpt-oss-120b"})
    assert [a["id"] for a in s["active"]] == [1, 2, 3]
    a = s["active"][1]
    assert a["name"] == "Indkøb" and a["goal"] == "Find tre leverandører" and a["tool"] == "web_search" and a["steps"] == 2
    assert a["model"] == "openai_compatible:openai/gpt-oss-120b" and a["started_at"] == T0.isoformat()
    assert s["active"][0]["name"] == "research" and s["active"][0]["model"] == "" and s["active"][0]["started_at"] is None
    assert s["active"][2]["approvals"] == 2
    assert (s["working"], s["queued"], s["waiting"]) == (1, 1, 1)


def test_afsluttede_nyeste_foerst_med_fejl_men_uden_fejl_paa_succes():
    rows = [job(i, S.SUCCEEDED, finished_at=T0.replace(minute=i), error="gammel fejltekst") for i in range(1, 16)]
    rows.append(job(20, S.FAILED, finished_at=T0.replace(minute=59), error="Modellen svarede ikke " + "x" * 400))
    s = live.snapshot(rows)
    assert len(s["recent"]) == live.RECENT and s["recent"][0]["id"] == 20
    assert len(s["recent"][0]["error"]) == 200 and s["recent"][1]["error"] == ""
    assert s["counts"][S.SUCCEEDED] == 15 and s["counts"][S.FAILED] == 1


def test_opgavegraf_forbinder_foraelder_og_barn():
    boss = job(10, S.RUNNING, custom_agent_id=1)
    sub = job(11, S.QUEUED, custom_agent_id=2, log=[{"to": "queued", "note": "uddelegeret af executive", "depth": 1, "from_agent": 1, "from_job": 10}])
    report = job(12, S.QUEUED, custom_agent_id=1, log=[{"to": "queued", "depth": 2, "from_job": 11}])
    orphan = job(13, S.QUEUED, log=[{"to": "queued", "depth": 1, "from_job": 999}])           # forælderen er ikke med i billedet
    old = job(14, S.QUEUED, log=[{"to": "queued", "depth": 1, "from_agent": 1}])              # ældre job uden from_job
    s = live.snapshot([old, orphan, report, sub, boss], names={1: "Direktør", 2: "Salg"})
    assert s["edges"] == [[10, 11], [11, 12]]
    by = {a["id"]: a for a in s["active"]}
    assert (by[11]["parent"], by[11]["depth"]) == (10, 1) and by[10]["parent"] is None
    assert by[13]["parent"] == 999 and by[14]["parent"] is None and by[14]["depth"] == 1
    assert live.origin(job(1, S.QUEUED, log=[{"from_job": "abc", "depth": "x"}]))["parent"] is None


def test_versionen_skifter_kun_naar_noget_aendrer_sig():
    rows = [job(1, S.RUNNING, steps=[{"tool": "a"}])]
    v1 = live.snapshot(rows)["version"]
    assert live.snapshot([job(1, S.RUNNING, steps=[{"tool": "a"}])])["version"] == v1
    assert live.snapshot([job(1, S.RUNNING, steps=[{"tool": "a"}, {"tool": "b"}])])["version"] != v1
    assert live.snapshot([job(1, S.REVIEWING, steps=[{"tool": "a"}])])["version"] != v1
    assert live.snapshot(rows, models={1: "x:y"})["version"] != v1


def test_stopper_vises_kun_paa_aabne_opgaver():
    s = live.snapshot([job(1, S.RUNNING, cancel_requested=True), job(2, S.CANCELLED, cancel_requested=True, finished_at=T0)])
    assert s["active"][0]["stopping"] is True and s["recent"][0]["stopping"] is False


def test_forbrug_pr_opgave_og_pr_model_det_seneste_doegn():
    day = live.usage_rows([("openai_compatible", "openai/gpt-oss-20b", 3, 100, 50), ("openai_compatible", "openai/gpt-oss-120b", 41, 90000, 12000),
                           ("openai_compatible", "mistral-small-latest", 3, None, 10)])
    assert [d["model"] for d in day] == ["openai/gpt-oss-120b", "mistral-small-latest", "openai/gpt-oss-20b"]
    assert day[0] == {"provider": "openai_compatible", "model": "openai/gpt-oss-120b", "calls": 41, "tokens": 102000}
    s = live.snapshot([job(1, S.RUNNING), job(2, S.QUEUED)], usage={1: {"calls": 7, "tokens": 18400}}, day=day)
    by = {a["id"]: a for a in s["active"]}
    assert (by[1]["calls"], by[1]["tokens"]) == (7, 18400) and (by[2]["calls"], by[2]["tokens"]) == (0, 0)
    assert s["day"] == {"hours": 24, "models": day, "calls": 47, "tokens": 102160}
    empty = live.snapshot([])
    assert empty["day"] == {"hours": 24, "models": [], "calls": 0, "tokens": 0}
    assert live.snapshot([job(1, S.RUNNING)], usage={1: {"calls": 8, "tokens": 1}})["version"] != live.snapshot([job(1, S.RUNNING)], usage={1: {"calls": 7, "tokens": 1}})["version"]
    assert len(live.usage_rows([("p", f"m{i}", i, 1, 1) for i in range(40)])) == live.USAGE_ROWS


def test_kommandocentral_kort_noegletal_soejler_og_beskeder():
    from datetime import timedelta
    h = timedelta(hours=1)
    rows = [  # nyeste først
        job(6, S.RUNNING, agent="research", steps=[{"tool": "web_search"}]),
        job(5, S.PAUSED, agent="business", custom_agent_id=9),
        job(4, S.SUCCEEDED, agent="research", started_at=T0 - 3 * h, finished_at=T0 - 3 * h + timedelta(seconds=30)),
        job(3, S.FAILED, agent="research", started_at=T0 - 5 * h, finished_at=T0 - 5 * h + timedelta(seconds=10)),
        job(2, S.SUCCEEDED, agent="planning", started_at=T0 - 30 * h, finished_at=T0 - 30 * h + timedelta(seconds=20)),
        job(1, S.CANCELLED, agent="planning", finished_at=T0 - 1 * h),
    ]
    s = live.snapshot(rows, names={9: "Salg"}, models={6: "openai_compatible:openai/gpt-oss-120b"},
                      day=[{"provider": "x", "model": "y", "calls": 7, "tokens": 900}],
                      board=[{"id": "p1", "at": "2026-12-11T11:00:00", "agent": "Salg", "kind": "result", "text": "Tilbud sendt", "x": 1}],
                      now=T0)
    cards = {c["key"]: c for c in s["agents"]}
    r = cards["research"]
    assert r["status"] == "running" and r["job"] == 6 and r["tool"] == "web_search" and r["model"].endswith("gpt-oss-120b")
    assert r["tasks"] == 3 and r["done"] == 1 and r["failed"] == 1 and r["success"] == 0.5 and r["avg_s"] == 20.0
    assert cards["c9"]["name"] == "Salg" and cards["c9"]["status"] == "paused"
    assert cards["planning"]["status"] == "idle" and cards["planning"]["success"] == 1.0    # annulleret tæller ikke som fejl
    assert [c["key"] for c in s["agents"]][0] == "research"                                   # arbejdende først
    k = s["kpis"]
    assert k == {"active_agents": 2, "completed": 2, "failed": 1, "success": 0.667, "avg_s": 20.0, "calls": 7, "tokens": 900}
    assert len(s["hourly"]) == 12 and sum(b["done"] for b in s["hourly"]) == 1 and sum(b["failed"] for b in s["hourly"]) == 1
    assert s["hourly"][-2]["done"] == 1                                                        # 3 timer siden → næstsidste spand
    assert s["board"] == [{"id": "p1", "at": "2026-12-11T11:00:00", "agent": "Salg", "icon": None, "kind": "result",
                           "text": "Tilbud sendt", "job": None}]
    assert live.snapshot([])["agents"] == [] and live.snapshot([])["kpis"]["success"] is None
