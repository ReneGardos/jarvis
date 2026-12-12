"""Forbindelser (MCP): rene funktioner + en rigtig MCP-tur mod en falsk server (ingen net)."""
import asyncio
import json
import time

import pytest

from app.services import connect as C


def test_safe_url_only_public_https():
    assert C.safe_url("https://gmailmcp.googleapis.com/mcp/v1", resolve=False).startswith("https://")
    for bad in ["http://example.com/mcp", "https://127.0.0.1/mcp", "https://10.0.0.5/x", "https://169.254.169.254/latest",
                "https://localhost/mcp", "https://printer.local/x", "https://user:pw@example.com/", "ftp://x.dk", ""]:
        with pytest.raises(ValueError):
            C.safe_url(bad, resolve=False)


def test_pkce_and_auth_url():
    v, ch = C.pkce()
    assert 43 <= len(v) <= 128 and "=" not in ch
    u = C.auth_url(C.GOOGLE_AUTH, client_id="cid", redirect="https://api.x/api/connect/callback", state="s" * 30, challenge=ch,
                   scopes=C.CATALOG["gmail"]["scopes"], google=True)
    assert "access_type=offline" in u and "prompt=consent" in u and "code_challenge_method=S256" in u
    assert "gmail.readonly" in u and "redirect_uri=https%3A%2F%2Fapi.x%2Fapi%2Fconnect%2Fcallback" in u


def test_parse_rpc_json_and_sse():
    assert C.parse_rpc('{"jsonrpc":"2.0","id":2,"result":{"tools":[]}}', "application/json", 2)["result"] == {"tools": []}
    sse = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"hej"}]}}\n\n'
    assert C.parse_rpc(sse, "text/event-stream", 3)["result"]["content"][0]["text"] == "hej"
    with pytest.raises(ValueError):
        C.parse_rpc("data: {}\n\n", "text/event-stream", 9)


def test_readonly_and_slim_tools():
    tools = [
        {"name": "search_threads", "description": "Søg  i\nmails", "inputSchema": {"properties": {"query": {"type": "string"}}, "required": ["query"]}},
        {"name": "create_draft", "description": "Lav kladde", "annotations": {"readOnlyHint": False}},
        {"name": "send_message", "description": "Send"},
        {"name": "delete_everything", "annotations": {"readOnlyHint": True, "destructiveHint": True}},
    ]
    s = C.slim_tools(tools)
    assert s[0] == {"name": "search_threads", "about": "Søg i mails", "args": {"query": "*string"}, "read": True}
    assert [t["read"] for t in s] == [True, False, False, True]


def test_result_text_prefers_structured_and_truncates():
    assert C.result_text({"structuredContent": {"a": 1}, "content": [{"type": "text", "text": "x"}]}) == '{"a": 1}'
    assert C.result_text({"content": [{"type": "text", "text": "a"}, {"type": "image", "data": "…"}]}) == "a\n[image udeladt]"
    long = C.result_text({"content": [{"type": "text", "text": "x" * 20000}]})
    assert len(long) < 12_100 and "forkortet" in long


def test_public_never_shows_tokens():
    p = C.public({"id": "gmail-1", "kind": "gmail", "url": "https://gmailmcp.googleapis.com/mcp/v1",
                  "auth": {"type": "oauth", "access_token": "HEMMELIG", "refresh_token": "OGSÅ"}, "tools": [{}, {}]})
    assert "HEMMELIG" not in json.dumps(p) and p["tools"] == 2 and p["host"] == "gmailmcp.googleapis.com"


def test_tx_rows_signs_and_search():
    txs = [{"transaction_amount": {"amount": "499.00", "currency": "DKK"}, "credit_debit_indicator": "DBIT", "booking_date": "2026-12-01",
            "creditor": {"name": "EWII"}, "remittance_information": ["EWII el november"]},
           {"transaction_amount": {"amount": "25000", "currency": "DKK"}, "credit_debit_indicator": "CRDT", "booking_date": "2026-12-03",
            "debtor": {"name": "Kunde ApS"}, "remittance_information": []}]
    rows = C.tx_rows(txs)
    assert rows[0] == {"dato": "2026-12-03", "beloeb": 25000.0, "valuta": "DKK", "tekst": "Kunde ApS", "modpart": "Kunde ApS"}
    assert rows[1]["beloeb"] == -499.0
    assert [r["modpart"] for r in C.tx_rows(txs, "ewii")] == ["EWII"]


def test_eb_jwt_is_rs256_with_kid():
    import jwt
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    tok = C.eb_jwt("app-123", pem, now=time.time())
    assert jwt.get_unverified_header(tok)["kid"] == "app-123"
    claims = jwt.decode(tok, key.public_key(), algorithms=["RS256"], audience="api.enablebanking.com")
    assert claims["iss"] == "enablebanking.com" and claims["exp"] - claims["iat"] <= 86400


