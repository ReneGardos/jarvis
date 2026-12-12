"""3.3: personlig mail – parsing, svar-headere, sikkerhed og API (med simuleret mailserver)."""
import email
import os

import pytest

from app.services import devices as dv
from app.services import mail as M

RAW = (b"From: =?utf-8?q?Lone_J=C3=B8rgensen?= <lone@example.dk>\r\nTo: rene@example.dk\r\n"
       b"Subject: =?utf-8?q?Tilbud_p=C3=A5_tag?=\r\nDate: Thu, 03 Dec 2026 09:15:00 +0100\r\n"
       b"Message-ID: <abc@example.dk>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=b\r\n\r\n"
       b"--b\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hej Ren\xc3\xa9</p><p>Kan I komme <b>tirsdag</b>?</p>"
       b"<p>Den 2. dec. 2026 skrev Ren\xc3\xa9:</p><blockquote>gammelt</blockquote>\r\n--b--\r\n")


def test_parse_mail_prefers_text_and_strips_quotes():
    msg = email.message_from_bytes(RAW)
    d = M.full(msg, "42")
    assert d["from"] == "lone@example.dk" and d["from_name"] == "Lone Jørgensen"
    assert d["subject"] == "Tilbud på tag" and d["date"].startswith("2026-12-03")
    assert "tirsdag" in d["text"] and "gammelt" not in d["message"]
    assert d["message_id"] == "<abc@example.dk>" and d["uid"] == "42"


def test_reply_message_threads_and_blocks_header_injection():
    m = M.build_message(sender="rene@example.dk", display_name="René", to=["lone@example.dk"],
                        subject=M.reply_subject("Tilbud på tag"), text="Ja, tirsdag kl. 10 passer.",
                        in_reply_to="<abc@example.dk>", references="<x@y>")
    assert m["Subject"] == "Sv: Tilbud på tag" and m["In-Reply-To"] == "<abc@example.dk>"
    assert m["References"] == "<x@y> <abc@example.dk>"
    assert M.reply_subject("Re: hej") == "Re: hej" and M.reply_subject("SV: x") == "SV: x"
    with pytest.raises(M.MailError):
        M.build_message(sender="a@b.dk", display_name="", to=["x@y.dk\r\nBcc: alle@z.dk"], subject="s", text="t")
    with pytest.raises(M.MailError):
        M.build_message(sender="a@b.dk", display_name="", to=["ikke-en-adresse"], subject="s", text="t")


def test_attachments_are_checked():
    import base64
    pdf = base64.b64encode(b"%PDF-1.4 test").decode()
    m = M.build_message(sender="a@b.dk", display_name="", to=["c@d.dk"], subject="Faktura 1001", text="Hej",
                        attachments=[{"filename": "faktura-1001.pdf", "mime": "application/pdf", "content_b64": pdf}])
    parts = [p for p in m.iter_attachments()]
    assert parts[0].get_filename() == "faktura-1001.pdf" and parts[0].get_content() == b"%PDF-1.4 test"
    with pytest.raises(M.MailError):
        M.build_message(sender="a@b.dk", display_name="", to=["c@d.dk"], subject="s", text="t",
                        attachments=[{"filename": "virus.exe", "mime": "application/x-msdownload", "content_b64": pdf}])
    with pytest.raises(M.MailError):
        M.build_message(sender="a@b.dk", display_name="", to=["c@d.dk"], subject="s", text="t",
                        attachments=[{"filename": "x.pdf", "mime": "application/pdf", "content_b64": "ikke base64!!"}])
    n = M.build_message(sender="a@b.dk", display_name="", to=["c@d.dk"], subject="s", text="t",
                        attachments=[{"filename": "../../etc/passwd.pdf", "mime": "application/pdf", "content_b64": pdf}])
    assert "/" not in next(n.iter_attachments()).get_filename()


