"""The six engines' pure logic + the Computer Engine against a real local site in a real Chromium (skipped without
Playwright). No external accounts are needed: Google/Meta/LinkedIn calls are tested with recorded-shape responses."""
import asyncio
import functools
import http.server
import os
import shutil
import threading
from datetime import date, datetime, timezone

import pytest

from app.infra import runtime as R
from app.infra.engines import computer as CE
from app.infra.engines import google as G
from app.infra.engines import phone as P
from app.infra.engines import social as SO
from app.infra.registry import TaskContext


# ------------------------------------------------------------------ Google (Search Console + GA4)
def test_periods_end_with_data_delay_and_have_equal_length():
    (s, e), (ps, pe) = G.periods(28, date(2026, 12, 12))
    assert e == "2026-12-09" and s == "2026-11-12" and pe == "2026-11-11" and ps == "2026-10-15"


def test_gsc_and_ga4_parsing_from_api_shapes():
    resp = {"rows": [{"keys": ["rengøring odense"], "clicks": 30, "impressions": 900, "ctr": 0.0333, "position": 6.2}]}
    rows = G.gsc_rows(resp, ["query"])
    assert rows == [{"query": "rengøring odense", "clicks": 30.0, "impressions": 900.0, "ctr": 0.0333, "position": 6.2}]
    assert G.gsc_rows({}, ["query"]) == []                       # no data → no rows, never invented
    ga = {"dimensionHeaders": [{"name": "date"}], "metricHeaders": [{"name": "sessions"}],
          "rows": [{"dimensionValues": [{"value": "20261201"}], "metricValues": [{"value": "42"}]}]}
    assert G.ga4_rows(ga) == [{"date": "20261201", "sessions": 42.0}]
    with pytest.raises(R.PermanentError):
        G.gsc_body("2026-01-01", "2026-01-31", ["nonsense"])
    assert G.gsc_body("a", "b", ["query"], 99999)["rowLimit"] == 25000


def test_quota_auth_and_bad_request_errors():
    assert type(G.api_error(429, "")) is R.TaskError
    assert type(G.api_error(403, '{"error":{"errors":[{"reason":"quotaExceeded"}]}}')) is R.TaskError      # quota → retry
    assert isinstance(G.api_error(403, "The caller does not have permission"), R.AuthError)                # no access → stop
    assert isinstance(G.api_error(400, "bad"), R.PermanentError) and not isinstance(G.api_error(400, "bad"), R.AuthError)
    assert type(G.api_error(503, "")) is R.TaskError


def _q(q, clicks, impr, pos):
    return {"query": q, "page": q, "clicks": clicks, "impressions": impr, "ctr": clicks / impr if impr else 0, "position": pos}


def test_disabled_google_api_says_how_to_turn_it_on_instead_of_asking_to_reconnect():
    body = ('{"error": {"code": 403, "message": "Google Search Console API has not been used in project 123 before or it is disabled. '
            'Enable it by visiting https://console.developers.google.com/apis/api/searchconsole.googleapis.com/overview?project=123 then retry.", '
            '"status": "PERMISSION_DENIED", "details": [{"reason": "SERVICE_DISABLED"}]}}')
    e = G.api_error(403, body)
    assert isinstance(e, R.PermanentError) and not isinstance(e, R.AuthError)
    assert "https://console.developers.google.com/apis/api/searchconsole.googleapis.com/overview?project=123" in str(e)
    assert isinstance(G.api_error(403, '{"error": {"status": "PERMISSION_DENIED"}}'), R.AuthError)


def test_websites_are_found_and_paired_without_typing_ids():
    sites = [{"conn_id": "g", "site_url": "sc-domain:successcleaning.dk", "permission": "siteOwner"},
             {"conn_id": "g", "site_url": "https://www.successcleaning.dk/", "permission": "siteOwner"},
             {"conn_id": "g", "site_url": "https://andet.dk/", "permission": "siteUnverifiedUser"},
             {"conn_id": "g", "site_url": "https://renegardos.dk/", "permission": "siteFullUser"}]
    props = [{"conn_id": "a", "property": "properties/2", "name": "René Gardos"},
             {"conn_id": "a", "property": "properties/1", "name": "Success Cleaning – GA4"},
             {"conn_id": "a", "property": "properties/9", "name": "Testside"}]
    out = G.match_properties(sites, props)
    assert [o["name"] for o in out] == ["successcleaning.dk", "renegardos.dk", "Testside"]
    assert out[0]["ga4_property"] == "properties/1" and out[0]["site_url"] == "sc-domain:successcleaning.dk"
    assert out[1]["ga4_property"] == "properties/2" and out[2]["site_url"] == "" and out[2]["ga4_property"] == "properties/9"
    one = G.match_properties([{"conn_id": "g", "site_url": "https://x.dk/"}], [{"conn_id": "a", "property": "properties/5", "name": "Min butik"}])
    assert one == [{"name": "x.dk", "site_url": "https://x.dk/", "gsc_conn_id": "g", "ga4_property": "properties/5", "ga4_conn_id": "a"}]
    assert G.match_properties([], []) == [] and G.site_domain("https://WWW.Eks.dk/side") == "eks.dk"


