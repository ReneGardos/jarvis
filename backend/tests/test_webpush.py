"""Web Push: kryptering (RFC 8291) bevist ved at dekryptere som browseren, VAPID-signatur verificeret,
kun kendte push-tjenester, og morgenbrief/påmindelser ud fra synkroniserede app-data."""
import base64
import json
import os
from datetime import datetime, timedelta, timezone

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from app.services import webpush as W
from app.services.brief import brief_text, due_reminders


def test_encrypt_roundtrip_like_a_browser():
    ua = ec.generate_private_key(ec.SECP256R1())
    auth = os.urandom(16)
    msg = json.dumps({"title": "Godmorgen", "body": "2 opgaver forfalder i dag – æøå"}).encode()
    data = W.encrypt(msg, W.public_raw(ua), auth)
    assert data[16:20] == (4096).to_bytes(4, "big") and data[20] == 65
    assert W.decrypt(data, ua, auth) == msg
    with pytest.raises(Exception):
        W.decrypt(data, ua, os.urandom(16))                # forkert auth → kan ikke læses


def test_vapid_header_is_valid_es256_jwt():
    key = ec.generate_private_key(ec.SECP256R1())
    h = W.vapid_header("https://fcm.googleapis.com/fcm/send/abc", key, now=1_800_000_000)
    t, k = h.removeprefix("vapid t=").split(", k=")
    head, body, sig = t.split(".")
    claims = json.loads(W.b64u_dec(body))
    assert claims["aud"] == "https://fcm.googleapis.com" and claims["exp"] == 1_800_000_000 + 43200
    assert claims["sub"].startswith("mailto:")
    raw = W.b64u_dec(sig)
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    key.public_key().verify(der, f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256()))   # kaster hvis forkert
    assert W.b64u_dec(k) == W.public_raw(key)


def test_only_known_push_services():
    assert W.allowed_endpoint("https://web.push.apple.com/QOk")
    assert W.allowed_endpoint("https://fcm.googleapis.com/fcm/send/x")
    assert W.allowed_endpoint("https://wns2-db5p.notify.windows.com/w/?token=x")
    for bad in ("http://fcm.googleapis.com/x", "https://evil.com/fcm.googleapis.com", "https://fcm.googleapis.com.evil.com/",
                "https://127.0.0.1/", "https://localhost/push"):
        assert not W.allowed_endpoint(bad), bad
    assert base64.urlsafe_b64encode(b"x")                    # sikrer import i miljøer uden base64-patches


NOW = datetime(2026, 12, 4, 6, 30, tzinfo=timezone.utc)      # 07:30 dansk tid


def test_brief_and_reminders_from_app_data():
    tasks = [{"id": "1", "title": "Gammel", "due": "2026-12-01T10:00:00Z"},
             {"id": "2", "title": "I dag", "due": "2026-12-04T15:00:00Z"},
             {"id": "3", "title": "Færdig", "due": "2026-12-01T10:00:00Z", "done": True},
             {"id": "4", "title": "Lige nu", "due": "2026-12-04T06:00:00Z"}]
    jobs = [{"dato": "2026-12-04"}, {"dato": "2026-12-04", "status": "faktureret"}]
    inv = [{"status": "sendt"}, {"status": "betalt"}]
    assert brief_text(tasks, jobs, inv, NOW) == "1 opgave er overskredet, 2 forfalder i dag, 1 vagt i kalenderen og 1 ubetalt faktura."
    assert brief_text([], [], [], NOW) is None
    r = due_reminders(tasks, set(), NOW)
    assert [t["id"] for t in r] == ["4"]                   # "Gammel" er > 24 t gammel; "I dag" er ikke nået endnu
    assert due_reminders(tasks, {"4"}, NOW) == []           # sendes kun én gang
    assert due_reminders(tasks, set(), NOW + timedelta(hours=9))[0]["id"] == "2"


if os.environ.get("TEST_DATABASE_URL"):
    from test_tenant_api import client, run, users  # noqa: E402,F401,F811

    ENDPOINT = "https://fcm.googleapis.com/fcm/send/test-device"

    def _sub():
        ua = ec.generate_private_key(ec.SECP256R1())
        return {"endpoint": ENDPOINT, "keys": {"p256dh": W.b64u(W.public_raw(ua)), "auth": W.b64u(os.urandom(16))},
                "device": "iPhone"}

    def test_subscribe_moves_device_and_proactive_sends(users, monkeypatch):
        _, a, b = users
        sent = []

        async def fake_send(db, sub, title, body="", url="/jarvis/", tag=""):
            sent.append((sub.endpoint, title, body))
            return "ok"
        monkeypatch.setattr(W, "send", fake_send)

        async def scenario():
            from app.services import proactive
            async with client() as c:
                k = (await c.get("/api/push/key", headers=a)).json()["key"]
                assert len(W.b64u_dec(k)) == 65
                assert (await c.get("/api/push/key", headers=b)).json()["key"] == k          # én servernøgle
                bad = {**_sub(), "endpoint": "https://evil.example/push"}
                assert (await c.post("/api/push/subscribe", json=bad, headers=a)).status_code == 400
                assert (await c.post("/api/push/subscribe", json=_sub(), headers=a)).json() == {"ok": True}
                assert len((await c.get("/api/push/status", headers=a)).json()["devices"]) == 1
                # Samme browser logges ind som B → enheden tilhører nu B
                assert (await c.post("/api/push/subscribe", json=_sub(), headers=b)).json() == {"ok": True}
                assert (await c.get("/api/push/status", headers=a)).json()["devices"] == []
                assert (await c.post("/api/push/test", headers=a)).status_code == 409
                assert (await c.post("/api/push/test", headers=b)).json()["ok"] == 1
                # Proaktivt: B har en opgave hvis frist lige er passeret
                due = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
                await c.put("/api/sync/tasks", json={"base_rev": 0, "data": [{"id": "x1", "title": "Ring til kunden", "due": due}]},
                            headers=b)
                sent.clear()
                r = await proactive.run_all()
                assert r["users"] == 1 and r["reminders"] == 1
                assert any("Ring til kunden" in s[2] for s in sent)
                sent.clear()
                assert (await proactive.run_all())["reminders"] == 0                       # ikke igen
                await c.put("/api/push/prefs", json={"reminders": False, "brief": False}, headers=b)
                assert (await c.get("/api/push/status", headers=b)).json()["reminders"] is False
        run(scenario())


