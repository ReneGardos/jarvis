"""Kører den RIGTIGE installation (get.sh / get.ps1) mod en testserver og tjekker, at computeren selv melder sig, viser skærmen live og adlyder.
Brug:  python lite/tests/styring_install.py <kommando …>"""
import json, os, pathlib, subprocess, sys, time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import styring_server as F

st = F.State()
got = {"claim": None, "next": 0, "results": [], "hb": None}
todo = [{"id": 1, "action": "remote_start", "args": {"session": 1, "control": True, "who": "Test"}, "risk": 3}, {"id": 2, "action": "battery", "args": {}, "risk": 0}]
st.sessions[1] = {"id": 1, "device_id": 1, "status": "open", "controller": "c", "controller_name": "", "reason": "", "seen": {}}
Base = F.make(st)


class H(Base):
    def api(self, m, u, body):
        p = u.path
        if p == "/api/device/claim":
            got["claim"] = body
            return self.out(200, {"token": "jdv_test", "device_id": 1, "name": body["name"]})
        if p == "/api/device/next":
            got["next"] += 1
            time.sleep(0.3)
            r = [todo.pop(0)] if todo else []
            return self.out(200, r)
        if p.endswith("/result"):
            got["results"].append((p, body))
            return self.out(200, {"ok": True})
        if p == "/api/device/heartbeat":
            got["hb"] = body or got["hb"]
            return self.out(200, {"ok": True, "latest": ""})
        self.out(200, {})


F.make = lambda s: H
_, base = F.serve(st)
env = {**os.environ, "JARVIS_SERVER": base, "JARVIS_PACKAGE": str(HERE.parent.parent / "mac"), "JARVIS_UDEN_TESSERACT": "1"}
subprocess.run(sys.argv[1:], env=env, check=True, timeout=600)


def until(fn, what, t=60):
    end = time.time() + t
    while time.time() < end:
        if fn():
            return print("✓", what)
        time.sleep(0.2)
    log = pathlib.Path.home() / ".jarvis-mac" / "run.log"
    raise SystemExit(f"FEJL: {what}\n{got}\n{log.read_text()[-3000:] if log.exists() else ''}")


assert got["claim"]["code"] == "KODE1234", got
until(lambda: got["hb"] and "remote_start" in got["hb"]["capabilities"], "hjælperen startede selv og kan vise skærmen")
agent = None
if sys.platform == "darwin":
    # En ny Mac siger nej, til ejeren har slået python til: appen skal have den rigtige forklaring. Derefter køres hjælperen fra en proces, der HAR tilladelsen.
    until(lambda: got["results"], "Mac'en svarer")
    if not got["results"][0][1]["ok"]:
        assert "Skærmoptagelse" in got["results"][0][1]["error"], got["results"]
        print("✓ uden tilladelse får appen besked om præcis, hvad der skal slås til")
        home = pathlib.Path.home()
        subprocess.run(["launchctl", "unload", str(home / "Library/LaunchAgents/dk.jarvis.mac.plist")]); time.sleep(3)
        got["results"].clear()
        todo[:] = [{"id": 3, "action": "remote_start", "args": {"session": 1, "control": True, "who": "Test"}, "risk": 3}, {"id": 4, "action": "battery", "args": {}, "risk": 0}]
        agent = subprocess.Popen([sys.executable, "-m", "jarvis_mac", "run"])
        import atexit; atexit.register(agent.kill)
until(lambda: st.frame, "skærmen kommer live")
until(lambda: len(got["results"]) >= 2, "handlinger udføres, mens skærmen er live")
assert all(b["ok"] for _, b in got["results"]), got["results"]
n, last = st.n, 0.0


def click():                                   # skrivebordet kan være et øjeblik om at starte: prøv igen, til menuen kommer
    global last
    if time.time() - last > 3:
        last = time.time()
        st.queue.extend([{"k": "move", "x": 0.3, "y": 0.3}, {"k": "click", "x": 0.5, "y": 0.5, "b": "right"}])
    return st.n > n


until(click, "et højreklik kan ses på skærmen")
st.sessions[1].update(status="closed", reason="test")
print("ALT OK", json.dumps(got["claim"], ensure_ascii=False)[:300])
