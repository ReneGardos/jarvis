"""Røgtest mod den rigtige server: WebSocket åbner, en falsk nøgle bliver afvist, og HTTPS-vejen kræver login. Sender ingen data."""
import json, time, urllib.error, urllib.request
from jarvis_mac.config import DEFAULTS
from jarvis_mac.ws import WS, WSClosed

base = DEFAULTS["server"]
t = time.time()
ws = WS(base.replace("http", "ws", 1) + "/api/remote/view?session=1")
print(f"✓ WebSocket åben på {time.time() - t:.2f} s")
ws.send(json.dumps({"token": "falsk", "client": "roegtest1", "name": "test"}))
try:
    m = ws.recv(12)
    raise SystemExit(f"FEJL: serveren svarede på en falsk nøgle: {m!r}")
except WSClosed:
    print("✓ falsk nøgle afvist")
try:
    urllib.request.urlopen(base + "/api/control/overview", timeout=20)
    raise SystemExit("FEJL: åben uden login")
except urllib.error.HTTPError as e:
    assert e.code == 401, e.code
    print("✓ kræver login")