def test_hosts_must_be_public():
    with pytest.raises(M.MailError):
        M.check_host("localhost")
    with pytest.raises(M.MailError):
        M.check_host("127.0.0.1")
    with pytest.raises(M.MailError):
        M.check_host("bad host!")
    t = M.html_to_text("<style>.x{}</style><p>A&amp;B</p><br>C")
    assert "A&B" in t and "C" in t and ".x" not in t


def test_home_assistant_actions_are_validated():
    assert dv.validate("ha_service", {"domain": "light", "service": "turn_on", "entity_id": "light.stue"})["domain"] == "light"
    with pytest.raises(ValueError):
        dv.validate("ha_service", {"domain": "shell_command", "service": "x"})
    with pytest.raises(ValueError):
        dv.validate("ha_service", {"domain": "light", "service": "turn_on;rm"})
    assert dv.ACTIONS["ha_states"].risk == 0 and dv.ACTIONS["ha_service"].risk == 3
    # sikkerhed i hjemmet: alarm FRA og lås OP afvises allerede på serveren
    for d, svc in (("alarm_control_panel", "alarm_disarm"), ("lock", "unlock"), ("lock", "open")):
        with pytest.raises(ValueError, match="aldrig"):
            dv.validate("ha_service", {"domain": d, "service": svc, "entity_id": "x.y"})
    assert dv.validate("ha_service", {"domain": "alarm_control_panel", "service": "alarm_arm_away"})["service"] == "alarm_arm_away"
    assert dv.ACTIONS["ha_overview"].risk == 0 and dv.ACTIONS["ha_camera"].risk == 0
    assert dv.validate("ha_camera", {"name": "hoveddør"}) == {"name": "hoveddør"}


# ------------------------------------------------------------------ HTTP
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Resten kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from test_tenant_api import client, run, users  # noqa: E402,F401


@pytest.fixture()
def fakemail(monkeypatch):
    state = {"sent": [], "logins": []}

    async def test_login(cfg):
        state["logins"].append(cfg["password"])
        if cfg["password"] != "abcdefghijklmnop":
            raise M.MailError("Login afvist – tjek mailadresse og app-adgangskode")

    async def inbox(cfg, limit=20, unread_only=False, query=""):
        return [M.summary(email.message_from_bytes(RAW), "42", "")]

    async def read(cfg, uid):
        return M.full(email.message_from_bytes(RAW), uid)

    async def send(cfg, msg):
        state["sent"].append(msg)

    async def save_draft(cfg, msg):
        state.setdefault("drafts", []).append(msg)
        return "Drafts"
    monkeypatch.setattr(M, "save_draft", save_draft)
    monkeypatch.setattr(M, "test_login", test_login)
    monkeypatch.setattr(M, "inbox", inbox)
    monkeypatch.setattr(M, "read", read)
    monkeypatch.setattr(M, "send", send)
    monkeypatch.setattr(M, "check_host", lambda h: h)
    return state


def test_mail_account_inbox_and_confirmed_send(users, fakemail):  # noqa: F811
    _, a, b = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/mail/account", headers=a)).json() == {"connected": False}
            bad = await c.put("/api/mail/account", json={"email": "rene@example.dk", "password": "forkert1", "provider": "gmail"},
                              headers=a)
            assert bad.status_code == 400 and "afvist" in bad.json()["detail"]
            assert (await c.get("/api/mail/account", headers=a)).json() == {"connected": False}   # intet gemt
            ok = await c.put("/api/mail/account", json={"email": "rene@example.dk", "password": "abcd efgh ijkl mnop",
                                                        "provider": "gmail", "display_name": "René"}, headers=a)
            assert ok.status_code == 200 and ok.json()["imap_host"] == "imap.gmail.com"
            assert "password" not in str(ok.json()).lower()
            assert (await c.get("/api/mail/account", headers=b)).json() == {"connected": False}
            assert (await c.get("/api/mail/inbox", headers=b)).status_code == 404
            box = (await c.get("/api/mail/inbox", headers=a)).json()
            assert box[0]["subject"] == "Tilbud på tag"
            msg = (await c.get("/api/mail/message/42", headers=a)).json()
            assert "tirsdag" in msg["message"]
            assert (await c.post("/api/mail/send", json={"to": ["lone@example.dk"], "text": "Ja"}, headers=a)).status_code == 400
            r = await c.post("/api/mail/send", json={"to": ["lone@example.dk"], "text": "Ja, tirsdag passer.",
                                                     "reply_to_uid": "42", "confirm": True}, headers=a)
            assert r.status_code == 200 and r.json()["subject"] == "Sv: Tilbud på tag"
            sent = fakemail["sent"][-1]
            assert sent["In-Reply-To"] == "<abc@example.dk>" and "René" in sent["From"]
            assert (await c.delete("/api/mail/account", headers=a)).status_code == 200
            assert (await c.get("/api/mail/account", headers=a)).json() == {"connected": False}
    run(scenario())