def test_bill_and_event_reminders_and_brief_with_agenda():
    from datetime import timezone

    from app.services.brief import bill_reminders, event_reminders
    now = datetime(2026, 12, 8, 7, 0, tzinfo=timezone.utc)                # kl. 08.00 i Danmark
    bills = [{"id": "a", "kreditor": "Ørsted", "beloeb": 1234.5, "forfald": "2026-12-09", "status": "ubetalt"},
             {"id": "b", "kreditor": "TDC", "beloeb": 300, "forfald": "2026-12-08"},
             {"id": "c", "forfald": "2026-12-20"}, {"id": "d", "forfald": "2026-12-08", "status": "betalt"}, {"id": "e", "forfald": "2026-12-01"}]
    r = bill_reminders(bills, set(), now)
    assert [x["id"] for x in r] == ["a", "b"]
    assert r[0]["title"] == "Regning forfalder i morgen" and r[0]["body"] == "Ørsted – 1.234,50 kr. Betal i din bankapp."
    assert bill_reminders(bills, {x["key"] for x in r}, now) == []                    # én gang pr. dag
    assert len(bill_reminders(bills, {x["key"] for x in r}, now + timedelta(days=1))) == 2   # dagen efter igen (a i dag, b forfalden)
    ev = [{"id": "1", "title": "Tandlæge", "start": "2026-12-08T08:30:00+01:00", "location": "Vejle", "account": "rene@gmail.com", "source": "g"},
          {"id": "2", "title": "Senere", "start": "2026-12-08T12:00:00+01:00"}, {"title": "Fødselsdag", "start": "2026-12-08", "all_day": True}]
    e = event_reminders(ev, set(), now)
    assert [x["title"] for x in e] == ["Om 30 min: Tandlæge"] and e[0]["body"] == "Kl. 08.30 · Vejle · rene@gmail.com"
    assert event_reminders(ev, {e[0]["key"]}, now) == []
    assert brief_text([], [], [], now, events=ev, bills=bills) == "3 aftaler i dag – første kl. 08.30 Tandlæge og 2 regninger skal betales."


def test_price_alerts_fire_once_and_only_the_right_way():
    from app.services.brief import price_alerts
    alerts = [{"key": "novo-b.co", "navn": "Novo Nordisk", "retning": "over", "graense": 800},
              {"key": "bitcoin", "navn": "BTC", "retning": "under", "graense": 50000},
              {"key": "aapl", "navn": "Apple", "retning": "over", "graense": 300},                 # ikke nået
              {"key": "tsla", "navn": "Tesla", "retning": "over", "graense": 1, "ramt": "2026-12-01"},   # appen har allerede set den
              {"key": "x", "retning": "over", "graense": "vrøvl"}, {"retning": "over", "graense": 5}, "ikke en alarm" and {}]
    prices = {"novo-b.co": 812.5, "bitcoin": 49000.0, "aapl": 250.0, "tsla": 400.0, "x": 9.0}
    r = price_alerts(alerts, prices, set())
    assert [x["key"] for x in r] == ["novo-b.co|over|800", "bitcoin|under|50000"]
    assert r[0]["title"] == "Kursalarm" and "Novo Nordisk er over 800,00" in r[0]["body"] and "812,50" in r[0]["body"]
    assert "BTC er under 50.000,00" in r[1]["body"]
    assert price_alerts(alerts, prices, {x["key"] for x in r}) == []                              # kun én gang
    assert price_alerts(alerts, {}, set()) == [] and price_alerts(None, prices, set()) == []       # ingen kurs → ingen alarm


def test_market_moves_one_message_per_symbol_direction_and_day():
    from app.services.brief import market_moves
    qs = [{"key": "nvda", "navn": "NVIDIA", "type": "aktie", "kurs": 150.5, "valuta": "USD", "aendring_pct": 4.2},
          {"key": "aapl", "navn": "Apple", "type": "aktie", "kurs": 200, "aendring_pct": 1.0},          # under grænsen
          {"key": "bitcoin", "navn": "BTC", "type": "krypto", "kurs": 90000, "aendring_pct": -5.0},     # krypto kræver 6 %
          {"key": "ethereum", "navn": "ETH", "type": "krypto", "kurs": 3000, "aendring_pct": -7.5}, {"key": "x"}]
    r = market_moves(qs, set(), "2026-12-22")
    assert [x["key"] for x in r] == ["2026-12-22|nvda|op", "2026-12-22|ethereum|ned"]
    assert r[0]["title"] == "NVIDIA stiger 4,20 %" and "150,50 USD" in r[0]["body"] and "Ikke rådgivning" in r[0]["body"]
    assert market_moves(qs, {x["key"] for x in r}, "2026-12-22") == []
    assert len(market_moves(qs, {x["key"] for x in r}, "2026-12-23")) == 2                               # ny dag
    assert len(market_moves(qs, set(), "2026-12-22", stock_pct=0.5, crypto_pct=4)) == 4
