from datetime import datetime, timezone

from app.services import mail_triage as T

NOW = datetime(2026, 12, 27, 9, 0, tzinfo=timezone.utc)


def m(uid, frm, subject, snippet="", name="", unread=True, date="2026-12-27T07:00:00+00:00"):
    return {"source": "g1", "uid": uid, "from": frm, "from_name": name, "subject": subject, "snippet": snippet,
            "date": date, "unread": unread, "account": "rene@gmail.com"}


INBOX = [
    m("1", "notifications@github.com", "[ReneGardos/jarvis] Run failed: Tests - main"),
    m("2", "ole@firma.dk", "Tilbud på tag", "Hej René, kan du give en pris inden fredag?", "Ole Hansen"),
    m("3", "faktura@el-selskab.dk", "Din faktura for december", "Beløb 1.250,00 kr. Forfaldsdato 30.12.2026"),
    m("4", "nyhed@shop.dk", "Ugens tilbud til dig", "Afmeld nyhedsbrev"),
    m("5", "lone@byg.dk", "Re: Møde om tilbygning", "Passer det onsdag kl. 10?", "Lone"),
    m("6", "no-reply@accounts.google.com", "Sikkerhedsadvarsel: nyt log ind", "Nyt log ind på din konto"),
    m("7", "rene@gmail.com", "Kan du sende papirerne?", "Til mig selv"),
    m("8", "inkasso@firma.dk", "Rykker: faktura 4411", "Betalingsfrist overskredet. 3.400 kr."),
]


def test_finds_what_needs_rene_and_sorts_noise_away():
    b = T.triage(INBOX, NOW, known={"ole@firma.dk": "Ole (kunde)"}, me={"rene@gmail.com"})
    by = {i["uid"]: i for i in b["items"]}
    assert by["g1|1"]["cat"] == "auto" and not by["g1|1"]["important"]
    assert by["g1|4"]["cat"] == "nyhedsbrev" and not by["g1|4"]["important"]
    assert by["g1|2"]["cat"] == "svar" and by["g1|2"]["important"] and by["g1|2"]["reasons"][0] == "Fra Ole (kunde)"
    assert by["g1|2"]["action"]["kind"] == "reply"
    assert by["g1|3"]["cat"] == "regning" and by["g1|3"]["amount"] == 1250 and by["g1|3"]["due"] == "2026-12-30"
    assert any("Frist om" in r for r in by["g1|3"]["reasons"])
    assert by["g1|8"]["cat"] == "regning" and by["g1|8"]["rank"] > by["g1|3"]["rank"]   # rykker > almindelig regning
    assert by["g1|5"]["cat"] in ("møde", "svar") and by["g1|5"]["important"]
    assert by["g1|6"]["cat"] == "sikkerhed" and by["g1|6"]["important"]
    assert not by["g1|7"]["important"]                                                    # min egen mail
    assert b["important"][0]["score"] >= b["important"][-1]["score"]
    assert b["noise"] == 2 and "venter på dit svar" in b["headline"] and "regning" in b["headline"]


def test_old_security_codes_and_old_mail_drop():
    old = m("9", "no-reply@mitid.dk", "Din engangskode", date="2026-12-01T07:00:00+00:00")
    assert not T.classify(old, NOW)["important"]


def test_due_date_without_year_rolls_into_next_year():
    assert T.due_of("forfald 5/1", NOW) == "2027-01-05"
    assert T.amount_of("I alt DKK 2.499,50") == 2499.5


def test_ai_lines_land_on_the_right_mail_and_unknown_ids_are_ignored():
    b = T.triage(INBOX, NOW)
    T.merge_ai(b, {"overblik": "Ole venter på en pris.", "mails": [{"id": "g1|2", "kort": "Vil have pris på tag", "udkast": "Hej Ole …"},
                                                                    {"id": "ukendt", "kort": "x"}]})
    i = next(x for x in b["items"] if x["uid"] == "g1|2")
    assert i["ai"] == "Vil have pris på tag" and i["draft"] == "Hej Ole …" and b["overview"] == "Ole venter på en pris."
    assert T.merge_ai(b, None) is b
    assert "<mails>" in T.ai_prompt(b["important"][:2])[1]["content"]


def test_push_only_new_really_important_unread_mail_once():
    b = T.triage(INBOX, NOW, known={"ole@firma.dk": "Ole"}, me={"rene@gmail.com"})
    first = T.mail_alerts(b, set(), NOW)
    assert first and len(first) <= 3 and all(a["url"] == "/jarvis/#mail" for a in first)
    assert "g1|1" not in {a["key"] for a in first} and "g1|4" not in {a["key"] for a in first}
    assert T.mail_alerts(b, {a["key"] for a in first} | {i["uid"] for i in b["items"]}, NOW) == []


def test_known_contacts_from_app_data():
    assert T.known_contacts([{"navn": "Ole", "email": "OLE@firma.dk "}], [{"name": "Lone", "mail": "lone@byg.dk"}, {"navn": "x"}]) == \
        {"ole@firma.dk": "Ole", "lone@byg.dk": "Lone"}
