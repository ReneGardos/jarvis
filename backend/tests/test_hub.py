"""Personlig hub: normalisering og fletning af mail og kalender fra flere konti (ingen netværk)."""
from datetime import datetime, timezone

from app.services import hub as H


def test_mcp_json_prefers_structured_then_text():
    assert H.mcp_json({"structuredContent": {"threads": []}}) == {"threads": []}
    assert H.mcp_json({"content": [{"type": "text", "text": '{"events": [1]}'}]}) == {"events": [1]}
    assert H.mcp_json({"content": [{"type": "text", "text": "ikke json"}]}) == {}
    assert H.mcp_json({"content": [{"type": "text", "text": "[{\"id\": 1}]"}]}) == {"items": [{"id": 1}]}


def test_gmail_threads_normalized():
    data = {"threads": [
        {"id": "t1", "subject": "Tilbud", "snippet": "Hej  René\nher er", "messageCount": 2, "viewUrl": "https://mail.google.com/x",
         "messages": [{"id": "m1", "sender": "Ole <ole@x.dk>", "date": "2026-12-07T10:00:00Z", "labelIds": ["INBOX"]},
                      {"id": "m2", "sender": "Kunde A/S <kunde@y.dk>", "date": "2026-12-07T12:00:00Z", "labelIds": ["INBOX", "UNREAD"]}]},
        {"id": "t2", "messages": [{"sender": {"displayName": "Bank", "email": "bank@b.dk"}, "date": 1765000000000}]},
        {"foo": "ingen id"}]}
    r = H.gmail_threads(data, "rene@gmail.com", "gmail-1")
    assert [x["uid"] for x in r] == ["t1", "t2"]
    a = r[0]
    assert a["from"] == "kunde@y.dk" and a["from_name"] == "Kunde A/S" and a["unread"] is True and a["snippet"] == "Hej René her er"
    assert a["account"] == "rene@gmail.com" and a["source"] == "gmail-1" and a["count"] == 2 and a["date"].startswith("2026-12-07T12:00")
    assert r[1]["from"] == "bank@b.dk" and r[1]["unread"] is False and r[1]["date"].startswith("2025-12-")
    assert H.gmail_threads({}, "a", "s") == []


def test_gcal_events_normalized_and_cancelled_skipped():
    data = {"events": [
        {"id": "e1", "summary": "Møde", "start": {"dateTime": "2026-12-08T09:00:00+01:00"}, "end": {"dateTime": "2026-12-08T10:00:00+01:00"}, "location": "Vejle"},
        {"id": "e2", "summary": "Ferie", "start": {"date": "2026-12-09"}, "end": {"date": "2026-12-10"}},
        {"id": "e3", "summary": "Aflyst", "status": "cancelled", "start": {"dateTime": "2026-12-08T11:00:00+01:00"}}]}
    r = H.gcal_events(data, "rene@gmail.com", "gcal-1")
    assert [e["id"] for e in r] == ["e1", "e2"]
    assert r[0]["all_day"] is False and r[0]["location"] == "Vejle" and r[0]["start"].startswith("2026-12-08T09:00")
    assert r[1]["all_day"] is True and r[1]["start"] == "2026-12-09"


def test_merge_mail_newest_first_no_duplicates():
    a = [{"uid": "1", "source": "main", "date": "2026-12-07T08:00:00+00:00", "message_id": "<x@y>"},
         {"uid": "2", "source": "main", "date": "2026-12-07T10:00:00+00:00"}]
    b = [{"uid": "9", "source": "gmail-1", "date": "2026-12-07T09:00:00+00:00"},
         {"uid": "7", "source": "imap-1", "date": "2026-12-07T08:00:00+00:00", "message_id": "<x@y>"}]   # samme mail i to konti
    r = H.merge_mail([a, b])
    assert [x["uid"] for x in r] == ["2", "9", "1"]
    assert len(H.merge_mail([a, b], limit=1)) == 1


def test_merge_events_sorted_and_deduped():
    a = [{"title": "Møde", "start": "2026-12-08T09:00:00+01:00"}, {"title": "Frokost", "start": "2026-12-08T12:00:00+01:00"}]
    b = [{"title": "møde ", "start": "2026-12-08T09:00:00+01:00"}, {"title": "Tidligt", "start": "2026-12-08T07:00:00+01:00"}]
    assert [e["title"] for e in H.merge_events([a, b])] == ["Tidligt", "Møde", "Frokost"]


