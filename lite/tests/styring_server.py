"""Falsk Jarvis-server til test af Styring: samme protokol som backend/app/api/routes/remote.py (WebSocket + HTTPS), kun standardbiblioteket.
Kan bruges både med en opdigtet skærm (styring_ui.py) og med den rigtige hjælper."""
import base64, hashlib, json, mimetypes, pathlib, struct, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

LITE = pathlib.Path(__file__).resolve().parent.parent


def pack(meta, jpg=b""):
    h = json.dumps(meta).encode()
    return struct.pack(">I", len(h)) + h + jpg


HOOKS = {}                    # sti → funktion(h[, body]) – bruges af enhedstesten


class State:
    def __init__(self):
        self.lock = threading.RLock()
        self.stopped = ""
        self.calls, self.inputs, self.queue = [], [], []
        self.ws_ok = True
        self.devices, self.tasks, self.jobs, self.approvals, self.sessions = [], [], [], [], {}
        self.frame, self.n, self.on_input, self.again = None, 0, None, True

    def push(self, jpg, w, h):
        with self.lock:
            self.n += 1
            self.frame = (self.n, pack({"n": self.n, "w": w, "h": h}, jpg))

    def now(self):
        return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def make(st: State):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def out(self, code, body=None, ctype="application/json", extra=()):
            b = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(code)
            for k, v in (("Content-Type", ctype), ("Content-Length", str(len(b))), ("Access-Control-Allow-Origin", "*"), ("Access-Control-Allow-Headers", "*"),
                         ("Access-Control-Allow-Methods", "*"), ("Access-Control-Expose-Headers", "X-Frame"), *extra):
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(b)

        def do_OPTIONS(self):
            self.out(200, b"")

        def do_GET(self):
            u = urlsplit(self.path)
            if self.headers.get("Upgrade", "").lower() == "websocket":
                return self.ws(u) if st.ws_ok else self.out(403, {"detail": "nej"})
            if u.path in HOOKS:
                return HOOKS[u.path](self)
            if not u.path.startswith("/api/"):
                f = LITE / (u.path.lstrip("/") or "index.html")
                if not f.is_file():
                    return self.out(404, b"", "text/plain")
                return self.out(200, f.read_bytes(), "text/javascript" if f.suffix in (".js", ".mjs") else mimetypes.guess_type(str(f))[0] or "application/octet-stream")
            self.api("GET", u, {})

        def body(self):
            return self.rfile.read(int(self.headers.get("Content-Length") or 0))

        def do_POST(self):
            u = urlsplit(self.path)
            b = self.body()
            if u.path in HOOKS:
                return HOOKS[u.path](self, json.loads(b))
            if u.path.startswith("/api/remote/device/"):
                return self.device_http(int(u.path.split("/")[-1]), b)
            self.api("POST", u, json.loads(b or b"{}"))

        def do_PUT(self):
            self.api("PUT", urlsplit(self.path), json.loads(self.body() or b"{}"))

        def do_PATCH(self):
            self.api("PATCH", urlsplit(self.path), json.loads(self.body() or b"{}"))

        def do_DELETE(self):
            self.api("DELETE", urlsplit(self.path), {})

        # -- fjernsession
        def take(self):
            with st.lock:
                q, st.queue = st.queue, []
            return q

        def device_http(self, sid, b):
            n = struct.unpack(">I", b[:4])[0]
            meta, jpg = json.loads(b[4:4 + n]), b[4 + n:]
            if jpg:
                st.push(jpg, meta["w"], meta["h"])
            s = st.sessions[sid]
            t = time.time() + (0 if jpg else 1)
            while time.time() < t and not st.queue and s["status"] == "open":
                time.sleep(0.02)
            self.out(200, {"state": s["status"], "why": s.get("reason", ""), "in": self.take(), "again": st.frame is None})

        def deliver(self, client, s, ev):
            if ev and s["controller"] == client and s["status"] == "open":
                with st.lock:
                    st.inputs += ev
                    st.queue += ev
                if st.on_input:
                    st.on_input(ev)

        def api(self, m, u, body):
            p, q = u.path, {k: v[0] for k, v in parse_qs(u.query).items()}
            if m != "GET":
                st.calls.append((m, p, body))
            parts = p.strip("/").split("/")
            if p == "/api/control/overview":
                return self.out(200, {"stopped_at": st.stopped, "devices": st.devices, "tasks": st.tasks, "jobs": st.jobs, "approvals": st.approvals,
                                      "sessions": [{**s, "live": True, "viewers": [{"client": c, "name": n} for c, (n, t) in s["seen"].items() if time.time() - t < 5]}
                                                   for s in st.sessions.values() if s["status"] != "closed"],
                                      "perms": {"see": "Se skærmen", "control": "Styre mus og tastatur", "tasks": "Udføre hele opgaver selv", "files": "Filer", "terminal": "Terminal"}})
            if p == "/api/control/stop":
                st.stopped = st.now()
                n = 0
                for t in st.tasks:
                    if t["status"] in ("queued", "running"):
                        t.update(status="cancelled", error="Nødstop"); n += 1
                for s in st.sessions.values():
                    s.update(status="closed", reason="Nødstop")
                return self.out(200, {"stopped": True, "actions": n, "sessions": 1, "jobs": 0, "cloud": False})
            if p == "/api/control/release":
                st.stopped = ""
                return self.out(200, {"stopped": False})
            if p == "/api/cloudpc/status":
                return self.out(200, {"koerer": False, "zero_cost": True})
            if parts[1] == "devices" and len(parts) == 4 and parts[3] == "remote":
                if st.stopped:
                    return self.out(409, {"detail": "Nødstop er slået til"})
                did = int(parts[2])
                s = next((x for x in st.sessions.values() if x["device_id"] == did and x["status"] != "closed"), None)
                if not s:
                    s = {"id": len(st.sessions) + 1, "device_id": did, "status": "open", "controller": body["client"], "controller_name": body["name"], "reason": "", "seen": {}}
                    st.sessions[s["id"]] = s
                s["seen"][body["client"]] = (body["name"], time.time())
                return self.out(200, s)
            if parts[1] == "devices" and len(parts) == 4 and parts[3] == "actions" and m == "POST":
                return self.action(int(parts[2]), body)
            if parts[1] == "devices" and len(parts) == 4:
                return self.out(200, [])
            if parts[1] == "devices" and m == "PATCH":
                d = next(x for x in st.devices if x["id"] == int(parts[2]))
                d["perm"].update(body.get("perm") or {})
                d["name"] = body.get("name") or d["name"]
                return self.out(200, d)
            if parts[1] == "devices" and m == "DELETE":
                st.devices = [x for x in st.devices if x["id"] != int(parts[2])]
                return self.out(200, {"ok": True})
            if p == "/api/devices/pair":
                return self.out(200, {"code": "ABCD2345", "device_id": 77})
            if parts[1] == "device-actions" and len(parts) == 4:
                t = next(x for x in st.tasks if x["id"] == int(parts[2]))
                if parts[3] == "stop":
                    t.update(status="cancelled", error="Stoppet af dig")
                t["control"] = {"pause": "pause", "resume": "", "stop": "stop"}[parts[3]]
                return self.out(200, t)
            if parts[1] == "approvals" and len(parts) == 4:
                st.approvals = [a for a in st.approvals if a["id"] != int(parts[2])]
                return self.out(200, {"ok": True})
            if parts[1] == "remote":
                s = st.sessions.get(int(parts[2]))
                if len(parts) == 3:
                    return self.out(200, s)
                if parts[3] == "take":
                    s.update(controller=body["client"], controller_name=body["name"])
                    return self.out(200, s)
                if parts[3] == "state":
                    s["status"] = {"pause": "paused", "resume": "open", "close": "closed"}[parts[4]]
                    s["reason"] = "Lukket af dig" if s["status"] == "closed" else ""
                    return self.out(200, s)
                if s["status"] == "closed":
                    return self.out(410, {"detail": s["reason"]})
                if parts[3] == "input":
                    self.deliver(body["client"], s, body["events"])
                    return self.out(200, {"ok": True})
                if parts[3] == "frame":
                    s["seen"][q["client"]] = (q["name"], time.time())
                    t = time.time() + 2
                    while time.time() < t:
                        state = {"state": s["status"], "mine": s["controller"] == q["client"], "who": s["controller_name"]}
                        f = st.frame
                        if s["status"] == "closed":
                            return self.out(410, {"detail": s["reason"]})
                        if (not f or f[0] == int(q["after"])) and q.get("seen") and q["seen"] != f"{s['status']}|{int(state['mine'])}|{s['controller_name']}":
                            return self.out(200, pack(state), "application/octet-stream")
                        if f and f[0] != int(q["after"]):
                            n = struct.unpack(">I", f[1][:4])[0]
                            meta = {**json.loads(f[1][4:4 + n]), **state}
                            return self.out(200, pack(meta, f[1][4 + n:]), "application/octet-stream", [("X-Frame", str(f[0]))])
                        time.sleep(0.03)
                    return self.out(204, b"")
            self.out(200, [] if m == "GET" else {"ok": True})

        def action(self, did, body):
            if st.stopped:
                return self.out(409, {"detail": "Nødstop er slået til"})
            a = {"id": 100 + len(st.tasks), "device_id": did, "device": "Stue-pc", "action": body["action"], "args": body["args"], "status": "done", "result": {}, "error": "", "control": "",
                 "progress": [], "summary": body["action"], "created_at": st.now(), "risk": 1, "requested_by": "user"}
            if body["action"] == "list_dir":
                a["result"] = {"path": body["args"].get("path") or "/home/r/Documents", "parent": "", "folders": ["/home/r/Documents", "/home/r/Downloads"],
                               "items": [{"name": "Billeder", "dir": True, "size": None}, {"name": "noter.txt", "dir": False, "size": 1234}]}
            elif body["action"] == "file_get":
                a["result"] = {"name": "noter.txt", "size": 3, "data": base64.b64encode(b"hej").decode()}
            elif body["action"] == "computer_task":
                a.update(status="running", progress=[{"at": st.now(), "text": "åbnede genbrug.dk"}])
                st.tasks.insert(0, a)
            self.out(200, a)

        # -- WebSocket (server-siden)
        def ws(self, u):
            key = self.headers["Sec-WebSocket-Key"]
            acc = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
            self.connection.sendall(f"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {acc}\r\n\r\n".encode())
            self.close_connection = True
            sid = int(parse_qs(u.query)["session"][0])
            s, dead, lk = st.sessions[sid], threading.Event(), threading.Lock()

            def send(data, op=None):
                raw = data if isinstance(data, bytes) else data.encode()
                op = op or (2 if isinstance(data, bytes) else 1)
                n = len(raw)
                head = bytes([0x80 | op]) + (bytes([n]) if n < 126 else b"\x7e" + struct.pack(">H", n) if n < 65536 else b"\x7f" + struct.pack(">Q", n))
                with lk:
                    self.connection.sendall(head + raw)

            def read():
                h = self.rfile.read(2)
                if len(h) < 2 or h[0] & 15 == 8:
                    raise ConnectionError
                n = h[1] & 127
                n = struct.unpack(">H", self.rfile.read(2))[0] if n == 126 else struct.unpack(">Q", self.rfile.read(8))[0] if n == 127 else n
                k = self.rfile.read(4)
                d = self.rfile.read(n)
                return h[0] & 15, bytes(b ^ k[i % 4] for i, b in enumerate(d)) if n < 5000 else _unmask(d, k)
            device = u.path.endswith("/device")
            who = {}

            def reader():
                try:
                    if not device:
                        who.update(json.loads(read()[1]))
                    while True:
                        op, d = read()
                        if op == 2 and device:
                            n = struct.unpack(">I", d[:4])[0]
                            m = json.loads(d[4:4 + n])
                            st.push(d[4 + n:], m["w"], m["h"])
                        elif op == 1 and not device:
                            self.deliver(who["client"], s, json.loads(d).get("in"))
                except (OSError, ConnectionError, ValueError, struct.error):
                    pass
                dead.set()
            threading.Thread(target=reader, daemon=True).start()
            sent, last = None, None
            try:
                if device:
                    send(json.dumps({"again": True}))
                while not dead.is_set():
                    if device:
                        q = self.take()
                        msg = {**({"in": q} if q else {}), **({"state": s["status"]} if s["status"] != last else {})}
                        last = s["status"]
                        if msg:
                            send(json.dumps(msg))
                    elif who:
                        assert who.get("token")
                        s["seen"][who["client"]] = (who["name"], time.time())
                        if s["status"] == "closed":
                            send(json.dumps({"state": "closed", "why": s["reason"]}))
                            send(struct.pack(">H", 4410), 8)
                            return
                        m = {"state": s["status"], "mine": s["controller"] == who["client"], "who": s["controller_name"], "live": True}
                        if m != last:
                            last = m
                            send(json.dumps(m))
                        f = st.frame
                        if f and f[0] != sent:
                            sent = f[0]
                            send(f[1])
                    if s["status"] == "closed" and device:
                        return
                    time.sleep(0.01)
            except OSError:
                pass
    return H


def _unmask(d, k):
    n = len(d)
    return (int.from_bytes(d, "little") ^ int.from_bytes((k * (n // 4 + 1))[:n], "little")).to_bytes(n, "little")


def serve(st, port=0):
    s = ThreadingHTTPServer(("127.0.0.1", port), make(st))
    s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_port}"


def device(i=1, name="Stue-pc", platform="linux", **k):
    return {"id": i, "name": name, "platform": platform, "status": "active", "online": True, "live": True, "last_seen_at": "2026-12-25T20:00:00Z", "version": "1.7.0", "latest": "1.7.0",
            "capabilities": ["look", "remote_start", "computer_task", "list_dir", "file_get", "file_put", "file_op", "click", "self_update"],
            "perm": {"see": True, "control": True, "tasks": True, "files": True, "terminal": True}, **k}