def test_overview_only_shows_real_numbers():
    assert G.overview({}) == {"period": None, "fetched_at": None, "search": None, "visits": None, "top_queries": [], "almost": [],
                              "sources": [], "advice": []}
    snap = {"period": {"current": "a – b"}, "search": {"compare": {"current": {"clicks": 50}, "change_pct": {"clicks": -10.0}}},
            "queries": [{"query": "q", "clicks": 5, "impressions": 100, "position": 3.2, "ctr": 0.05}],
            "analytics": {"totals": {"activeUsers": 40.4, "sessions": 60.0}, "change_pct": {"sessions": 5.0}, "trend": {"direction": "stigende"},
                          "sources": [{"sessionSourceMedium": "google / organic", "sessions": 30.0}]},
            "recommendations": [{"id": "r1", "text": "Gør noget", "status": "open"}, {"id": "r2", "text": "x", "status": "dismissed"}]}
    o = G.overview(snap)
    assert o["search"]["now"]["clicks"] == 50 and o["visits"]["users"] == 40 and o["visits"]["trend"] == "stigende"
    assert o["top_queries"] == [{"query": "q", "clicks": 5, "impressions": 100, "position": 3.2}]
    assert o["sources"] == [{"source": "google / organic", "sessions": 30}] and [a["id"] for a in o["advice"]] == ["r1"]


def test_analysis_declining_low_ctr_striking_distance_and_compare():
    prev = [_q("vinduespudser", 50, 1000, 3), _q("hovedrengøring", 40, 800, 4), _q("lille", 5, 100, 9)]
    cur = [_q("vinduespudser", 20, 900, 5.5), _q("hovedrengøring", 41, 820, 4)]
    d = G.declining(cur, prev)
    assert [x["query"] for x in d] == ["vinduespudser"] and d[0]["change_pct"] == -60.0
    pages = [_q("https://x.dk/a", 2, 2000, 2.0), _q("https://x.dk/b", 300, 2000, 2.0), _q("https://x.dk/c", 1, 50, 1.0)]
    low = G.low_ctr(pages, key="page")
    assert [x["page"] for x in low] == ["https://x.dk/a"]                 # high impressions, far below benchmark
    sd = G.striking_distance([_q("a", 10, 500, 7), _q("b", 10, 500, 2), _q("c", 1, 20, 8)])
    assert [x["query"] for x in sd] == ["a"]
    c = G.compare(cur, prev)
    assert c["current"]["clicks"] == 61 and c["previous"]["clicks"] == 95 and c["change_pct"]["clicks"] == -35.8
    assert G.pct_change(5, 0) is None


def test_trend_recommendations_tracking_and_report():
    up = [(f"202612{d:02d}", 10 + d * 2) for d in range(1, 15)]
    assert G.trend(up)["direction"] == "stigende" and G.trend(up[:3])["direction"] == "for få data"
    snap = {"low_ctr_pages": [{"page": "https://x.dk/a", "impressions": 2000, "clicks": 2, "ctr": 0.001, "position": 2.0}],
            "declining_queries": [{"query": "vinduespudser", "clicks_before": 50, "clicks_now": 20, "change_pct": -60.0}],
            "striking_distance": [{"query": "a", "impressions": 500, "clicks": 10, "position": 7.0}],
            "pages": [{"page": "https://x.dk/a", "ctr": 0.02, "clicks": 40, "position": 2.0}], "queries": []}
    recs = G.recommendations(snap)
    assert {r["type"] for r in recs} == {"ctr", "decline", "rank"}
    merged = G.merge_recommendations([], recs, "2026-12-12T00:00:00")
    assert all(r["status"] == "open" for r in merged)
    merged[0]["status"] = "implemented"
    again = G.merge_recommendations(merged, G.recommendations(snap), "2026-12-19T00:00:00")
    assert len(again) == len(merged) and again[0]["status"] == "implemented"          # tracked, not duplicated
    res = G.measure(again, snap)
    assert res and res[0]["baseline"] == 0.001 and res[0]["now"] == 0.02 and res[0]["improved"] is True
    snap["search"] = {"compare": G.compare([_q("a", 10, 100, 3)], [_q("a", 5, 100, 4)])}
    snap["recommendations"], snap["results"] = again, res
    text = G.weekly_report("Success Cleaning", snap)
    assert "Success Cleaning" in text and "Klik: 10 (+100.0 %)" in text and "Anbefalinger" in text
    assert "Ingen data endnu" in G.weekly_report("Tom", {})