def test_central_service_cc_bcc_drafts_and_standing_permission(users, fakemail):  # noqa: F811
    """Den fælles mailtjeneste over HTTP: CC/BCC, dubletter, ugyldige adresser, kladder, afsenderkonti og jobsøgningens
    stående tilladelse (kan ikke bruges, før brugeren slår den til – og har et dagsloft)."""
    _, a, b = users

    async def scenario():
        async with client() as c:
            await c.put("/api/mail/account", json={"email": "rene@example.dk", "password": "abcdefghijklmnop", "provider": "gmail"}, headers=a)
            acc = (await c.get("/api/mail/accounts", headers=a)).json()
            assert acc[0]["id"] == "main" and acc[0]["can_send"] and acc[0]["default"]
            r = await c.post("/api/mail/send", json={"to": ["Lone <lone@example.dk>", "lone@EXAMPLE.dk"], "cc": ["ole@example.dk"],
                                                     "bcc": ["lone@example.dk", "kim@example.dk"], "subject": "Tilbud", "text": "Hej", "confirm": True}, headers=a)
            assert r.status_code == 200 and r.json()["status"] == "sent" and r.json()["duplicates"] == ["lone@example.dk", "lone@example.dk"], r.text
            m = fakemail["sent"][-1]
            assert m["To"] == "lone@example.dk" and m["Cc"] == "ole@example.dk" and m["Bcc"] == "kim@example.dk"
            bad = await c.post("/api/mail/send", json={"to": ["lone@example"], "text": "Hej", "confirm": True}, headers=a)
            assert bad.status_code == 400 and "Ugyldig mailadresse" in bad.json()["detail"]
            chk = (await c.post("/api/mail/check", json={"to": ["x@y.dk", "nej"]}, headers=a)).json()
            assert chk["ok"] is False and "nej" in chk["error"]
            # kladde: ingen godkendelse, lægges i kladdemappen
            n = len(fakemail["sent"])
            d = await c.post("/api/mail/draft", json={"to": ["lone@example.dk"], "text": "Udkast"}, headers=a)
            assert d.status_code == 200 and d.json()["status"] == "draft" and len(fakemail["sent"]) == n and fakemail["drafts"]
            # appen kan ikke påberåbe sig agenternes eller godkendelsernes begrundelser
            for basis in ("approval:1", "standing:agent_known_contacts", "agent"):
                r = await c.post("/api/mail/send", json={"to": ["lone@example.dk"], "text": "x", "basis": basis}, headers=a)
                assert r.status_code == 403, (basis, r.text)
            # jobsøgningens automatiske afsendelse: afvist indtil brugeren slår den til, derefter med dagsloft
            job = {"to": ["job@firma.dk"], "subject": "Ansøgning", "text": "Ansøgning", "basis": "standing:jobs"}
            assert (await c.post("/api/mail/send", json=job, headers=a)).status_code == 403
            p = await c.put("/api/mail/permissions", json={"scope": "jobs", "enabled": True, "daily_max": 2}, headers=a)
            assert p.status_code == 200 and p.json()["enabled"] is True
            assert (await c.put("/api/mail/permissions", json={"scope": "agent_known_contacts", "enabled": True}, headers=a)).status_code == 403
            perms = (await c.get("/api/mail/permissions", headers=a)).json()
            assert perms["actions"]["send"] == "approve" and perms["standing"]["jobs"]["enabled"] is True
            assert (await c.post("/api/mail/send", json=job, headers=a)).status_code == 200
            assert (await c.post("/api/mail/send", json=job, headers=a)).status_code == 200
            cap = await c.post("/api/mail/send", json=job, headers=a)
            assert cap.status_code == 403 and "maksimum" in cap.json()["detail"]
            # andre brugere påvirkes ikke
            assert (await c.post("/api/mail/send", json=job, headers=b)).status_code in (403, 404)
            assert (await c.get("/api/mail/permissions", headers=b)).json()["standing"]["jobs"]["enabled"] is False
    run(scenario())