def test_gmail_query_and_window():
    assert H.gmail_query(True, 'faktura") OR (x') == "in:inbox is:unread faktura   OR  x"
    assert H.gmail_query(False, "") == "in:inbox"
    s, e, tz = H.local_window(datetime(2026, 12, 7, 23, 0, tzinfo=timezone.utc), 2)
    assert (s, e, tz) == ("2026-12-08T00:00:00", "2026-12-10T00:00:00", "Europe/Copenhagen")


def test_iso_handles_many_formats():
    assert H._iso("Mon, 07 Dec 2026 10:00:00 +0100").startswith("2026-12-07T10:00:00+01:00")
    assert H._iso("1765000000") and H._iso(None) is None and H._iso("vrøvl") is None


def test_gmail_thread_and_recipients_for_the_mail_client():
    from app.services import hub as H
    msgs = [{"id": "m1", "sender": "René <rene@gmail.com>", "date": "2026-12-11T08:00:00Z", "to": "Lone <lone@byg.dk>", "plaintextBody": "Her er tilbuddet"},
            {"id": "m2", "sender": "Lone <lone@byg.dk>", "date": "2026-12-12T08:00:00Z", "toRecipients": ["rene@gmail.com", {"email": "ole@byg.dk"}],
             "cc": "kim@byg.dk", "plaintextBody": "Kan I torsdag?"}, "skrald"]
    t = H.gmail_thread(msgs)
    assert [x["from"] for x in t] == ["rene@gmail.com", "lone@byg.dk"] and t[1]["text"] == "Kan I torsdag?"
    assert t[0]["to"] == ["lone@byg.dk"] and t[1]["to"] == ["rene@gmail.com", "ole@byg.dk"] and t[1]["cc"] == ["kim@byg.dk"]
    assert H._addrs({}, "to") == [] and H._addrs("x", "to") == []


def _b64u(s: str) -> str:
    import base64
    return base64.urlsafe_b64encode(s.encode()).decode().rstrip("=")


def test_gmail_api_thread_gives_html_text_attachments_and_headers():
    """Gmails eget API (format=full): mails vises i originalform – HTML (renset), tekst, bilag og rigtige modtagere."""
    msg = {"id": "m2", "labelIds": ["UNREAD", "INBOX"], "payload": {"mimeType": "multipart/mixed", "headers": [
        {"name": "From", "value": "=?utf-8?q?Lone_J=C3=B8rgensen?= <lone@byg.dk>"}, {"name": "To", "value": "René <rene@gmail.com>, ole@byg.dk"},
        {"name": "Cc", "value": "kim@byg.dk"}, {"name": "Subject", "value": "Tilbud på tag"}, {"name": "Date", "value": "Sat, 12 Dec 2026 09:15:00 +0100"},
        {"name": "Message-ID", "value": "<abc@byg.dk>"}],
        "parts": [{"mimeType": "multipart/alternative", "parts": [
            {"mimeType": "text/plain", "headers": [{"name": "Content-Type", "value": 'text/plain; charset="utf-8"'}], "body": {"data": _b64u("Hej René\nKan I torsdag?")}},
            {"mimeType": "text/html", "body": {"data": _b64u('<div onclick="x()"><b>Hej René</b><script>alert(1)</script><img src="https://x/a.png"></div>')}}]},
            {"mimeType": "application/pdf", "filename": "tilbud.pdf", "body": {"attachmentId": "att1", "size": 12345}},
            {"mimeType": "image/png", "filename": "logo.png", "headers": [{"name": "Content-ID", "value": "<logo>"}], "body": {"attachmentId": "att2", "size": 99}}]}}
    first = {"id": "m1", "payload": {"mimeType": "text/html", "headers": [{"name": "From", "value": "rene@gmail.com"}, {"name": "Subject", "value": "Tilbud på tag"}],
             "body": {"data": _b64u("<p>Her er tilbuddet</p>")}}}
    t = H.gmail_rest_parse({"id": "t1", "messages": [first, msg]})
    assert [x["from"] for x in t["thread"]] == ["rene@gmail.com", "lone@byg.dk"]
    assert t["thread"][0]["text"] == "Her er tilbuddet" and t["thread"][0]["html"] == "<p>Her er tilbuddet</p>"
    assert t["from_name"] == "Lone Jørgensen" and t["subject"] == "Tilbud på tag" and t["date"].startswith("2026-12-12T09:15")
    assert t["to"] == ["rene@gmail.com", "ole@byg.dk"] and t["cc"] == ["kim@byg.dk"] and t["message_id"] == "<abc@byg.dk>"
    assert t["text"] == "Hej René\nKan I torsdag?" and "<b>Hej René</b>" in t["html"] and "script" not in t["html"] and "onclick" not in t["html"]
    assert t["attachments"] == ["tilbud.pdf"] and t["gmail_message_id"] == "m2" and t["thread"][1]["unread"] is True
    assert t["thread"][1]["attachments"][0] == {"filename": "tilbud.pdf", "mime": "application/pdf", "size": 12345, "id": "att1", "inline": False, "cid": "", "data": None}
    assert t["thread"][1]["attachments"][1]["cid"] == "logo" and t["thread"][1]["attachments"][1]["inline"] is True
    assert H.gmail_rest_parse({"messages": []}) == {"thread": []}


