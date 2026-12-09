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