def test_auto_reply_only_known_contacts_only_replies(users, fakemail):  # noqa: F811
    """'Jarvis svarer': kun når brugeren har slået det til, kun som svar på en mail og kun til kendte kontakter."""
    _, a, _ = users

    async def scenario():
        async with client() as c:
            await c.put("/api/mail/account", json={"email": "rene@example.dk", "password": "abcdefghijklmnop", "provider": "gmail"}, headers=a)
            reply = {"to": ["lone@example.dk"], "text": "Ja, torsdag passer.", "reply_to_uid": "42", "basis": "standing:auto_reply"}
            r = await c.post("/api/mail/send", json=reply, headers=a)
            assert r.status_code == 403 and "Automatiske svar" in r.json()["detail"], r.text
            assert (await c.put("/api/mail/permissions", json={"scope": "auto_reply", "enabled": True, "daily_max": 5}, headers=a)).status_code == 200
            r = await c.post("/api/mail/send", json=reply, headers=a)                       # lone er ikke kendt endnu
            assert r.status_code == 403 and "Ukendt modtager" in r.json()["detail"], r.text
            await c.put("/api/company/settings", json={"trusted": ["lone@example.dk"]}, headers=a)
            n = len(fakemail["sent"])
            r = await c.post("/api/mail/send", json=reply, headers=a)
            assert r.status_code == 200 and len(fakemail["sent"]) == n + 1, r.text
            # ikke et svar → afvist; ukendt i CC → afvist
            assert (await c.post("/api/mail/send", json={**reply, "reply_to_uid": ""}, headers=a)).status_code == 403
            assert (await c.post("/api/mail/send", json={**reply, "cc": ["fremmed@x.dk"]}, headers=a)).status_code == 403
            perms = (await c.get("/api/mail/permissions", headers=a)).json()
            assert perms["standing"]["auto_reply"]["enabled"] is True and perms["standing"]["jobs"]["enabled"] is False
    run(scenario())


def _pdf(text: str) -> bytes:
    """Mindste gyldige PDF med én linje tekst (til test af bilag)."""
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out)); out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
    x = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
    return out + f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF".encode()


def test_attachment_texts_reads_pdf_bills():
    from email.message import EmailMessage
    from app.services import mail as M
    m = EmailMessage(); m["Subject"] = "Din opkraevning"; m.set_content("Se vedhaeftede")
    m.add_attachment(_pdf("Husforsikring 1.450,00 kr pr. kvartal"), maintype="application", subtype="pdf", filename="police.pdf")
    m.add_attachment(b"\x89PNG", maintype="image", subtype="png", filename="logo.png")
    got = M.attachment_texts(m)
    assert [b["navn"] for b in got] == ["police.pdf"] and "1.450,00" in got[0]["tekst"]
    d = M.full(m, "7", bilag=True)
    assert d["bilag"][0]["navn"] == "police.pdf" and "bilag" not in M.full(m, "7")
