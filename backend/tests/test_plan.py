"""Planer på serveren: rene funktioner (ingen database)."""
import pytest

from app.orchestration import plan as P
from app.orchestration import states as S

ALLOWED = ["research", "business", "assistant"]


def test_ny_tilstand_venter_paa_trin():
    assert S.WAITING_STEPS in S.ALL and S.WAITING_STEPS not in S.ACTIVE and S.WAITING_STEPS not in S.TERMINAL
    S.check_transition(S.RUNNING, S.WAITING_STEPS)
    for dst in (S.RUNNING, S.CANCELLED, S.FAILED, S.QUEUED):
        S.check_transition(S.WAITING_STEPS, dst)
    with pytest.raises(S.InvalidTransition):
        S.check_transition(S.WAITING_STEPS, S.SUCCEEDED)       # svaret skrives altid i "running" først


def test_planen_laeses_og_renses():
    goal, steps = P.parse_plan('Her: {"goal":"Priser","steps":[{"id":"s1","agent":"Research","task":"Find priser"},'
                               '{"id":"s1","agent":"business","task":"Lav tilbud","depends":["s1","s9","s2"]}]}', ALLOWED)
    assert goal == "Priser" and [s["id"] for s in steps] == ["s1", "s2"]
    assert steps[1]["depends"] == ["s1"]                          # kun bagud – ingen ukendte eller fremadrettede
    assert steps[0] == {"id": "s1", "agent": "research", "task": "Find priser", "depends": [], "job_id": None,
                        "status": "pending", "result": "", "error": ""}
    for bad, msg in [("ingen json", "mangler"), ('{"steps":[]}', "mangler"),
                     ('{"steps":[{"agent":"computer","task":"x"}]}', "kan ikke bruges"),
                     ('{"steps":[{"agent":"research","task":""}]}', "opgavebeskrivelse"),
                     ('{"steps":' + str([{"agent": "research", "task": "x"}] * 7).replace("'", '"') + "}", "for mange")]:
        with pytest.raises(ValueError, match=msg):
            P.parse_plan(bad, ALLOWED)


def _steps():
    return [P.new_step("s1", "research", "Find priser"), P.new_step("s2", "research", "Find åbningstider"),
            P.new_step("s3", "business", "Lav tilbud", ["s1"]), P.new_step("s4", "assistant", "Skriv mail", ["s3"])]


def test_klar_kaerer_uafhaengige_trin_samtidig_og_venter_paa_afhaengigheder():
    st = _steps()
    assert [s["id"] for s in P.ready(st)] == ["s1", "s2"]
    st[0]["job_id"], st[0]["status"] = 11, P.RUNNING
    st[1]["job_id"], st[1]["status"] = 12, P.RUNNING
    assert P.ready(st) == []                                       # ingen trin startes to gange
    P.refresh(st, {11: {"status": S.SUCCEEDED, "result": "350 kr."}, 12: {"status": S.WAITING_APPROVAL}})
    assert st[0]["status"] == P.DONE and st[0]["result"] == "350 kr." and st[1]["status"] == P.WAITING
    assert [s["id"] for s in P.ready(st)] == ["s3"]
    assert not P.finished(st)


def test_fejlet_trin_springer_afhaengige_over_i_kaede_og_svaret_er_aerligt():
    st = _steps()
    for s, jid in zip(st[:2], (11, 12)):
        s["job_id"], s["status"] = jid, P.RUNNING
    P.refresh(st, {11: {"status": S.FAILED, "error": "Alle AI-modeller er travle"}, 12: {"status": S.SUCCEEDED, "result": "8–16"}})
    assert P.skip_blocked(st) == ["s3", "s4"]
    assert st[0]["error"] == "Alle AI-modeller er travle" and st[3]["status"] == P.SKIPPED
    assert P.finished(st) and P.outcome(st) == "partial"
    assert P.issues(st)[0] == "Trin s1 (research): Alle AI-modeller er travle"
    assert "Fejlede" in P.fallback_answer(st) and "8–16" in P.fallback_answer(st)
    assert P.outcome([dict(st[0])]) == "failed"
    done = [dict(s, status=P.DONE) for s in st]
    assert P.outcome(done) == "succeeded" and P.issues(done) == []


def test_afsluttede_trin_aendres_ikke_igen_og_refresh_melder_aendring():
    st = _steps()[:1]
    st[0]["job_id"] = 11
    assert P.refresh(st, {11: {"status": S.RUNNING}}) is True and st[0]["status"] == P.RUNNING
    assert P.refresh(st, {11: {"status": S.RUNNING}}) is False
    P.refresh(st, {11: {"status": S.SUCCEEDED, "result": "ok"}})
    assert P.refresh(st, {11: {"status": S.FAILED, "error": "x"}}) is False and st[0]["status"] == P.DONE


def test_trinnets_opgavetekst_faar_maalet_og_tidligere_resultater_med():
    st = _steps()
    st[0]["status"], st[0]["result"] = P.DONE, "Konkurrenterne tager 350–425 kr. " + "x" * 5000
    g = P.child_goal(st[2], st, "Undersøg priserne og lav et tilbud til Viborg Tandklinik")
    assert g.startswith("Lav tilbud") and "Viborg Tandklinik" in g and "Resultat fra trin s1 (research)" in g
    assert "350–425 kr." in g and len(g) < P.DEP_CHARS + 1200
    assert "Resultat fra" not in P.child_goal(st[0], st, "x")


def test_reservesvar_og_planlaegger_prompt():
    assert P.fallback("Gør noget") == [P.new_step("s1", "assistant", "Gør noget")]
    p = P.planner_prompt({"research": "Finder fakta", "assistant": "Generel"})
    assert "- research: Finder fakta" in p and "JSON" in p and "depends" in p
    d = P.digest("Opgaven", _steps())
    assert d.startswith("Opgave: Opgaven") and "[s4] assistant" in d