def test_gmail_inbox_uses_newest_message_and_plain_text_snippets():
    data = {"threads": [{"id": "t1", "messages": [
        {"sender": "Ny <ny@x.dk>", "date": "2026-12-12T10:00:00Z", "subject": "Re: Tilbud", "snippet": "Det &#39;nye&#39; svar &amp; mere"},
        {"sender": "Gammel <g@x.dk>", "date": "2026-12-11T10:00:00Z", "subject": "Tilbud", "snippet": "første"}]}]}
    m = H.gmail_threads(data, "rene@gmail.com", "gmail-1")[0]
    assert m["from"] == "ny@x.dk" and m["snippet"] == "Det 'nye' svar & mere" and m["date"].startswith("2026-12-12")
    assert m["subject"] == "Tilbud" or m["subject"] == "Re: Tilbud"



def test_inline_cid_images_are_embedded_and_raw_data_never_leaves():
    import asyncio
    import base64
    png = base64.urlsafe_b64encode(b"\x89PNG fake").decode().rstrip("=")
    msg = {"id": "m1", "payload": {"mimeType": "multipart/related", "headers": [{"name": "From", "value": "shop@x.dk"}], "parts": [
        {"mimeType": "text/html", "body": {"data": _b64u('<img src="cid:logo@x"><img src="CID:big@x"><p>Hej</p>')}},
        {"mimeType": "image/png", "headers": [{"name": "Content-ID", "value": "<logo@x>"}], "body": {"data": png, "size": 10}},
        {"mimeType": "image/png", "headers": [{"name": "Content-ID", "value": "<big@x>"}], "body": {"attachmentId": "a2", "size": 50}}]}}
    t = H.gmail_rest_parse({"messages": [msg]})
    calls = []

    async def fake_get(uid, conn, path):
        calls.append(path)
        return {"data": png}
    orig = H.gmail_api_get
    H.gmail_api_get = fake_get
    try:
        t = asyncio.run(H.embed_inline_images(1, {}, t))
    finally:
        H.gmail_api_get = orig
    html = t["thread"][0]["html"]
    assert html.count("data:image/png;base64,") == 2 and "cid:" not in html.lower() and t["html"] == html
    assert calls == ["messages/m1/attachments/a2"]
    assert all("data" not in a for a in t["thread"][0]["attachments"])


def test_chat_mail_tools_reject_template_uids_and_filter_automated_mail():
    from app.tools.builtin import is_automated, valid_mail_uid
    for u in ("{{last_unread_uid}}", "", "…", "<uid>", "x|{{a}}", "seneste mail"):
        assert not valid_mail_uid(u), u
    for u in ("gmail-1|18c2ab", "main|5", "123", "outlook-2|AAMkAG+x/y="):
        assert valid_mail_uid(u), u
    assert is_automated({"from": "notifications@github.com", "subject": "[ReneGardos/jarvis] Run failed"})
    assert is_automated({"from": "shop@shop.dk", "subject": "Ugens nyhedsbrev"})
    assert not is_automated({"from": "lone@byg.dk", "subject": "Tilbud på tag"})
