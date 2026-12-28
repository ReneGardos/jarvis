"""Jobagenten: tidspunkter, helligdage, selvkontrol, afgørelse, svar, opfølgning, PDF og hele kæden med falsk AI/net."""
import asyncio
import json
import random
from datetime import date, datetime, timedelta, timezone

from app.services import jobagent as J

DK = J.DK
CV = ("Uddannet logistikassistent 2019. Fem års erfaring som lagermedarbejder hos PostNord i Aarhus med truckcertifikat B, "
      "plukning med håndscanner og oplæring af nye kolleger. Har været sikkerhedsrepræsentant.")
S = J.settings_of({"stillinger": ["lagermedarbejder"], "byer": ["Aarhus"], "cv": CV, "navn": "Mette Jensen", "email": "mette@mail.dk",
                   "tlf": "12345678", "fravalg": ["vikarbureau"]})


def dk(y, m, d, h=12, mi=0):
    return datetime(y, m, d, h, mi, tzinfo=DK)


def test_settings_and_missing():
    d = J.settings_of({})
    assert d["tidspunkt"] == "bedst" and d["opfoelgning"] and d["tilpasCv"] and not d["selvKoer"]
    assert J.missing(d) == ["stillinger", "CV", "navn", "e-mail"]
    assert J.missing(S) == []
    assert J.settings_of({"max": 99})["max"] == 30
    assert J.settings_of({"linkedin": "javascript:x"})["linkedin"] == ""


def test_holidays():
    assert J.easter(2027) == date(2027, 3, 28)
    h = J.holidays(2027)
    assert date(2027, 3, 25) in h and date(2027, 3, 26) in h and date(2027, 5, 6) in h and date(2027, 12, 24) in h
    assert date(2027, 4, 23) not in h        # store bededag er afskaffet
    assert not J.is_workday(date(2027, 1, 2))   # lørdag
    assert J.is_workday(date(2027, 1, 4))
    assert J.workdays_between(date(2027, 1, 1), date(2027, 1, 8)) == 5


def test_best_send_time_morning_window_and_weekend():
    r = random.Random(1)
    # Lørdag middag → mandag morgen mellem 7.40 og 10.05
    t = J.best_send_time(dk(2027, 1, 9, 12).astimezone(timezone.utc), rng=r).astimezone(DK)
    assert t.date() == date(2027, 1, 11) and (7, 40) <= (t.hour, t.minute) <= (10, 5)
    # Tirsdag 8.00 → i dag inden for vinduet
    t = J.best_send_time(dk(2027, 1, 12, 8, 0), rng=r).astimezone(DK)
    assert t.date() == date(2027, 1, 12) and t.hour < 10
    # Tirsdag 14.00 → onsdag morgen
    t = J.best_send_time(dk(2027, 1, 12, 14), rng=r).astimezone(DK)
    assert t.date() == date(2027, 1, 13) and t.hour < 10
    # Juleaften (fredag) → mandag 27/12
    t = J.best_send_time(dk(2027, 12, 24, 9), rng=r).astimezone(DK)
    assert t.date() == date(2027, 12, 27)


def test_best_send_time_deadline_rolling_and_spread():
    r = random.Random(2)
    # Løbende samtaler tirsdag 14.00 → i dag (før 17)
    t = J.best_send_time(dk(2027, 1, 12, 14), loebende=True, rng=r).astimezone(DK)
    assert t.date() == date(2027, 1, 12) and t.hour < 17
    # Frist i morgen → i dag
    t = J.best_send_time(dk(2027, 1, 12, 14), frist="2027-01-13", rng=r).astimezone(DK)
    assert t.date() == date(2027, 1, 12)
    # Frist overskredet → None
    assert J.best_send_time(dk(2027, 1, 12, 14), frist="2027-01-10", rng=r) is None
    # Spredning: mindst 25 min. fra en optaget plads
    first = J.best_send_time(dk(2027, 1, 12, 7, 0), rng=random.Random(3))
    second = J.best_send_time(dk(2027, 1, 12, 7, 0), taken=[first], rng=random.Random(3))
    assert abs((second - first).total_seconds()) >= 25 * 60


