"""Notifikationer skal kunne læses af et menneske: ingen værktøjsnavne, statuskoder eller markdown."""
from app.services.beskeder import PUSH_MAX, action_text, app_url, clip, job_text, plain, result_text

TJEK = "Hej René,\n\nJeg har udført mit tjek-ind som **Personlig sekretær**:\n\n- Indbakken er gennemgået, ingen nye vigtige mails.\n- e-Boks kunne ikke nås."


def test_check_in_starts_with_the_news():
    assert result_text(TJEK) == "• Indbakken er gennemgået, ingen nye vigtige mails.\n• e-Boks kunne ikke nås."
    assert result_text("Hej René,") == "Hej René,"                 # intet andet indhold → bevares
    assert result_text("Hej med dig er en god hilsen") == "Hej med dig er en god hilsen"


def test_status_is_danish_never_a_code():
    for s in ("waiting_approval", "failed", "review_failed", "timed_out", "cancelled", "paused", "noget_nyt"):
        t = job_text(s, TJEK)
        assert "_" not in t and "#" not in t and "**" not in t and "Hej" not in t, t
    assert job_text("failed", error="Modellen svarede ikke") == "Opgaven lykkedes ikke. Modellen svarede ikke"
    assert job_text("succeeded", TJEK).startswith("• Indbakken")


def test_action_is_a_sentence_not_code():
    assert action_text("board_post", {"tekst": "Indbakke **gennemgået**", "type": "note"}) == "Skriv på tavlen: Indbakke gennemgået"
    assert action_text("ukendt_ting", {"x": {"a": 1}}) == "Ukendt ting"
    assert action_text("notify_user", None) == "Send dig en besked"


def test_plain_and_clip():
    assert plain("## Titel\n\n**Fed** og `kode` [link](https://x.dk)") == "Titel\nFed og kode link"
    assert plain("fil_navn_her og 2*3*4") == "fil_navn_her og 2*3*4"
    t = clip("ord " * 200)
    assert len(t) <= PUSH_MAX and t.endswith("ord…")
    assert clip("Første sætning er rimelig lang her. Anden fylder mere", 45) == "Første sætning er rimelig lang her."


def test_link_opens_the_right_page():
    assert app_url("/approvals") == "/jarvis/#tasks" and app_url("/automations") == "/jarvis/#routines"
    assert app_url("/#telefon") == "/jarvis/#telefon" and app_url("#dev") == "/jarvis/#dev"
    assert app_url("https://ondt.dk/x") == "/jarvis/" and app_url("") == "/jarvis/"
