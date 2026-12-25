"""Skærm, mus og tastatur. De rene funktioner køres altid; den rigtige skærm kun, hvor der er en (Xvfb på Linux, Windows, Mac)."""
import os
import platform

import pytest

from jarvis_mac import desk as D


def test_parse_keys_is_the_same_wish_on_every_system():
    assert D.parse_keys("cmd+S", "Linux") == (["ctrl"], "s") and D.parse_keys("cmd+s", "Darwin") == (["cmd"], "s")
    assert D.parse_keys("ctrl+shift+Escape", "Windows") == (["ctrl", "shift"], "esc") and D.parse_keys("Enter", "Linux") == ([], "return")
    assert D.parse_keys("win", "Windows") == ([], "win") and D.parse_keys("ctrl++", "Linux") == (["ctrl"], "+") and D.parse_keys("+", "Linux") == ([], "+")
    for bad in ("", "hyper+s", "ctrl+hej"):
        with pytest.raises(D.DeskError):
            D.parse_keys(bad)


def test_pure_helpers(tmp_path):
    assert D.fit(3840, 2160, 1280) == (1280, 720) and D.fit(800, 600, 1280) == (800, 600)
    assert D.keysym("a") == 0x61 and D.keysym("æ") == 0xE6 and D.keysym("€") == 0x010020AC and D.keysym("\n") == 0xFF0D
    assert D.utf16("å") == [0xE5] and len(D.utf16("😀")) == 2
    (tmp_path / "org.gnome.gedit.desktop").write_text("[Desktop Entry]\nName=Text Editor\nName[da]=Tekstredigering\n")
    assert D.desktop_file("tekstredigering", [str(tmp_path)]).endswith("gedit.desktop") and D.desktop_file("Spotify", [str(tmp_path)]) == ""
    row = lambda x, w, t, line=1, conf=90: "\t".join(map(str, (5, 1, 1, 1, line, 1, x, 100, w, 20, conf, t)))  # noqa: E731
    els = D.parse_tsv("\n".join(["hoved", row(100, 40, "Log"), row(146, 30, "på"), row(600, 60, "Hjælp"), row(5, 9, "støj", 2, 10)]), 0.5)
    assert [(e["id"], e["text"]) for e in els] == [(1, "Log på"), (2, "Hjælp")] and els[0]["x"] == 69 and els[0]["y"] == 55


SCREEN = platform.system() != "Linux" or bool(os.environ.get("DISPLAY"))


@pytest.mark.skipif(not SCREEN, reason="ingen skærm")
def test_real_screen_and_mouse():
    d = D.desk()
    w, h = d.size()
    assert w > 300 and h > 200
    if platform.system() == "Darwin" and os.environ.get("CI"):
        pytest.skip("GitHubs Mac giver ikke lov til Skærmoptagelse")
    assert d.why() == ""
    jpg, jw, jh = d.grab(640)
    assert jpg[:2] == b"\xff\xd8" and jw <= 640 and abs(jw / jh - w / h) < 0.02 and D.jpeg_size(jpg) == (jw, jh)
    d.move(120, 90)
    d.move(200, 150)
    if platform.system() == "Windows":
        import ctypes
        from ctypes import wintypes
        p = wintypes.POINT()
        ctypes.windll.user32.GetCursorPos(ctypes.byref(p))
        assert abs(p.x - 200) <= 2 and abs(p.y - 150) <= 2
