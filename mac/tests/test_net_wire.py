"""Cast og TV-fjernbetjening mod falske enheder på 127.0.0.1 (rigtige sockets, TLS med et hjemmelavet certifikat)."""
import base64
import hashlib
import json
import shutil
import socket
import ssl
import struct
import subprocess
import threading

import pytest

from jarvis_mac import config, net

pytestmark = pytest.mark.skipif(not shutil.which("openssl"), reason="kræver openssl")


@pytest.fixture()
def tls(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "HOME", tmp_path)
    monkeypatch.setattr(net, "is_lan", lambda ip: True)
    key, crt = tmp_path / "k.pem", tmp_path / "c.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out", str(crt), "-days", "1",
                    "-subj", "/CN=enhed"], check=True, capture_output=True)
    c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    c.load_cert_chain(str(crt), str(key))
    return c


def serve(handler, tls_ctx=None):
    srv = socket.socket()
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", 0))
    srv.listen(4)

    def loop():
        while True:
            try:
                conn, _ = srv.accept()
            except OSError:
                return
            try:
                if tls_ctx:
                    conn = tls_ctx.wrap_socket(conn, server_side=True)
                handler(conn)
            except (OSError, ValueError, struct.error):
                pass
            finally:
                conn.close()
    threading.Thread(target=loop, daemon=True).start()
    return srv, srv.getsockname()[1]


def exact(conn, n):
    b = b""
    while len(b) < n:
        c = conn.recv(n - len(b))
        if not c:
            raise OSError("lukket")
        b += c
    return b


# ---------------------------------------------------------------- falsk Chromecast
class FakeCast:
    def __init__(self):
        self.log, self.app, self.volume, self.media = [], None, {"level": 0.3, "muted": False}, None

    def status(self, rid):
        apps = [self.app] if self.app else []
        return {"type": "RECEIVER_STATUS", "requestId": rid, "status": {"volume": self.volume, "applications": apps}}

    def __call__(self, conn):
        def send(ns, payload, src="receiver-0"):
            conn.sendall(net.cast_encode(ns, payload, dest="sender-0", src=src))
        send(net.NS_BEAT, {"type": "PING"})
        while True:
            m = net.cast_decode(exact(conn, struct.unpack(">I", exact(conn, 4))[0]))
            p, rid = m["payload"], m["payload"].get("requestId")
            self.log.append((m["destination"], p.get("type")))
            if m["namespace"] == net.NS_PAGE:
                self.page = p
                continue
            if p["type"] == "GET_STATUS" and m["namespace"] == net.NS_RECV:
                send(net.NS_RECV, self.status(rid))
            elif p["type"] == "LAUNCH":
                self.app = {"appId": p["appId"], "transportId": "web-1", "sessionId": "s-1", "displayName": "Default Media Receiver"}
                send(net.NS_RECV, self.status(rid))
            elif p["type"] == "SET_VOLUME":
                self.volume.update(p["volume"])
                send(net.NS_RECV, self.status(rid))
            elif p["type"] == "LOAD":
                self.media = p["media"]
                send(net.NS_MEDIA, {"type": "MEDIA_STATUS", "requestId": rid, "status": [{"mediaSessionId": 5}]}, "web-1")
            elif p["type"] == "GET_STATUS":
                send(net.NS_MEDIA, {"type": "MEDIA_STATUS", "requestId": rid, "status": [{"mediaSessionId": 5}] if self.media else []}, "web-1")
            elif p["type"] in ("PAUSE", "PLAY", "STOP"):
                send(net.NS_MEDIA, {"type": "MEDIA_STATUS", "requestId": rid, "status": []}, "web-1")


def test_cast_play_volume_pause_over_tls(tls):
    fake = FakeCast()
    srv, port = serve(fake, tls)
    d = {"id": "c1", "name": "Stue TV", "ip": "127.0.0.1", "protocols": ["cast"], "ports": {"cast": port}, "can": []}
    try:
        with pytest.raises(net.NetError, match="afspilles ikke"):
            net.control(d, "pause", None, {})
        r = net.control(d, "play_url", {"url": "https://live.dk/p3.mp3", "title": "P3", "radio": True}, {})
        assert r["via"] == "cast" and fake.media["contentId"] == "https://live.dk/p3.mp3" and fake.media["streamType"] == "LIVE"
        assert fake.media["contentType"] == "audio/mpeg" and fake.app["appId"] == net.CAST_PLAYER
        assert net.control(d, "volume", 55, {})["volume"] == 55 and fake.volume["level"] == 0.55
        assert net.control(d, "volume_up", None, {})["volume"] == 61
        net.control(d, "mute", None, {})
        assert fake.volume["muted"] is True
        assert net.control(d, "pause", None, {})["done"] == "pause" and ("web-1", "PAUSE") in fake.log
        st = net.control(d, "status", None, {})
        assert st["volume"] == 61 and st["muted"] is True and st["playing"] == "Default Media Receiver"
        assert ("web-1", "CONNECT") in fake.log and ("receiver-0", "PONG") in fake.log
    finally:
        srv.close()


