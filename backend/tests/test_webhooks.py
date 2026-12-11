"""Webhooks udefra: hemmeligheden gemmes kun som hash, sammenlignes sikkert, og appen ser den aldrig."""
from app.services import webhooks as W


def test_hemmelighed_og_hash():
    cfg, secret = W.enable({"goal": "x"})
    assert cfg["goal"] == "x" and cfg["webhook"]["hash"] == W.digest(secret) and secret not in str(cfg)
    assert W.verify(cfg, secret) and not W.verify(cfg, secret + "a") and not W.verify(cfg, "") and not W.verify({}, secret)
    cfg2, s2 = W.enable(cfg)
    assert s2 != secret and not W.verify(cfg2, secret)                   # fornyelse gør den gamle adresse ugyldig
    assert W.public_config(cfg2) == {"goal": "x", "webhook": True}
    assert W.disable(cfg2) == {"goal": "x"} and W.public_config({"a": 1}) == {"a": 1}
    assert W.has_webhook(cfg2) and not W.has_webhook(None)


def test_payload():
    assert W.payload_text(None) == "" and W.payload_text({}) == ""
    assert W.payload_text({"ordre": 17, "navn": "Ågade"}) == '{"ordre": 17, "navn": "Ågade"}'
    assert len(W.payload_text("x" * 20000)) == W.MAX_PAYLOAD
