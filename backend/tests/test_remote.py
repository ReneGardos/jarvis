"""Rene funktioner i fjernstyringen (uden database)."""
import pytest

from app.services import devices as dv
from app.services import remote as R


def test_events_are_cleaned():
    ev = R.clean_events([{"k": "click", "x": 2, "y": -1, "b": "right", "evil": 1}, {"k": "click"}, {"k": "text", "v": "x" * 9000}, {"k": "text"}, {"k": "exec", "v": "rm"}, "nej",
                         {"k": "wheel", "dy": 1e9}, {"k": "move", "x": "a", "y": 1}, {"k": "wheel", "dy": float("inf")}])
    assert ev[0] == {"k": "click", "x": 1.0, "y": 0.0, "b": "right"} and len(ev[1]["v"]) == 4000 and ev[2] == {"k": "wheel", "dy": 50} and len(ev) == 3
    assert R.clean_events({"k": "click"}) == []


def test_frames():
    m, j = R.unpack(R.pack({"n": 1}, b"\xff\xd8\xff.."))
    assert m == {"n": 1} and j == b"\xff\xd8\xff.."
    for bad in (b"", b"\0\0\0\xff{}", R.pack({}, b"<svg onload=x>"), R.pack([1])):  # type: ignore[arg-type]
        with pytest.raises(ValueError):
            R.unpack(bad)


def test_permissions():
    assert all(R.perms(None).values()) and R.allowed({}, "shell")
    s = {"perm": {"terminal": False, "control": False}}
    assert not R.allowed(s, "shell") and not R.allowed(s, "click") and R.allowed(s, "look") and R.allowed(s, "net_scan")
    assert set(R.ACTION_PERM) <= set(dv.ACTIONS) and set(R.ACTION_PERM.values()) <= set(R.PERMS)


def test_step_prompt_fits_the_system():
    txt = lambda p: dv.step_messages("mål", "", [], [], 1, 3, p)[0]["content"]  # noqa: E731
    assert "(Mac)" in txt("mac") and "cmd+l" in txt("mac") and "ctrl+l" in txt("windows") and "PowerShell" in txt("windows") and "bash" in txt("linux")