def test_blandet_plan_app_trin():
    from datetime import datetime, timedelta, timezone
    steps = [P.new_step("s1", "research", "Find firmaet Byg ApS' CVR"), P.new_step("s2", P.DEVICE_AGENT, "Opret Byg ApS som kunde", ["s1"]),
             P.new_step("s3", "document", "Skriv en velkomstmail", ["s2"])]
    steps[0]["status"], steps[0]["result"] = P.DONE, "CVR 12345678"
    st = P.ready(steps)[0]
    assert st["id"] == "s2"
    now = datetime(2026, 12, 11, 12, tzinfo=timezone.utc)
    P.hand_to_device(st, steps, "Opret Byg ApS som kunde og skriv en velkomstmail", now.isoformat())
    assert st["status"] == P.DEVICE and "CVR 12345678" in st["brief"] and P.ready(steps) == []
    assert not P.finished(steps)
    # krav: én enhed ad gangen, kravet udløber
    t = now.timestamp()
    assert P.claim_device(st, "telefon", t) and not P.claim_device(st, "computer", t + 60)
    assert P.claim_device(st, "telefon", t + 60) and P.claim_device(st, "computer", t + P.DEVICE_CLAIM_S + 61)
    assert not P.claim_device(steps[0], "telefon", t)                                   # kun trin, der venter på appen
    # resultat
    assert P.device_result(st, True, "Kunden Byg ApS er oprettet") and st["status"] == P.DONE and "claim" not in st
    assert not P.device_result(st, False, "igen")                                       # to gange tæller ikke
    assert [s["id"] for s in P.ready(steps)] == ["s3"]
    # fejl og udløb → det, der bygger på trinnet, springes over
    s2 = dict(steps[1], status=P.DEVICE, since=(now - timedelta(hours=25)).isoformat())
    s3 = dict(steps[2], status=P.PENDING, job_id=None)
    lst = [steps[0], s2, s3]
    assert P.expire_device(lst, now.timestamp()) == ["s2"] and "appen blev ikke åbnet" in s2["error"]
    assert P.skip_blocked(lst) == ["s3"]
    s4 = dict(steps[1], status=P.DEVICE, since=now.isoformat())
    assert P.expire_device([s4], now.timestamp() + 3600) == []
    assert P.device_result(s4, False, "") and s4["error"] == "appen kunne ikke udføre trinnet"
    assert "Udføres i brugerens app" in P.DEVICE_DESC and "illustration" in P.DEVICE_DESC and "construction" in P.DEVICE_DESC
    assert "construction" in P.PLAN_AGENTS


def test_gennemgang_mellem_agenter():
    a, b = P.new_step("s1", "research", "Find priser"), P.new_step("s2", "business", "Lav tilbud", ["s1"])
    assert not P.wants_challenge([dict(a, status=P.DONE), dict(b, status=P.FAILED)])
    assert P.wants_challenge([dict(a, status=P.DONE), dict(b, status=P.DONE)])
    assert P.parse_challenge('Her: {"issues": ["Prisen er 350 kr. i s1, men 395 kr. i s2", ""]}') == ["Prisen er 350 kr. i s1, men 395 kr. i s2"]
    assert P.parse_challenge("ingen json") == [] and P.parse_challenge('{"issues": "x"}') == []
    assert P.with_challenge("D", []) == "D"
    out = P.with_challenge("D", ["Prisen passer ikke"])
    assert out.startswith("D\n\nIndvendinger fra gennemgangen") and "- Prisen passer ikke" in out
    assert "JSON" in P.challenge_prompt()


def test_replan_merges_new_way_and_marks_replaced():
    from app.orchestration import plan as P
    steps = [P.new_step("s1", "research", "Find priser"), P.new_step("s2", "research", "Find åbningstider"),
             P.new_step("s3", "business", "Lav tilbud", ["s1"]), P.new_step("s4", "document", "Lav pdf", ["s3"])]
    steps[0].update(status=P.FAILED, error="travlt")
    steps[1].update(status=P.DONE, result="9–17")
    assert [s["id"] for s in P.replan_targets(steps)] == ["s1"]
    text = P.replan_input("Priser og tilbud", steps)
    assert "Lykkedes:" in text and "9–17" in text and "FEJL: travlt" in text
    assert "GENPLANLÆGNING" in P.replan_prompt({"business": "forretning"})
    _, new = P.parse_plan('{"steps":[{"id":"s1","agent":"business","task":"Tilbud ud fra skøn"},'
                          '{"id":"s2","agent":"document","task":"PDF","depends":["s1"]}]}', ["business", "document"])
    ids = P.merge_replan(steps, new, 1)
    by = {s["id"]: s for s in steps}
    assert ids == ["r1_s1", "r1_s2"] and by["r1_s2"]["depends"] == ["r1_s1"]
    assert by["s1"]["replaced"] and by["s3"]["replaced"] and by["s4"]["replaced"]     # også i kæde
    assert by["s3"]["status"] == P.SKIPPED and not by["s2"].get("replaced")
    assert P.replan_targets(steps) == [] and [s["id"] for s in P.ready(steps)] == ["r1_s1"]
    for s in steps:
        if s["id"].startswith("r1_"):
            s["status"] = P.DONE
    assert P.outcome(steps) == "succeeded"                     # de erstattede trin tæller ikke som fejl
    app_step = P.new_step("a1", P.DEVICE_AGENT, "Opret kunde")
    app_step["status"] = P.FAILED
    assert P.replan_targets([app_step]) == []                  # appen var bare lukket – ingen genplanlægning