def test_cast_shows_a_web_page(tls):
    """Jarvis på fjernsynet: en hjemmeside startes i sidevisningen (ikke i medieafspilleren) – og en fil afspilles som før."""
    fake = FakeCast()
    srv, port = serve(fake, tls)
    d = {"id": "c1", "name": "Stue TV", "ip": "127.0.0.1", "protocols": ["cast", "dlna"], "ports": {"cast": port}, "can": []}
    url = "https://renegardos.github.io/jarvis/tv.html#s=7.jtv_hemmelig"
    try:
        r = net.control(d, "play_url", {"url": url, "page": True}, {})
        assert r["via"] == "cast" and fake.app["appId"] == net.CAST_PAGE and ("web-1", "CONNECT") in fake.log
        import time as _t
        for _ in range(100):
            if getattr(fake, "page", None):
                break
            _t.sleep(0.02)
        assert fake.page == {"url": url, "force": True} and fake.media is None
    finally:
        srv.close()
    assert net.is_page(url) and net.is_page("https://x.dk/") and net.is_page("https://x.dk") and not net.is_page("https://x.dk/film.mp4") and not net.is_page("https://live.dk/p3")
    with pytest.raises(net.NetError, match="ikke vise en hjemmeside"):
        net._dlna_do({"services": {"AVTransport": {"control": "http://127.0.0.1:9/x", "type": "t"}}}, "play_url", {"url": url, "page": True})


def test_samsung_opens_its_browser_on_a_page(tls, monkeypatch):
    seen = []

    def tv(conn):
        ws_accept(conn)
        ws_send(conn, {"event": "ms.channel.connect", "data": {"token": "T-9"}})
        msg, _ = ws_read(conn)
        seen.append(json.loads(msg))
    srv, port = serve(tv, tls)
    real = net.WS
    monkeypatch.setattr(net, "WS", lambda url, timeout=8: real(url.replace(":8002", f":{port}"), timeout))
    d = {"id": "s2", "name": "Samsung", "ip": "127.0.0.1", "protocols": ["samsung"], "can": []}
    try:
        r = net.control(d, "play_url", {"url": "https://renegardos.github.io/jarvis/tv.html#s=1.jtv_x", "page": True}, {})
        assert r["via"] == "samsung" and r["done"] == "play_url"
        with pytest.raises(net.NetError, match="ikke afspille en fil"):
            net.control(d, "play_url", {"url": "https://x.dk/film.mp4"}, {})
    finally:
        srv.close()
    import time as _t
    for _ in range(50):
        if seen:
            break
        _t.sleep(0.02)
    assert seen[0]["method"] == "ms.channel.emit" and seen[0]["params"]["data"] == {"appId": "org.tizen.browser", "action_type": "NATIVE_LAUNCH", "metaTag": "https://renegardos.github.io/jarvis/tv.html#s=1.jtv_x"}
    assert "play_url" in net.abilities({"protocols": ["samsung"]})


# ---------------------------------------------------------------- falsk TV med WebSocket
def ws_accept(conn):
    head = b""
    while b"\r\n\r\n" not in head:
        head += conn.recv(4096)
    key = [ln.split(b":", 1)[1].strip() for ln in head.split(b"\r\n") if ln.lower().startswith(b"sec-websocket-key")][0]
    acc = base64.b64encode(hashlib.sha1(key + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest())
    conn.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + acc + b"\r\n\r\n")
    return head.split(b"\r\n")[0].decode()


def ws_send(conn, obj):
    raw = (obj if isinstance(obj, str) else json.dumps(obj)).encode()
    n = len(raw)
    conn.sendall(bytes([0x81]) + (bytes([n]) if n < 126 else bytes([126]) + struct.pack(">H", n)) + raw)