def test_quality_check_and_new_facts():
    facts = {"virksomhed": "Coop Aarhus", "noegleord": ["truck", "plukning", "sikkerhed", "lager", "scanner", "logistik"], "kontaktperson": "Lone Holm"}
    bad = "Til rette vedkommende\n\nJeg er en stresstærk teamplayer med 12 års erfaring. " * 3
    issues = J.quality_check(bad, facts, S, "", "job")
    txt = " ".join(issues)
    assert "for kort" in txt and "Coop" in txt and "floskler" in txt and "12" in txt and "Lone Holm" in txt
    good = ("Kære Lone Holm\n\nCoop Aarhus søger en lagermedarbejder, og jeg har fem års erfaring fra PostNords lager i Aarhus "
            "med truck, plukning med scanner og sikkerhed som sikkerhedsrepræsentant. " * 6 + "\n\nMed venlig hilsen\nMette Jensen\n12345678")
    assert J.quality_check(good, facts, S, "", "job") == []
    assert J.new_facts("Jeg har 12 års erfaring siden 2019", CV) == ["12"]


def test_decide():
    r = {"tekst": "x" * 400, "email": "job@coop.dk", "via": "email", "match": 80, "skalBruge": [], "titel": "Lager", "virksomhed": "Coop", "frist": ""}
    t = "2027-01-12"
    assert J.decide(S, r, mail_ok=True, left=1, today=t) == ("send", "")
    assert J.decide(S, {**r, "opdigtet": ["12"]}, mail_ok=True, left=1, today=t)[0] == "kraever"
    assert J.decide(S, {**r, "match": 20}, mail_ok=True, left=1, today=t)[0] == "sprunget"
    assert J.decide(S, {**r, "frist": "2027-01-01"}, mail_ok=True, left=1, today=t)[0] == "sprunget"
    assert J.decide(S, {**r, "email": ""}, mail_ok=True, left=1, today=t)[0] == "kraever"
    assert J.decide(S, r, mail_ok=False, left=1, today=t)[0] == "klar"
    assert J.decide(S, r, mail_ok=True, left=0, today=t)[0] == "planlagt_senere"


def test_replies_and_followup():
    assert J.classify_reply("Invitation til samtale", "") == "samtale"
    assert J.classify_reply("Din ansøgning", "Vi har desværre valgt en anden kandidat") == "afslag"
    assert J.classify_reply("Tak for din ansøgning", "Vi vender tilbage") == "kvittering"
    e = {"status": "sendt", "email": "job@coop.dk", "dato": "2027-01-04", "frist": ""}
    assert not J.followup_due(e, S, date(2027, 1, 8))
    assert J.followup_due(e, S, date(2027, 1, 14))
    assert not J.followup_due({**e, "opfoelgning": "x"}, S, date(2027, 1, 14))
    assert not J.followup_due({**e, "frist": "2027-01-20"}, S, date(2027, 1, 14))
    assert "Jeg sendte min ansøgning" in J.followup_body(S, {**e, "titel": "Lager"})


def test_pdf_multi_page():
    pdf = J.text_pdf("CV – Mette", "kontakt", "Linje med æøå\n" * 150, "Mette")
    import re
    n = int(re.search(rb"/Count (\d+)", pdf).group(1))
    assert pdf.startswith(b"%PDF-1.4") and n >= 2 and pdf.count(b"/Type /Page ") == n
    from pypdf import PdfReader
    import io
    txt = PdfReader(io.BytesIO(pdf)).pages[0].extract_text()
    assert "CV" in txt and "æøå" in txt


ANALYSE = {"titel": "Lagermedarbejder", "virksomhed": "Coop Aarhus", "kontaktperson": "Lone Holm", "email": "job@coop.dk",
           "ansoeg_via": "email", "frist": "2099-12-20", "loebende": False, "sprog": "da", "krav": ["truckcertifikat"],
           "noegleord": ["truck", "plukning", "lager"], "match": 88, "grund": "Truck og lager", "styrker": ["truckcertifikat B"],
           "krav_mangler": [], "skal_bruge": [], "vinkel": "Erfaren og sikker", "hjemmeside": "https://coop.dk"}
LETTER = ("Kære Lone Holm\n\nCoop Aarhus søger en lagermedarbejder. Jeg har fem års erfaring fra PostNords lager i Aarhus med "
          "truck og plukning, og som sikkerhedsrepræsentant har jeg passet på kollegerne. " * 5 + "\n\nMed venlig hilsen\nMette Jensen\n12345678")


