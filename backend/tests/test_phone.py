"""Telefon (Bland): numre, fast AI-oplysning, opkaldets krop, visning og stemmeliste – uden net."""
import pytest

from app.services import phone as P


def test_e164_danish_and_international():
    assert P.e164("22 33 44 55") == "+4522334455"
    assert P.e164("+45 22-33-44-55") == "+4522334455"
    assert P.e164("0046 70 123 45 67") == "+46701234567"
    for bad in ["", "123", "+45 abc", "++4512345678"]:
        with pytest.raises(ValueError):
            P.e164(bad)


def test_every_call_says_it_is_an_ai_assistant():
    assert P.disclosure("René Gardos") == "Hej, det er Renés AI-assistent, der ringer på vegne af René."
    assert P.disclosure("Lars") == "Hej, det er Lars' AI-assistent, der ringer på vegne af Lars."
    b = P.build_call("22334455", "Bestil bord til 4 fredag kl. 19 i navnet René", owner="René", voice="v1", from_number="+4511223344")
    assert b["phone_number"] == "+4522334455" and b["from"] == "+4511223344" and b["voice"] == "v1"
    assert b["first_sentence"].startswith("Hej, det er Renés AI-assistent")
    assert b["language"] == "da" and b["max_duration"] == P.MAX_MINUTES and b["record"] is False
    assert "AI-assistent" in b["task"] and "CPR" in b["task"] and "Bestil bord" in b["task"]
    assert "voice" not in P.build_call("22334455", "Ring og hør om åbningstider", owner="René")
    with pytest.raises(ValueError):
        P.build_call("22334455", "hej", owner="René")


def test_call_view_and_voice_list():
    v = P.call_view({"call_id": "c1", "completed": True, "call_length": 1.234, "summary": "Bord bestilt",
                     "transcripts": [{"user": "assistant", "text": "Hej"}, {"user": "user", "text": "Goddag"}]})
    assert v["done"] and v["minutes"] == 1.2 and v["transcript"] == "Jarvis: Hej\nModtager: Goddag"
    vs = P.voice_list({"voices": [{"id": "pub", "name": "Karen", "public": True}, {"voice_id": "mine", "name": "Renés stemme"}, {"name": "uden id"}]})
    assert vs[0] == {"id": "mine", "name": "Renés stemme", "own": True} and len(vs) == 2


def test_daily_limit_counter():
    now = 1_000_000.0
    assert P.count_today([now - 10, now - 90_000, now - 100], now) == 2


def test_sales_with_ai_voice_needs_consent():
    for t in ["Ring og bestil bord til 4 fredag kl. 19", "Spørg om de har en ny kunde-parkering", "Flyt min tid hos frisøren", "Hør hvad en vinduespudsning koster"]:
        P.check_purpose(t)
    for t in ["Ring og sælg vores rengøring", "Salgsopkald til Hansen Byg", "Kan du skaffe en ny kunde"]:
        with pytest.raises(ValueError, match="§ 10"):
            P.check_purpose(t)
    with pytest.raises(ValueError):
        P.check_purpose("Aftal et møde om tilbuddet", "salg", "ja")
    P.check_purpose("Aftal et møde om tilbuddet", "salg", "12/12: sagde ja pr. mail")


def test_call_asks_for_danish_summary_and_a_result():
    b = P.build_call("22334455", "Bestil bord til 4 fredag kl. 19", owner="René")
    assert "dansk" in b["summary_prompt"] and b["dispositions"] == P.RESULTS and b["voicemail"] == {"action": "hangup"}
    assert P.call_view({"call_id": "c", "disposition_tag": "løst"})["result"] == "løst"
    assert P.call_view({"call_id": "c", "disposition_tag": "<b>x</b>"})["result"] == ""


def test_inbound_takes_a_message_and_promises_nothing():
    b = P.build_inbound("Lars Holm", about="Vi har  åbent\n8-16", voice="v1", webhook="https://x/api/phone/hook/abc")
    assert b["first_sentence"] == "Hej, du taler med Lars' AI-assistent. Hvad kan jeg hjælpe med?"
    assert "Lov ikke noget" in b["prompt"] and "MitID" in b["prompt"] and "Vi har åbent 8-16" in b["prompt"]
    assert b["record"] is False and b["webhook"].endswith("/abc") and b["voice"] == "v1"
    assert P.number_path("22 33 44 55") == "/v1/inbound/%2B4522334455"


def test_call_rows_and_numbers():
    rows = P.call_rows({"calls": [{"call_id": "a", "created_at": "2026-12-24"}, {"call_id": "b", "created_at": "2026-12-25", "from": "+4511111111"}, {}]}, True)
    assert [r["id"] for r in rows] == ["b", "a"] and rows[0]["inbound"] and "transcript" not in rows[0]
    assert P.number_list({"inbound_numbers": [{"phone_number": "+4522334455"}, {}]}) == ["+4522334455"]
    assert P.hook_name("x") != P.hook_name("y") and len(P.hook_name("x")) < 100


def test_premium_numbers_are_refused_and_food_gets_a_price():
    for n in ("90 12 34 56", "+45 90123456", "0045 90 12 34 56"):
        with pytest.raises(ValueError, match="overtakserede"):
            P.e164(n)
    t = P.build_call("22334455", "Bestil to pizzaer til afhentning kl. 18", owner="René")["task"]
    assert "samlet pris" in t and "ingen aftaler, der koster penge, ud over det opgaven beskriver" in t and "Afslut høfligt" in t