def ws_read(conn, buf=b""):
    while True:
        f = net.ws_parse(buf)
        if f:
            return f[1].decode(), buf[f[2]:]
        c = conn.recv(4096)
        if not c:
            raise OSError("lukket")
        buf += c


def test_samsung_pairs_once_then_sends_keys(tls, monkeypatch):
    seen = {"paths": [], "keys": []}

    def tv(conn):
        seen["paths"].append(ws_accept(conn))
        ws_send(conn, {"event": "ms.channel.connect", "data": {"token": "T-123"}})
        msg, _ = ws_read(conn)
        seen["keys"].append(json.loads(msg)["params"]["DataOfCmd"])
    srv, port = serve(tv, tls)
    real = net.WS
    monkeypatch.setattr(net, "WS", lambda url, timeout=8: real(url.replace(":8002", f":{port}"), timeout))
    d = {"id": "s1", "name": "Samsung", "ip": "127.0.0.1", "protocols": ["samsung"], "can": []}
    store = {}
    try:
        assert net.control(d, "off", None, store)["key"] == "KEY_POWER"
        assert store["keys"]["s1"]["samsung"] == "T-123" and net.load_store()["keys"]["s1"]["samsung"] == "T-123"
        assert net.control(d, "key", "home", store)["key"] == "KEY_HOME"
        assert "token=" not in seen["paths"][0] and "token=T-123" in seen["paths"][1] and "name=SmFydmlz" in seen["paths"][0]
        with pytest.raises(net.NetError, match="Ukendt knap"):
            net.control(d, "key", "selvdestruktion", store)
    finally:
        srv.close()
    import time as _t
    for _ in range(50):
        if len(seen["keys"]) == 2:
            break
        _t.sleep(0.02)
    assert seen["keys"] == ["KEY_POWER", "KEY_HOME"]


def test_samsung_refusal_is_explained(tls, monkeypatch):
    def tv(conn):
        ws_accept(conn)
        ws_send(conn, {"event": "ms.channel.unauthorized"})
    srv, port = serve(tv, tls)
    real = net.WS
    monkeypatch.setattr(net, "WS", lambda url, timeout=8: real(url.replace(":8002", f":{port}"), timeout))
    try:
        with pytest.raises(net.NetError, match="Tillad på TV'et"):
            net.control({"id": "s2", "name": "Samsung", "ip": "127.0.0.1", "protocols": ["samsung"], "can": []}, "mute", None, {})
    finally:
        srv.close()


def test_lg_registers_and_controls(tls, monkeypatch):
    got = []

    def tv(conn):
        ws_accept(conn)
        buf = b""
        while True:
            msg, buf = ws_read(conn, buf)
            m = json.loads(msg)
            got.append(m)
            if m["type"] == "register":
                ws_send(conn, {"type": "response", "id": "reg0", "payload": {"pairingType": "PROMPT"}})
                ws_send(conn, {"type": "registered", "id": "reg0", "payload": {"client-key": "LG-KEY"}})
            elif m["uri"].endswith("getVolume"):
                ws_send(conn, {"type": "response", "id": m["id"], "payload": {"volume": 12, "muted": False}})
            elif m["uri"].endswith("turnOff"):
                ws_send(conn, {"type": "error", "id": m["id"], "error": "401 insufficient permissions"})
            else:
                ws_send(conn, {"type": "response", "id": m["id"], "payload": {"returnValue": True}})
    srv, port = serve(tv)
    real = net.WS
    monkeypatch.setattr(net, "WS", lambda url, timeout=8: real(url.replace(":3000", f":{port}"), timeout))
    d = {"id": "l1", "name": "LG", "ip": "127.0.0.1", "protocols": ["lg"], "can": []}
    store = {}
    try:
        assert net.control(d, "volume", 18, store) == {"done": "volume", "volume": 18, "via": "lg", "device": "LG"}
        assert store["keys"]["l1"]["lg"] == "LG-KEY" and got[1] == {"type": "request", "id": "r1", "uri": "ssap://audio/setVolume", "payload": {"volume": 18}}
        assert net.control(d, "status", None, store)["volume"] == 12
        assert got[2]["payload"]["client-key"] == "LG-KEY"                      # anden gang: ingen ny godkendelse på TV'et
        with pytest.raises(net.NetError, match="afviste"):
            net.control(d, "off", None, store)
    finally:
        srv.close()