def fake_tools(calls, letter=LETTER, cv="# Profil\nLagermedarbejder med truckcertifikat B\n# Erfaring\nPostNord, Aarhus"):
    async def llm(messages, tier, json_mode):
        sys = messages[0]["content"]
        calls.append(sys[:40])
        if "analyserer" in sys:
            return json.dumps(ANALYSE)
        if "faktatjekker" in sys:
            return json.dumps({"ansoegning": [], "cv": []})
        if "retter din egen" in sys:
            return json.dumps({"emne": "Ansøgning: Lagermedarbejder", "ansoegning": LETTER})
        return json.dumps({"emne": "Ansøgning: Lagermedarbejder – Mette Jensen", "ansoegning": letter, "cv": cv})

    async def search(q):
        return [{"url": "https://www.jobindex.dk/jobannonce/1/lager", "title": "Lagermedarbejder – Coop", "snippet": "Aarhus"},
                {"url": "https://www.jobindex.dk/jobsoegning?q=lager", "title": "liste"}]

    async def page(url, contact=False):
        if "coop.dk" in url and "jobindex" not in url:
            return {"url": "https://coop.dk/om", "title": "Om Coop", "text": "Coop er Danmarks største detailhandel. " * 10, "emails": []}
        return {"url": url, "title": "Lagermedarbejder – Coop Aarhus", "emails": ["job@coop.dk"],
                "text": "Coop Aarhus søger lagermedarbejder med truckcertifikat. Send ansøgning til job@coop.dk. Kontakt Lone Holm. " * 4}
    return J.Tools(llm, search, page)


def test_write_application_chain():
    calls = []
    page, r = asyncio.run(J.write_application(fake_tools(calls), S, {"url": "https://www.jobindex.dk/jobannonce/1/lager"}, "job",
                                              datetime(2027, 1, 12, 8, tzinfo=timezone.utc)))
    assert r["email"] == "job@coop.dk" and r["kontaktperson"] == "Lone Holm" and r["match"] == 88
    assert r["cvTekst"].startswith("# Profil") and r["noter"]["hjemmeside"] == "https://coop.dk/om"
    assert not r["opdigtet"] and r["noter"]["kvalitet"] >= 80
    assert len(calls) == 3, calls          # analyse, skriv, faktakontrol – god nok første gang → ingen omskrivning


def test_write_application_revises_and_drops_invented_cv():
    calls = []
    bad = "Hej\n\nJeg er en stresstærk teamplayer. " * 4
    page, r = asyncio.run(J.write_application(fake_tools(calls, letter=bad, cv="# Profil\n15 års erfaring"), S,
                                              {"url": "https://www.jobindex.dk/jobannonce/1/lager"}, "job", datetime(2027, 1, 12, 8, tzinfo=timezone.utc)))
    assert len(calls) == 5 and r["noter"]["rettet"] is True and r["tekst"] == LETTER
    assert r["cvTekst"] == ""                # det tilpassede CV fandt på "15 års" → originalen bruges


def test_find_and_write_schedules(monkeypatch):
    sent = []

    async def fake_send(db, uid, s, e, files, basis="standing:jobs"):
        sent.append(e)
        return {**e, "status": "sendt", "dato": "2027-01-12", "sentAt": "x"}
    monkeypatch.setattr(J, "send_one", fake_send)
    now = dk(2027, 1, 12, 14).astimezone(timezone.utc)      # tirsdag eftermiddag → planlægges til onsdag morgen
    out = asyncio.run(J.find_and_write(None, 1, {**S, "uopfordret": False}, [], antal=1, tools=fake_tools([]), now=now,
                                       mail_ok=True, auto_ok=True))
    assert len(out) == 1 and out[0]["status"] == "planlagt" and not sent
    when = datetime.fromisoformat(out[0]["sendAt"]).astimezone(DK)
    assert when.date() == date(2027, 1, 13) and when.hour < 10 and "Sendes" in out[0]["grund"]
    # Straks → sendes nu
    out = asyncio.run(J.find_and_write(None, 1, {**S, "uopfordret": False, "tidspunkt": "straks"}, [], antal=1, tools=fake_tools([]),
                                       now=now, mail_ok=True, auto_ok=True))
    assert out[0]["status"] == "sendt" and len(sent) == 1
    # Uden stående tilladelse → klar
    out = asyncio.run(J.find_and_write(None, 1, {**S, "uopfordret": False}, [], antal=1, tools=fake_tools([]), now=now,
                                       mail_ok=True, auto_ok=False))
    assert out[0]["status"] == "klar"
    # Allerede søgt → intet nyt
    out2 = asyncio.run(J.find_and_write(None, 1, {**S, "uopfordret": False}, out, antal=1, tools=fake_tools([]), now=now,
                                        mail_ok=True, auto_ok=True))
    assert out2 == []


