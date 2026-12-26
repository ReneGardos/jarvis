"""Falsk Jarvis-server til test af Fjernsyn: samme protokol som backend/app/api/routes/tv.py, kun standardbiblioteket.
Serverer også selve appen (lite/), så fjernsyn og telefon kan køre mod den i hver sin browser."""
import json, mimetypes, pathlib, secrets, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

LITE = pathlib.Path(__file__).resolve().parent.parent
KINDS = {"rtc", "hello", "bye", "ping", "state", "move", "at", "tap", "down", "up", "scroll", "text", "key", "go", "zoom", "cam", "snap", "mic", "show", "part"}


class State:
    def __init__(self):
        self.cv = threading.Condition()
        self.users = {"tok-a": {"id": 1, "email": "a@jarvis.test", "name": "René", "role": "super_admin", "status": "active", "preferences": {}, "features": None},
                      "tok-b": {"id": 2, "email": "b@jarvis.test", "name": "B", "role": "user", "status": "active", "preferences": {}, "features": None}}
        self.links, self.msgs, self.n, self.calls = {}, [], 0, []
        self.targets, self.cast_url = [], ""              # fjernsyn, Jarvis selv kan starte, og den adresse, det sidste fik besked på at åbne

    def user(self, h):
        return self.users.get((h.headers.get("Authorization") or "").removeprefix("Bearer "))