def test_mcp_roundtrip_against_fake_server(monkeypatch):
    """initialize → initialized → tools/list (med sider) → tools/call, SSE-svar og sessions-id som en rigtig server."""
    httpx = pytest.importorskip("httpx")
    seen = []

    def handler(req: httpx.Request):
        body = json.loads(req.content)
        seen.append((body["method"], req.headers.get("mcp-session-id"), req.headers.get("authorization")))
        if req.headers.get("authorization") != "Bearer T":
            return httpx.Response(401, headers={"www-authenticate": 'Bearer resource_metadata="https://x.dk/.well-known/oauth-protected-resource"'})
        if body["method"] == "initialize":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": {"protocolVersion": C.PROTOCOL}}, headers={"mcp-session-id": "S1"})
        if "id" not in body:
            return httpx.Response(202)
        if body["method"] == "tools/list":
            page2 = (body.get("params") or {}).get("cursor") == "p2"
            res = {"tools": [{"name": "b" if page2 else "a"}], **({} if page2 else {"nextCursor": "p2"})}
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": res})
        txt = "data: " + json.dumps({"jsonrpc": "2.0", "id": body["id"], "result": {"content": [{"type": "text", "text": body["params"]["arguments"]["q"]}]}}) + "\n\n"
        return httpx.Response(200, text=txt, headers={"content-type": "text/event-stream"})

    async def fake_http():
        return httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(C, "_http", fake_http)

    async def go():
        tools = await C.mcp("https://mcp.example.dk/mcp", "T", "tools/list")
        assert [t["name"] for t in tools["tools"]] == ["a", "b"]
        res = await C.mcp("https://mcp.example.dk/mcp", "T", "tools/call", {"name": "a", "arguments": {"q": "hej"}})
        assert C.result_text(res) == "hej"
        with pytest.raises(C.AuthNeeded) as e:
            await C.mcp("https://mcp.example.dk/mcp", "", "tools/list")
        assert "resource_metadata" in e.value.www_auth
    asyncio.run(go())
    assert ("notifications/initialized", "S1", "Bearer T") in seen and ("tools/call", "S1", "Bearer T") in seen


def test_call_requires_confirm_for_write_tools(monkeypatch):
    conn = {"id": "gmail-1", "kind": "gmail", "url": "https://gmailmcp.googleapis.com/mcp/v1", "auth": {"type": "token", "token": "T"},
            "tools": [{"name": "search_threads"}, {"name": "create_draft", "annotations": {"readOnlyHint": False}}]}
    calls = []

    async def fake_mcp(url, token, method, params=None):
        calls.append(params["name"])
        return {"content": [{"type": "text", "text": "ok"}]}
    monkeypatch.setattr(C, "mcp", fake_mcp)

    async def go():
        r = await C.call(None, 1, conn, "create_draft", {"to": "a@b.dk"})
        assert r["needs_confirm"] and calls == []
        assert (await C.call(None, 1, conn, "create_draft", {}, confirmed=True))["text"] == "ok"
        assert (await C.call(None, 1, conn, "search_threads", {"query": "x"}))["ok"]
        with pytest.raises(ValueError):
            await C.call(None, 1, conn, "findes_ikke", {})
    asyncio.run(go())
    assert calls == ["create_draft", "search_threads"]


def test_google_bundle_scopes_email_and_names():
    import base64, json
    sc = C.google_scopes("google")
    assert sc[-2:] == ["openid", "email"] and len(sc) == len(set(sc)) and any(x.endswith("contacts.readonly") for x in sc)
    assert C.google_scopes("gcal")[-2:] == ["openid", "email"] and not any("gmail" in x for x in C.google_scopes("gcal"))
    tok = "h." + base64.urlsafe_b64encode(json.dumps({"email": "Rene@Gmail.com"}).encode()).decode().rstrip("=") + ".s"
    assert C.id_email(tok) == "rene@gmail.com" and C.id_email("") == "" and C.id_email("a.b.c") == ""
    assert C.conn_name("gmail", "rene@gmail.com") == "Gmail – rene@gmail.com" and C.conn_name("gmail") == "Gmail"
    assert "select_account" in C.auth_url(C.GOOGLE_AUTH, client_id="c", redirect="https://x/cb", state="s", challenge="ch", scopes=sc, google=True)


def test_catalog_new_services_are_public_https_and_calls_need_confirmation():
    for kind in ("openart", "composio", "bland", "phoneharness"):
        cat = C.CATALOG[kind]
        assert C.safe_url(cat["url"], resolve=False).startswith("https://")
        assert cat["auth"] in ("auto", "token") and cat["about"] and cat["group"]
    # et opkald er aldrig "kun læsning" – det skal igennem brugerens ja
    assert not C.is_readonly({"name": "send_call"})
    assert not C.is_readonly({"name": "create_video"})


def test_bank_transactions_many_rows_direction_and_90_day_fallback(monkeypatch):
    """Mine ejendomme henter et helt år: flere sider, filter på retning, og 90 dage hvis banken afviser mere."""
    calls = []

    async def fake_eb(db, method, path, params=None, **kw):
        calls.append(dict(params or {}))
        if params.get("date_from") < "2026-06-01" and not params.get("continuation_key") and len(calls) == 1:
            raise ValueError("Banken svarede 400: date_from too old")
        page = int(params.get("continuation_key") or 0)
        txs = [{"transaction_amount": {"amount": "100", "currency": "DKK"}, "credit_debit_indicator": "DBIT" if i % 2 else "CRDT",
                "booking_date": f"2026-0{1 + page % 9}-{10 + i:02d}", "remittance_information": [f"Post {page}-{i}"]} for i in range(10)]
        return {"transactions": txs, "continuation_key": str(page + 1) if page < 29 else None}

    monkeypatch.setattr(C, "eb", fake_eb)
    conn = {"kind": "bank", "accounts": [{"uid": "a1", "name": "Løn"}]}
    rows = json.loads(asyncio.run(C.bank_call(None, conn, "bank_transactions", {"dage": 400, "retning": "ud", "max": 1000})))
    assert calls[0]["date_from"] < calls[1]["date_from"]          # først 400 dage, så 90
    assert len(rows) == 25 * 5 and all(r["beloeb"] < 0 for r in rows)   # højst 25 sider × 5 udgifter
    assert rows == sorted(rows, key=lambda r: r["dato"], reverse=True)