def test_attachments_use_tailored_cv():
    a = J.attachments(S, {"titel": "Lager", "virksomhed": "Coop", "tekst": LETTER, "cvTekst": "# Profil\nTruck"}, {"cvPdf": "QUJD"})
    assert len(a) == 2 and a[1]["filename"] == "CV Mette Jensen.pdf" and a[1]["content_b64"] != "QUJD"
    a = J.attachments(S, {"titel": "Lager", "tekst": LETTER}, {"cvPdf": "QUJD", "cvName": "Mit CV.pdf"})
    assert a[1] == {"filename": "Mit CV.pdf", "mime": "application/pdf", "content_b64": "QUJD"}


def test_human_time():
    now = datetime.now(DK)
    assert J.human_time((now + timedelta(minutes=5)).isoformat()).startswith(("i dag", "i morgen"))
    assert J.human_time("x") == ""


def test_rank_candidates():
    s = {**S, "niveau": "Nyuddannet"}
    c = [{"url": "https://firma.dk/om", "title": "Om os", "snippet": "Vi laver ting"},
         {"url": "https://www.jobindex.dk/jobannonce/9/lager", "title": "Lagermedarbejder i Aarhus", "snippet": "truckcertifikat og plukning"},
         {"url": "https://www.jobindex.dk/jobannonce/8/chef", "title": "Senior lagerchef", "snippet": "Aarhus"}]
    r = J.rank_candidates(c, s)
    assert r[0]["title"] == "Lagermedarbejder i Aarhus" and r[-1]["title"] in ("Om os", "Senior lagerchef")
    assert r[0]["score"] > r[1]["score"]


def test_lessons_text():
    old = J.now_ms() - 20 * 86400000
    log = [{"status": "samtale", "type": "job", "titel": "Lager", "virksomhed": "Coop", "at": old, "noter": {"vinkel": "Sikkerhed først", "styrker": ["truck"]}},
           {"status": "afslag", "type": "job", "at": old}, {"status": "sendt", "type": "job", "at": old},
           {"status": "sendt", "type": "job", "at": J.now_ms()}]          # for ny til at tælle
    t = J.lessons_text(log)
    assert "1 af 3 gav samtale" in t and "Sikkerhed først" in t and "truck" in t
    assert J.lessons_text(log[:2]) == ""


def test_week_summary():
    now = datetime.now(timezone.utc)
    log = [{"status": "samtale", "at": J.now_ms()}, {"status": "sendt", "at": J.now_ms()}, {"status": "planlagt", "at": J.now_ms()}]
    t = J.week_summary(log, now)
    assert "2 sendt" in t and "1 samtaler" in t and "1 planlagt" in t
    assert J.week_summary([], now) == ""


def test_lessons_reach_the_prompt_and_related_titles():
    calls = []
    tools = fake_tools(calls)
    seen = {}
    orig = tools.llm

    async def spy(messages, tier, json_mode):
        if "skriver for" in messages[0]["content"]:
            seen["user"] = messages[1]["content"]
        return await orig(messages, tier, json_mode)
    tools.llm = spy
    old = J.now_ms() - 20 * 86400000
    log = [{"id": f"x{i}", "status": "samtale" if i == 0 else "afslag", "type": "job", "at": old, "virksomhed": f"F{i}", "titel": "T",
            "noter": {"vinkel": "Konkrete resultater"}} for i in range(3)]
    now = dk(2027, 1, 12, 14).astimezone(timezone.utc)
    meta = {}
    asyncio.run(J.find_and_write(None, 1, {**S, "uopfordret": False}, log, antal=1, tools=tools, now=now, mail_ok=True, auto_ok=True, meta=meta))
    assert "Konkrete resultater" in seen["user"] and meta["laering"] is True and meta["fundet"] >= 1

    async def none(q):
        return []

    async def related(messages, tier, json_mode):
        return json.dumps({"titler": ["Lagerassistent", "lagermedarbejder", "Truckfører", "Pakkeriarbejder"], "hvorfor": "Truck og lager"})
    meta = {}
    out = asyncio.run(J.find_and_write(None, 1, S, [], antal=1, tools=J.Tools(related, none, tools.page), now=now, mail_ok=True, auto_ok=True, meta=meta))
    assert out == [] and meta["forslag"] == ["Lagerassistent", "Truckfører", "Pakkeriarbejder"] and meta["fundet"] == 0


