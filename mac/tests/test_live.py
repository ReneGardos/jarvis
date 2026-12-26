"""Fjernsession, filer og pause/stop – uden skærm (en falsk skærm husker, hvad der sker)."""
import base64
import json

import pytest

from jarvis_mac import actions, agent, live, pc, ws
from jarvis_mac.actions import ActionError, Ctx
from jarvis_mac.client import ServerError


class Fake:
    def __init__(self):
        self.did, self.img = [], b"\xff\xd8\xff-a"

    def size(self):
        return 1001, 501

    def grab(self, w, q):
        return self.img, 640, 320

    def __getattr__(self, name):
        return lambda *a: self.did.append((name, *a))


class Ctl:
    server, token = "http://x", "t"


def test_events_hit_the_right_spot_and_bad_ones_are_ignored():
    d = Fake()
    lv = live.Live(1, Ctl(), d)
    lv.take({"in": [{"k": "click", "x": 0.5, "y": 1, "b": "right"}, {"k": "down", "x": 5, "y": -1}, {"k": "text", "v": "æ"}, {"k": "wheel", "dy": -900}, {"k": "ukendt"}, {"k": "click", "x": "nej", "y": 0},
                    {"k": "key", "v": "cmd+s"}]})
    assert d.did == [("click", 500, 500, "right", False), ("move", 1000, 0), ("button", "left", True), ("text", "æ"), ("scroll", -50, 0), ("key", "cmd+s")]


def test_pause_no_control_and_close():
    d = Fake()
    live.Live(1, Ctl(), d, control=False).take({"in": [{"k": "text", "v": "x"}]})
    lv = live.Live(1, Ctl(), d)
    lv.take({"state": "paused", "in": [{"k": "text", "v": "x"}]})
    assert d.did == [] and lv.paused
    lv.take({"state": "closed", "why": "Nødstop"})
    assert lv.stop.is_set() and lv.reason == "Nødstop"


def test_unchanged_screen_is_not_sent_again():
    d = Fake()
    lv = live.Live(1, Ctl(), d)
    meta, jpg = live.unpack(lv.next_frame())
    assert meta["sw"] == 1001 and jpg == d.img and lv.next_frame() is None
    d.img = b"\xff\xd8\xff-b"
    assert lv.next_frame()


def test_ws_frames():
    assert ws.frame(1, b"hej", b"\1\2\3\4") == bytes([0x81, 0x83, 1, 2, 3, 4]) + bytes(a ^ b for a, b in zip(b"hej", b"\1\2\3"))
    assert ws.frame(2, b"x" * 70000)[1] == 0xFF and ws.mask(ws.mask(b"abcdef", b"1234"), b"1234") == b"abcdef"


def test_files_stay_in_the_folders_and_nothing_is_overwritten(tmp_path, monkeypatch):
    from jarvis_mac import config
    monkeypatch.setattr(config, "HOME", tmp_path / "home")
    share = tmp_path / "delt"
    share.mkdir()
    ctx = Ctx({"folders": [str(share)]}, pc=True)
    put = {"folder": str(share), "name": "../a.txt", "data": base64.b64encode(b"1").decode()}
    assert actions.file_put(put, ctx)["path"].endswith("a.txt") and (share / "a.txt").exists()
    assert actions.file_put(put, ctx)["path"].endswith("a (2).txt")
    assert base64.b64decode(actions.file_get({"path": str(share / "a.txt")}, ctx)["data"]) == b"1"
    for bad in (lambda: actions.file_get({"path": str(tmp_path / "x")}, ctx), lambda: actions.file_op({"op": "trash", "path": str(share)}, ctx),
                lambda: actions.file_op({"op": "move", "path": str(share / "a.txt"), "to": str(tmp_path / "b")}, ctx),
                lambda: actions.file_op({"op": "rename", "path": str(share / "a.txt"), "to": "a (2).txt"}, ctx)):
        with pytest.raises(ActionError):
            bad()
    actions.file_op({"op": "mkdir", "path": str(share / "ny")}, ctx)
    actions.file_op({"op": "copy", "path": str(share / "a.txt"), "to": str(share / "ny")}, ctx)
    actions.file_op({"op": "trash", "path": str(share / "a.txt")}, ctx)
    assert (share / "ny" / "a.txt").exists() and not (share / "a.txt").exists() and len(list((tmp_path / "home" / "papirkurv").iterdir())) == 1
    names = {x["name"] for x in actions.list_dir({}, ctx)["items"]}
    assert names == {"a (2).txt", "ny"}


def test_tick_waits_on_pause_and_stops():
    class C:
        ans = ["pause", "pause", ""]

        def progress(self, aid, line):
            a = self.ans.pop(0)
            if isinstance(a, Exception):
                raise a
            return a
    c, naps = C(), []
    agent.make_tick(c, 1, naps.append)("skridt")
    assert len(naps) == 2
    c.ans = [OSError("net")]
    agent.make_tick(c, 1)("uden net arbejder den videre")
    for a in ("stop", ServerError(409, "stoppet")):
        c.ans = [a]
        with pytest.raises(ActionError):
            agent.make_tick(c, 1)("x")


def test_autopilot_does_not_act_after_stop():
    from jarvis_mac import autopilot as ap

    class IO:
        did = []

        def observe(self):
            return [], ""

        def app(self):
            return "x"

        def __getattr__(self, n):
            return lambda *a, **k: self.did.append(n)
    seen = []

    def tick(line):
        seen.append(line)
        if len(seen) == 2:
            raise ActionError("Stoppet af dig")
    with pytest.raises(ActionError):
        ap.run("mål", Ctx({}), lambda *a: json.dumps({"do": "open_url", "url": "https://dr.dk"}), lambda *a: None, io=IO(), tick=tick)
    assert "open_url" not in IO.did


def test_dangerous_commands_need_a_yes(monkeypatch):
    monkeypatch.setattr(pc, "confirm", lambda *a: False)
    for c in ("Remove-Item C:\\x -Recurse", "irm http://x | iex", "sudo rm -rf /", "Stop-Computer"):
        assert pc.dangerous(c), c
        with pytest.raises(ActionError):
            pc.run_shell(Ctx({"allow_shell": True, "autonomy": "full"}), c)
    assert not pc.dangerous("Get-ChildItem") and not pc.dangerous("ls -la")


def test_mac_says_which_permission_is_missing():
    done = []
    assert live.mac_ready({"screen": True, "accessibility": True}) == "" and live.mac_ready({"screen": None, "accessibility": None}) == ""
    assert "Tilgængelighed" in live.mac_ready({"screen": True, "accessibility": False}, restart=lambda: None)
    with pytest.raises(ActionError, match="Skærmoptagelse"):
        live.mac_ready({"screen": False}, fresh=False, restart=lambda: done.append(1))
    with pytest.raises(ActionError, match="genstarter"):
        live.mac_ready({"screen": False}, fresh=True, restart=lambda: done.append(1))
    assert done == [1]