# ------------------------------------------------------------------ Social
def test_platform_capabilities_are_honest():
    assert set(SO.PLATFORMS) == {"facebook", "instagram", "linkedin", "youtube", "tiktok", "pinterest", "google_business"}
    with pytest.raises(R.Unsupported):
        SO.check_media("instagram", [])                       # Instagram cannot post text only
    with pytest.raises(R.Unsupported):
        SO.check_media("youtube", [{"kind": "image"}])
    with pytest.raises(R.Unsupported):
        SO.check_media("linkedin", [{"kind": "video"}])
    SO.check_media("facebook", [])
    SO.check_media("tiktok", [{"kind": "video"}])
    assert "privat" in SO.PLATFORMS["tiktok"].limits.lower() and "privat" in SO.PLATFORMS["youtube"].limits.lower()
    assert "Trial" in SO.PLATFORMS["pinterest"].limits


def test_captions_hashtags_trust_and_schedule():
    tags = SO.hashtags("Ren bolig #rengøring", ["Odense", "#rengøring", "rengøring!"])
    assert tags == ["#Odense", "#rengøring"]
    cap = SO.caption_for("pinterest", "x" * 600, ["#a"])
    assert len(cap) <= 500 and cap.endswith("#a")
    assert SO.caption_for("youtube", "tekst", ["#a"]) == "tekst"           # no hashtag line where it doesn't belong
    assert not SO.trusted({}, {"platform": "facebook"}) and SO.trusted({"social_trusted": ["facebook"]}, {"platform": "facebook"})
    slots = SO.suggest_times(3, datetime(2026, 12, 12, 9, 30, tzinfo=timezone.utc))
    assert len(slots) == 3 and all(s.split("T")[1][:2] in ("08", "12", "19") for s in slots)
    with pytest.raises(ValueError):
        SO.clean_platforms(["myspace"])


def test_publish_errors_never_cause_double_posts():
    assert type(SO.publish_error(429, "", sent=True)) is R.TaskError
    assert isinstance(SO.publish_error(500, "", sent=True), R.Uncertain)        # may have been published → no retry
    assert type(SO.publish_error(500, "", sent=False)) is R.TaskError          # container step: safe to retry
    assert isinstance(SO.publish_error(401, "expired", sent=True), R.AuthError)
    assert isinstance(SO.publish_error(400, "bad", sent=True), R.PermanentError)


def test_generated_drafts_are_parsed_defensively():
    raw = 'Her er dit svar: {"posts": [{"title": "Jul", "body": "Glædelig jul", "image_concept": "juletræ", ' \
          '"variants": {"facebook": {"text": "Glædelig jul fra os", "hashtags": ["jul", "rengøring"]}}}, {"body": ""}]}'
    out = SO.parse_generated(raw, ["facebook", "linkedin"])
    assert len(out) == 1 and out[0]["variants"]["facebook"]["hashtags"] == ["#jul", "#rengøring"]
    assert out[0]["variants"]["linkedin"]["text"].startswith("Glædelig jul")
    assert SO.parse_generated("ikke json", ["facebook"]) == []


# ------------------------------------------------------------------ Phone bridge
def test_phone_permissions_tokens_and_capabilities():
    assert P.default_permissions("ios") == ["ask", "notify", "share"]
    assert P.default_permissions("android") == ["info"]                       # full control is never on by default
    assert P.clean_permissions("android", ["input", "info", "info"]) == ["info", "input"]
    with pytest.raises(ValueError):
        P.clean_permissions("ios", ["input"])
    t = P.new_token()
    assert t.startswith("jph_") and len(P.sha(t)) == 64
    assert P.host_port(" 192.168.1.20:37099 ") == "192.168.1.20:37099"
    with pytest.raises(ValueError):
        P.host_port("192.168.1.20; reboot")
    assert any("sandkasse" in x for x in P.CAPABILITIES["ios"]["unsupported"])
    assert P.has_permission({"permissions": ["ask"]}, "ask") and not P.has_permission({}, "ask")


def test_android_validation():
    v = P._v_android(P.ANDROID_CONTROL_OPS)
    assert v({"phone_id": "3", "op": "launch", "args": {"package": "com.x.y", "serial": "evil"}}) == \
        {"phone_id": 3, "op": "launch", "args": {"package": "com.x.y"}}           # the serial always comes from the server
    with pytest.raises(R.PermanentError):
        v({"phone_id": 3, "op": "info"})
    with pytest.raises(R.PermanentError):
        P._v_pair({"pair": "1.2.3.4:5555", "connect": "1.2.3.4:4444", "code": "12"})