def test_follow_through_prepares_interview():
    async def llm(messages, tier, json_mode):
        if json_mode:
            return json.dumps({"tekst": "Tak for invitationen. Jeg kommer gerne. Med venlig hilsen Mette Jensen 12345678"})
        return "```markdown\n## Om Coop\nDanmarks største …\n## Sandsynlige spørgsmål\n- Fortæl om dig selv\n```"
    tools = J.Tools(llm, None, lambda url, c=False: _page_about())
    e = {"id": "a", "status": "samtale", "titel": "Lager", "virksomhed": "Coop", "svar": {"emne": "Invitation", "fra": "lone@coop.dk", "uid": "gmail1|abc"},
         "noter": {"hjemmeside": "https://coop.dk/om"}}
    out = asyncio.run(J.follow_through(None, 1, S, e, tools))
    assert out["forberedelse"].startswith("## Om Coop") and out["fulgt"] and "```" not in out["forberedelse"]


async def _page_about():
    return {"url": "https://coop.dk/om", "text": "Coop er en forbrugerejet virksomhed. " * 5, "emails": []}


def test_resolve_needs_with_profile_facts():
    s = J.settings_of({**S, "loen": "32.000 kr. pr. måned", "koerekort": "B", "start": "1. februar"})
    left, facts = J.resolve_needs(["Lønforventning", "Kørekort", "Eksamensbevis", "Hvornår kan du starte"], s)
    assert left == ["Eksamensbevis"] and facts == {"Lønforventning": "32.000 kr. pr. måned", "Kørekort": "B", "Kan starte": "1. februar"}
    left, facts = J.resolve_needs(["Lønforventning"], S)          # intet i profilen → stadig mangler
    assert left == ["Lønforventning"] and facts == {}


def test_asked_facts_reach_letter_and_unblock_decide():
    s = J.settings_of({**S, "loen": "32000 kr. pr. måned"})
    analyse = {**ANALYSE, "skal_bruge": ["Lønforventning"]}
    seen = {}
    letter = LETTER.replace("Med venlig hilsen", "Min lønforventning er 32000 kr. pr. måned.\n\nMed venlig hilsen")

    async def llm(messages, tier, json_mode):
        sys = messages[0]["content"]
        if "analyserer" in sys:
            return json.dumps(analyse)
        if "faktatjekker" in sys:
            return json.dumps({"ansoegning": [], "cv": []})
        if "skriver for" in sys:
            seen["user"] = messages[1]["content"]
        return json.dumps({"emne": "Ansøgning", "ansoegning": letter, "cv": ""})
    t = fake_tools([])
    page, r = asyncio.run(J.write_application(J.Tools(llm, t.search, t.page), s, {"url": "https://www.jobindex.dk/jobannonce/1/lager"}, "job",
                                              datetime(2027, 1, 12, 8, tzinfo=timezone.utc)))
    assert "Lønforventning: 32000 kr. pr. måned" in seen["user"]
    assert r["skalBruge"] == [] and r["opdigtet"] == [] and r["noter"]["oplyst"] == ["Lønforventning"]
    assert J.decide(s, r, mail_ok=True, left=1, today="2027-01-12")[0] == "send"


def test_meeting_time_only_when_in_the_mail():
    now = datetime(2027, 1, 12, 9, tzinfo=timezone.utc)
    sn = "Vi vil gerne invitere dig til samtale torsdag den 14. januar kl. 10.30 hos os i Aarhus"
    t = J.meeting_time("2027-01-14T10:30", sn, now)
    assert t and t.astimezone(J.DK).hour == 10 and t.astimezone(J.DK).minute == 30
    assert J.meeting_time("2027-01-14T13:00", sn, now) is None           # klokkeslættet står ikke i mailen
    assert J.meeting_time("2027-01-15T10:30", sn, now) is None           # dagen står ikke
    assert J.meeting_time("2026-01-14T10:30", sn, now) is None           # fortid
    assert J.meeting_time("", sn, now) is None
    assert J.meeting_time("2027-01-14T14:00", "samtale den 14/1 kl. 14", now)