def make(st: State):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def out(self, code, body=None, ctype="application/json"):
            b = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(code)
            for k, v in (("Content-Type", ctype), ("Content-Length", str(len(b))), ("Access-Control-Allow-Origin", "*"), ("Access-Control-Allow-Headers", "Authorization, Content-Type"),
                         ("Access-Control-Allow-Methods", "*"), ("Cache-Control", "no-store")):
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(b)

        def do_OPTIONS(self):
            self.out(200, b"")

        def do_GET(self):
            u = urlsplit(self.path)
            if not u.path.startswith("/api/"):
                f = LITE / (u.path.lstrip("/") or "index.html")
                if not f.is_file():
                    return self.out(404, b"", "text/plain")
                return self.out(200, f.read_bytes(), "text/javascript" if f.suffix in (".js", ".mjs") else mimetypes.guess_type(str(f))[0] or "application/octet-stream")
            self.api("GET", u, {})

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            self.api("POST", urlsplit(self.path), json.loads(self.rfile.read(n) or b"{}"))

        def do_DELETE(self):
            self.api("DELETE", urlsplit(self.path), {})

        do_PUT = do_PATCH = do_POST

        def api(self, m, u, body):
            p, q = u.path, {k: v[0] for k, v in parse_qs(u.query).items()}
            parts = p.strip("/").split("/")
            me = st.user(self)
            if m != "GET":
                st.calls.append((m, p))
            if p == "/api/auth/me":
                return self.out(200, me) if me else self.out(401, {"detail": "Login påkrævet"})
            if parts[:2] != ["api", "tv"]:
                return self.out(401, {"detail": "Sessionen er afsluttet"}) if (self.headers.get("Authorization") and not me) else self.out(404, {"detail": "Findes ikke i testen"})
            if p == "/api/tv/start":
                with st.cv:
                    lid = len(st.links) + 1
                    code = "".join(secrets.choice("ACDEFGHJKMNPQRTUVWXYZ234679") for _ in range(6))
                    st.links[lid] = {"id": lid, "code": code, "secret": "jtv_" + secrets.token_urlsafe(32), "status": "pending", "name": body.get("name") or "Chrome på Linux", "user": None, "phone": "", "token": "",
                                     "seen": 0, "expires": time.time() + 600}
                    L = st.links[lid]
                return self.out(200, {"id": lid, "code": code, "secret": L["secret"], "name": L["name"], "expires_in": 600})
            if len(parts) == 4 and parts[3] == "wait":
                L = st.links.get(int(parts[2]))
                if not L or not L["secret"] or L["secret"] != body.get("secret"):
                    return self.out(404, {"detail": "Ukendt fjernsyn – hent en ny kode"})
                if L["status"] == "pending":
                    return self.out(410, {"detail": "Koden er udløbet – hent en ny"}) if L["expires"] < time.time() else self.out(200, {"status": "pending", "expires_in": 600})
                if L["status"] != "linked" or L["token"]:
                    return self.out(410, {"detail": "Forbindelsen er lukket – hent en ny kode"})
                L["token"], L["secret"], L["seen"] = f"tv-{L['id']}-{secrets.token_hex(4)}", "", time.time()
                user = next(x for x in st.users.values() if x["id"] == L["user"])
                st.users[L["token"]] = user
                return self.out(200, {"status": "linked", "access_token": L["token"], "user": user, "link": L["id"], "name": L["name"], "phone": L["phone"]})
            if not me:
                return self.out(401, {"detail": "Login påkrævet"})
            show = lambda L: {"id": L["id"], "name": L["name"], "phone": L["phone"], "status": L["status"], "online": time.time() - L["seen"] < 25, "linked_at": None, "seen_at": None}  # noqa: E731
            if p in ("/api/tv/look", "/api/tv/claim"):
                code = "".join(c for c in str(body.get("code", "")).upper() if c.isalnum())
                L = next((x for x in st.links.values() if x["status"] == "pending" and x["code"] == code and x["expires"] > time.time()), None)
                if not L:
                    return self.out(400, {"detail": "Koden er forkert eller udløbet. Se koden på fjernsynet og prøv igen."})
                if p.endswith("look"):
                    return self.out(200, {"name": L["name"], "expires_in": 600})
                L.update(status="linked", user=me["id"], phone=body.get("phone", ""), code="")
                return self.out(200, show(L))
            if p == "/api/tv/targets":
                return self.out(200, st.targets if me["id"] == 1 else [])
            if p == "/api/tv/cast":
                t = next((x for x in st.targets if x["kind"] == body.get("kind") and x["id"] == body.get("id") and x["ready"]), None)
                if not t or me["id"] != 1:
                    return self.out(404, {"detail": "Fjernsynet findes ikke"})
                if not str(body.get("base", "")).startswith("http://127.0.0.1"):
                    return self.out(400, {"detail": "Ukendt adresse til appen"})
                with st.cv:
                    lid = len(st.links) + 1
                    st.links[lid] = {"id": lid, "code": "", "secret": "jtv_" + secrets.token_urlsafe(32), "status": "linked", "name": t["name"], "user": me["id"], "phone": body.get("phone", ""), "token": "",
                                     "seen": 0, "expires": time.time() + 600}
                    st.cast_url = f"{body['base']}tv.html#s={lid}.{st.links[lid]['secret']}"
                return self.out(200, {**show(st.links[lid]), "started": True})
            if p == "/api/tv":
                return self.out(200, [show(L) for L in reversed(list(st.links.values())) if L["status"] == "linked" and L["user"] == me["id"]])
            L = st.links.get(int(parts[2])) if len(parts) >= 3 and parts[2].isdigit() else None
            if not L or L["user"] != me["id"]:
                return self.out(404, {"detail": "Fjernsynet findes ikke"})
            if L["status"] != "linked":
                return self.out(410, {"detail": "Forbindelsen til fjernsynet er lukket"})
            if m == "DELETE" and len(parts) == 3:
                with st.cv:
                    L["status"] = "closed"
                    st.users.pop(L["token"], None)
                    st.msgs = [x for x in st.msgs if x["link"] != L["id"]]
                    st.cv.notify_all()
                return self.out(200, {"ok": True})
            if parts[3] == "send":
                if body.get("to") not in ("tv", "ctl"):
                    return self.out(422, {"detail": "ugyldig modtager"})
                with st.cv:
                    ok = [x for x in body.get("msgs", [])[:80] if isinstance(x, dict) and x.get("k") in KINDS]
                    for x in ok:
                        st.n += 1
                        st.msgs.append({"link": L["id"], "to": body["to"], "id": st.n, "body": x, "at": time.time()})
                    st.cv.notify_all()
                return self.out(200, {"ok": True, "n": len(ok)})
            if parts[3] == "recv":
                role, after, end = q.get("as", "ctl"), int(q.get("after", 0)), time.time() + min(10.0, float(q.get("wait", 8)))
                with st.cv:
                    if role == "tv":
                        L["seen"] = time.time()
                    st.msgs = [x for x in st.msgs if not (x["link"] == L["id"] and ((role == "tv" and x["to"] == "tv" and x["id"] <= after) or time.time() - x.get("at", 0) > 90))]
                    while True:
                        rows = [x for x in st.msgs if x["link"] == L["id"] and x["to"] == role and x["id"] > after]
                        if L["status"] != "linked":
                            return self.out(410, {"detail": "Forbindelsen til fjernsynet er lukket"})
                        if rows or time.time() >= end:
                            break
                        st.cv.wait(0.3)
                return self.out(200, {"msgs": [x["body"] for x in rows], "last": rows[-1]["id"] if rows else after, "online": time.time() - L["seen"] < 25})
            self.out(404, {"detail": "Findes ikke"})
    return H


def serve(st, port=0):
    s = ThreadingHTTPServer(("127.0.0.1", port), make(st))
    s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}"