# ------------------------------------------------------------------ Computer engine
def test_browser_safety_policy():
    risk, why = CE.classify_steps([{"action": "fill", "selector": "#q", "value": "x"}, {"action": "click", "selector": "#search"}])
    assert risk == R.MEDIUM and not why
    risk, why = CE.classify_steps([{"action": "fill", "selector": "#msg", "value": "hej"}, {"action": "click", "selector": "button", "label": "Send besked"}])
    assert risk == R.HIGH and why
    risk, _ = CE.classify_steps([{"action": "fill", "selector": "#q", "value": "x"}, {"action": "press", "value": "Enter"}])
    assert risk == R.HIGH                                                       # Enter after typing submits a form
    assert CE.classify_steps([{"action": "screenshot"}])[0] == R.LOW
    with pytest.raises(R.PermanentError):
        CE._v_workflow({"url": "https://x.dk", "steps": [{"action": "fill", "selector": "input[type=password]", "value": "x"}]})
    with pytest.raises(R.PermanentError):
        CE._v_workflow({"url": "https://x.dk", "mode": "readonly", "steps": [{"action": "click", "selector": "a"}]})
    with pytest.raises(R.PermanentError):
        CE._v_read({"url": "file:///etc/passwd"})
    assert CE.validate_mode("VISIBLE") == "visible"


def _run(coro):
    return asyncio.run(coro)


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    pytest.importorskip("playwright.async_api")
    root = tmp_path_factory.mktemp("cesite")
    (root / "index.html").write_text("""<!doctype html><title>Pris</title><h1 class="name">Vinduespudsning</h1>
        <ul><li class="p">199 kr</li><li class="p">299 kr</li></ul><a href="/f.txt" id="dl" download>Hent</a>
        <form onsubmit="event.preventDefault(); document.cookie='seen=1'; document.getElementById('o').textContent='Sendt'">
        <input id="navn"><button id="send">Send</button></form><div id="o"></div>""", encoding="utf-8")
    (root / "f.txt").write_text("fil-indhold", encoding="utf-8")
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


def _eb(**kw):
    chrome = os.environ.get("JARVIS_CHROME_PATH") or shutil.which("google-chrome") or None
    return CE.EngineBrowser(executable_path=chrome, allow_hosts=frozenset({"127.0.0.1"}), **kw)


def test_engine_browser_extract_screenshot_and_steps(site, tmp_path):
    r = _run(_eb().extract(site + "/index.html", {"name": "h1.name", "prices": "li.p"}, many=True))
    assert r["data"]["name"] == ["Vinduespudsning"] and r["data"]["prices"] == ["199 kr", "299 kr"]
    out = _run(_eb(downloads=True).run_steps(site + "/index.html", [
        {"action": "fill", "selector": "#navn", "value": "René"}, {"action": "click", "selector": "#send"},
        {"action": "screenshot"}, {"action": "download", "selector": "#dl"}], files_root=tmp_path))
    assert out["completed"], out["log"]
    assert "Sendt" in out["text"] and os.path.exists(out["screenshots"][0])
    assert out["downloads"][0]["name"] == "f.txt" and open(out["downloads"][0]["path"]).read() == "fil-indhold"


def test_sessions_are_isolated_unless_a_named_session_is_used(site, tmp_path):
    state = str(tmp_path / "s.json")
    steps = [{"action": "fill", "selector": "#navn", "value": "x"}, {"action": "click", "selector": "#send"}]
    _run(_eb(storage_state=state).run_steps(site + "/index.html", steps, files_root=tmp_path))
    assert os.path.exists(state) and oct(os.stat(state).st_mode)[-3:] == "600" and "seen" in open(state).read()

    async def cookie(b):
        async with b._page() as page:
            await page.goto(site + "/index.html")
            return await page.evaluate("document.cookie")
    assert _run(cookie(_eb(storage_state=state))) == "seen=1"                  # same named session → logged-in state kept
    assert _run(cookie(_eb())) == ""                                            # isolated session → nothing shared


def test_workflow_handler_stops_for_approval_before_touching_the_page():
    ctx = TaskContext(task_id=1, user_id=1, kind="computer.workflow", payload=CE._v_workflow(
        {"url": "https://example.com", "steps": [{"action": "click", "selector": "#buy", "label": "Køb nu"}]}),
        checkpoint={}, attempt=1, approved=False)
    with pytest.raises(R.NeedsApproval) as e:
        _run(CE.workflow(ctx))
    assert "Køb" in e.value.summary
    ctx2 = TaskContext(task_id=1, user_id=1, kind="computer.workflow", payload=ctx.payload, checkpoint={"done_steps": 1}, attempt=2, approved=True)
    with pytest.raises(R.Uncertain):
        _run(CE.workflow(ctx2))                         # crashed after a risky step: never repeated automatically