def test_deadline_reminders():
    log = [{"id": "a", "status": "kraever", "frist": "2027-01-13"}, {"id": "b", "status": "klar", "frist": "2027-01-20"},
           {"id": "c", "status": "kraever", "frist": "2027-01-12", "paamindet": "x"}, {"id": "d", "status": "sendt", "frist": "2027-01-12"}]
    assert [e["id"] for e in J.deadline_reminders(log, date(2027, 1, 12))] == ["a"]


def test_cv_from_files():
    import io
    from docx import Document
    d = Document()
    for line in ["Mette Jensen", "mette@mail.dk · 12 34 56 78", "Erfaring", "2019-2024 Lagermedarbejder, PostNord, Aarhus", "Kørekort B"]:
        d.add_paragraph(line)
    buf = io.BytesIO()
    d.save(buf)
    text = J.cv_text_from_file("cv.docx", buf.getvalue())
    assert "PostNord" in text
    pdf = J.text_pdf("CV – Mette Jensen", "mette@mail.dk", "2019-2024 Lagermedarbejder hos PostNord i Aarhus\nTruckcertifikat B\n" * 3)
    assert "PostNord" in J.cv_text_from_file("cv.pdf", pdf)
    try:
        J.cv_text_from_file("cv.exe", b"MZ....")
        raise AssertionError("skulle afvise")
    except ValueError:
        pass
    raw = {"navn": "Mette Jensen", "email": "mette@mail.dk", "tlf": "12345678", "linkedin": "https://linkedin.com/in/opdigtet",
           "cv": "# Erfaring\n- 2019-2024 Lagermedarbejder, PostNord, Aarhus 010190-1234", "stillinger": ["Lagermedarbejder", "Truckfører"],
           "niveau": "Erfaren", "koerekort": "B"}
    n = J.normalize_cv(raw, text + "\n010190-1234")
    assert n["email"] == "mette@mail.dk" and n["tlf"] == "12345678" and n["linkedin"] == "" and "010190-1234" not in n["cv"]
    assert n["stillinger"] == ["Lagermedarbejder", "Truckfører"] and n["koerekort"] == "B"
    assert J.normalize_cv({"email": "fake@x.dk", "tlf": "99999999"}, text)["email"] == ""


# ---------------------------------------------------------------- runde 5: aldrig to gange, aldrig uden belæg
def test_receipts_are_not_interviews():
    c = J.classify_reply
    assert c("Tak for din ansøgning", "Vi har modtaget din ansøgning. Vi indkalder løbende til samtaler.") == "kvittering"
    assert c("Autosvar", "Tak for din ansøgning. Hvis vi inviterer dig til samtale, hører du fra os. Vi kan desværre ikke svare alle.") == "kvittering"
    assert c("Tak for din ansøgning", "Vi vil gerne invitere dig til samtale torsdag kl. 10.") == "samtale"
    assert c("Spørgsmål", "Vi er meget imødekommende. Har du kørekort?") == "svar"
    assert c("Re: ansøgning", "Vi er desværre gået videre med andre kandidater") == "afslag"
    assert c("Your application", "We have received your application.") == "kvittering"


def test_match_replies_one_mail_one_application():
    now = datetime(2027, 1, 20, 12, tzinfo=timezone.utc)
    a = {"id": "a", "titel": "Lagermedarbejder", "email": "job@coop.dk", "sentAt": "2027-01-10T08:00:00+00:00", "status": "sendt"}
    b = {"id": "b", "titel": "Chauffør", "email": "job@coop.dk", "sentAt": "2027-01-12T08:00:00+00:00", "status": "sendt"}
    m = lambda subj, d, sn="": {"from": "hr@coop.dk", "subject": subj, "snippet": sn, "date": d, "source": "main", "uid": "1"}  # noqa: E731
    out = J.match_replies([a, b], [m("Lagermedarbejder: invitation til samtale", "2027-01-15T08:00:00+00:00")], now)
    assert [(x["id"], x["status"]) for x in out] == [("a", "samtale")]
    out = J.match_replies([a], [m("Kvittering", "2027-01-10T09:00:00+00:00", "Vi har modtaget din ansøgning")], now)
    assert out[0]["status"] == "sendt" and out[0]["kvittering"]
    assert "hvor langt" in J.followup_body(S, {**a, **out[0], "dato": "2027-01-10"})
    assert J.match_replies([a], [m("Gammel mail", "2027-01-01T09:00:00+00:00"), m("Uden dato", "")], now) == []


def test_unsupported_years_ignores_the_postings_own_demand():
    assert J.unsupported_years("Jeg har 8 års erfaring med lager.", CV) == ["8 år"]
    assert J.unsupported_years("Jeg har otte års erfaring.", CV) == ["8 år"]
    assert J.unsupported_years("Jeg har fem års erfaring. Virksomheden har 50 års erfaring.", CV) == []
    assert J.unsupported_years("Jeg har 5 års erfaring.", "2019-2024 Lagermedarbejder, PostNord") == []


def chain(checks, letter=LETTER):
    base, seq = fake_tools([], letter=letter), list(checks)

    async def llm(messages, tier, json_mode):
        if "faktatjekker" in messages[0]["content"]:
            c = seq.pop(0)
            if c is None:
                raise RuntimeError("AI nede")
            return json.dumps(c)
        return await base.llm(messages, tier, json_mode)
    return asyncio.run(J.write_application(J.Tools(llm, base.search, base.page), S, {"url": "https://www.jobindex.dk/jobannonce/1/lager"},
                                           "job", datetime(2027, 1, 12, 8, tzinfo=timezone.utc)))[1]


def test_fact_check_gates_automatic_sending():
    go = lambda r: J.decide(S, r, mail_ok=True, left=1, today="2027-01-12")[0]  # noqa: E731
    ok, bad = {"ansoegning": [], "cv": []}, {"ansoegning": ["har været teamleder"], "cv": []}
    assert go(chain([ok])) == "send"
    r = chain([bad, ok])                                         # rettet og kontrolleret igen
    assert r["noter"]["rettet"] and go(r) == "send"
    r = chain([bad, bad])                                        # stadig uden belæg → brugeren
    assert go(r) == "kraever" and "teamleder" in J.decide(S, r, mail_ok=True, left=1, today="2027-01-12")[1]
    r = chain([None])                                            # kontrollen svarede ikke → aldrig automatisk, og originalt CV
    assert r["uverificeret"] and r["cvTekst"] == "" and go(r) == "klar"
    assert chain([{"ansoegning": [], "cv": ["Truckmekaniker"]}])["cvTekst"] == ""


def test_bad_match_costs_one_call_and_is_not_retried_daily():
    calls = []
    s = {**S, "minMatch": 95, "uopfordret": False}
    out = asyncio.run(J.find_and_write(None, 1, s, [], antal=1, tools=fake_tools(calls), now=dk(2027, 1, 12, 9), mail_ok=True, auto_ok=True))
    assert len(calls) == 1 and out[0]["status"] == "sprunget" and "88/100" in out[0]["grund"]
    src = [{"url": out[0]["url"], "title": "Lager"}]
    assert J.candidates(src, S, out) == [] and len(J.candidates(src, S, [{**out[0], "at": J.now_ms() - 40 * 86400000}])) == 1
    fail = {"id": "f", "status": "kraever", "url": out[0]["url"], "tekst": ""}
    assert len(J.candidates(src, S, [fail])) == 1                # AI'en svarede ikke → må prøves igen
    data, _ = J.merge_log([fail], [{"id": "n", "url": out[0]["url"], "status": "planlagt", "tekst": "x"}], 1)
    assert [x["id"] for x in data] == ["n"]


def test_portal_address_and_bad_deadline():
    r = {"tekst": "x" * 400, "email": "support@jobindex.dk", "via": "email", "match": 80, "skalBruge": []}
    assert J.decide(S, r, mail_ok=True, left=1, today="2027-01-12")[0] == "kraever"
    assert J.normalize_facts({"frist": "2027-02-31"}, {"text": ""})["frist"] == ""


def test_user_wins_when_they_changed_it_meanwhile():
    stopped = {"id": "a", "status": "klar", "updatedAt": 200, "grund": "Stoppet af dig"}
    assert J.merge_entry(stopped, {"id": "a", "status": "planlagt", "updatedAt": 100, "forberedelse": "x"}) == {**stopped, "forberedelse": "x"}


def test_too_late_today():
    e = {"frist": ""}
    assert not J.too_late_today(S, e, dk(2027, 1, 12, 9)) and J.too_late_today(S, e, dk(2027, 1, 12, 21)) and J.too_late_today(S, e, dk(2027, 1, 10, 9))
    assert not J.too_late_today(S, {"frist": "2027-01-12"}, dk(2027, 1, 12, 21))


class FakeDb:
    async def rollback(self):
        pass


def beat(monkeypatch, log, s, now, *, send=None, state=None, tools=None, times=1):
    """Kør hele hjerteslaget mod en log i hukommelsen."""
    box, st, sent = {"log": [dict(x) for x in log]}, {"svar_tjek": now.isoformat(), **(state or {})}, []

    class D:
        rev = 1

        @property
        def data(self):
            return box["log"]

    async def locked(db):
        return D()

    async def store(db, d, data):
        box["log"] = json.loads(json.dumps(data))

    async def agent_state(db, uid, change=None):
        if change:
            change(st)
        return dict(st)

    async def load(db, *n):
        return {"jobsoeg": [{"id": "jobsoeg", **s}], "ansog": box["log"]}

    async def yes(db, uid):
        return True

    async def nothing(*a, **k):
        return None

    async def fake_send(db, uid, s_, e, files, basis="standing:jobs"):
        assert next(x for x in box["log"] if x["id"] == e["id"])["status"] == "sender", "skal være gemt som reserveret, før mailen går"
        sent.append(e["id"])
        if send:
            raise send
        return {**e, "status": "sendt", "dato": J.dk_date(now), "sentAt": now.isoformat(), "sendAt": ""}
    for k, v in {"_locked_log": locked, "_store": store, "agent_state": agent_state, "load": load, "_auto_ok": yes, "_mail_ok": yes,
                 "_push": nothing, "send_one": fake_send}.items():
        monkeypatch.setattr(J, k, v)
    for i in range(times):
        asyncio.run(J._beat(FakeDb(), 1, now + timedelta(minutes=30 * i), 60, tools))
    return box["log"], sent, st


PLAN = {"id": "p", "status": "planlagt", "email": "job@coop.dk", "titel": "Lager", "tekst": "x" * 300, "sendAt": "2027-01-12T07:00:00+00:00"}


def test_beat_sends_once_and_never_after_an_unsure_failure(monkeypatch):
    now = dk(2027, 1, 12, 9)
    log, sent, _ = beat(monkeypatch, [PLAN], S, now, times=2)
    assert sent == ["p"] and log[0]["status"] == "sendt"
    log, sent, _ = beat(monkeypatch, [PLAN], S, now, send=TimeoutError("net"), times=2)
    assert sent == ["p"] and log[0]["status"] == "kraever" and "Sendt-mappen" in log[0]["grund"]
    old = (now - timedelta(minutes=20)).isoformat()                # serveren stoppede midt i afsendelsen
    log, sent, _ = beat(monkeypatch, [{**PLAN, "status": "sender", "claimedAt": old}], S, now)
    assert sent == [] and log[0]["status"] == "kraever"
    log, sent, _ = beat(monkeypatch, [PLAN], {**S, "auto": False}, now)
    assert sent == [] and log[0]["status"] == "klar"
    log, sent, _ = beat(monkeypatch, [PLAN], S, dk(2027, 1, 12, 22))    # morgenen blev misset → næste morgen
    assert sent == [] and log[0]["status"] == "planlagt" and log[0]["sendAt"] > "2027-01-13"


def test_beat_works_through_the_queue(monkeypatch):
    s = {**S, "selvKoer": True, "uopfordret": False}
    log, sent, st = beat(monkeypatch, [], s, dk(2027, 1, 12, 7), tools=fake_tools([]), times=3)
    assert st["dag"]["lavet"] == 1 and st["dag"]["koe"] == [] and len(log) == 1 and log[0]["status"] in ("planlagt", "sendt")

    async def dead(q):
        return []
    t = fake_tools([])
    _, _, st = beat(monkeypatch, [], s, dk(2027, 1, 12, 7), tools=J.Tools(t.llm, dead, t.page), times=5)
    assert st["dag"]["forsoeg"] == 3 and st["dag"]["koe"] is None
