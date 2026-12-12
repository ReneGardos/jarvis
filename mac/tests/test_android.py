"""Android via ADB: kun godkendte telefoner, ingen shell-strenge, faste operationer – testet uden telefon (falsk adb)."""
import base64
import subprocess

import pytest

from jarvis_mac import actions, android
from jarvis_mac.actions import Ctx


def fake_runner(outputs: dict, calls: list):
    def run(args, input=None, timeout=30):
        calls.append(list(args))
        key = " ".join(args[1:4])
        out = next((v for k, v in outputs.items() if key.startswith(k)), "")
        if args[-1].endswith("screen.png") and args[1:4] == ["-s", "192.168.1.20:5555", "pull"]:
            open(args[-1], "wb").write(b"\x89PNGdata")
        return subprocess.CompletedProcess(args, 0, out, "")
    return run


def ctx(cfg_extra=None, outputs=None, calls=None):
    cfg = {"android": True, "android_devices": ["192.168.1.20:5555"], "adb_path": "/usr/bin/adb", "enabled": [], "_test": True}
    cfg.update(cfg_extra or {})
    return Ctx(cfg=cfg, run=fake_runner(outputs or {}, calls if calls is not None else []))


def test_parse_devices_and_battery():
    out = "List of devices attached\n192.168.1.20:5555 device product:x model:Pixel_8 device:shiba transport_id:1\nR58M unauthorized usb:1-1\n"
    rows = android.parse_devices(out)
    assert rows[0] == {"serial": "192.168.1.20:5555", "state": "device", "model": "Pixel 8", "transport": "wifi"}
    assert rows[1]["state"] == "unauthorized" and rows[1]["transport"] == "usb"
    assert android.parse_battery("  AC powered: false\n  USB powered: true\n  level: 81\n") == {"level": 81, "charging": True}


def test_text_is_escaped_and_dangerous_text_refused():
    assert android.input_text_arg("hej med dig") == "hej%smed%sdig"
    for bad in ("a; rm -rf /", "$(reboot)", "x`id`", "a|b", 'say "hi"'):
        with pytest.raises(android.AdbError):
            android.input_text_arg(bad)


def test_only_approved_phones_and_safe_paths():
    with pytest.raises(android.AdbError, match="ikke godkendt"):
        android.check_serial("10.0.0.9:5555", ["192.168.1.20:5555"])
    with pytest.raises(android.AdbError):
        android.check_serial("x; reboot", ["x; reboot"])
    assert android.check_pull("/sdcard/DCIM/Camera/a.jpg")
    for bad in ("/data/data/com.bank/db", "/sdcard/DCIM/../../data/x", "/sdcard/Android/obb"):
        with pytest.raises(android.AdbError):
            android.check_pull(bad)


def test_actions_disabled_unless_android_turned_on():
    ok, _, err = actions.execute("android_devices", {}, ctx({"android": False}))
    assert not ok and "slået fra" in err


def test_launch_input_and_screenshot_use_argument_lists():
    calls = []
    c = ctx(calls=calls)
    ok, res, err = actions.execute("android_launch", {"serial": "192.168.1.20:5555", "package": "com.spotify.music"}, c)
    assert ok, err
    assert calls[-1][:5] == ["/usr/bin/adb", "-s", "192.168.1.20:5555", "shell", "monkey"]
    ok, _, err = actions.execute("android_input", {"serial": "192.168.1.20:5555", "kind": "text", "text": "hej René"}, c)
    assert ok and calls[-1][-1] == "hej%sRené"
    ok, _, err = actions.execute("android_input", {"serial": "192.168.1.20:5555", "kind": "key", "key": "home"}, c)
    assert ok and calls[-1][-1] == "KEYCODE_HOME"
    ok, _, err = actions.execute("android_launch", {"serial": "192.168.1.20:5555", "package": "com.x; reboot"}, c)
    assert not ok and "Ugyldigt" in err
    ok, res, err = actions.execute("android_screenshot", {"serial": "192.168.1.20:5555"}, c)
    assert ok, err
    assert base64.b64decode(res["image"]) == b"\x89PNGdata"
    # never a free-form shell string anywhere
    assert all(isinstance(a, str) and ";" not in a for call in calls for a in call)


def test_connect_adds_phone_and_notifications_need_opt_in():
    c = ctx({"android_devices": []}, outputs={"connect 10.0.0.5:4444": "connected to 10.0.0.5:4444"})
    ok, res, err = actions.execute("android_connect", {"host_port": "10.0.0.5:4444"}, c)
    assert ok, err
    assert c.cfg["android_devices"] == ["10.0.0.5:4444"]
    ok, _, err = actions.execute("android_notifications", {"serial": "10.0.0.5:4444"}, c)
    assert not ok and "slået fra" in err
    out = 'NotificationRecord(pkg=com.whatsapp ... android.title=String (Mor) android.text=String (hemmelig tekst)'
    assert android.parse_notifications(out) == [{"app": "com.whatsapp", "title": "Mor"}]


def test_forget_removes_phone_from_allow_list():
    calls = []
    c = ctx(calls=calls)
    ok, res, err = actions.execute("android_forget", {"serial": "192.168.1.20:5555"}, c)
    assert ok, err
    assert c.cfg["android_devices"] == [] and calls[-1][1:] == ["disconnect", "192.168.1.20:5555"]
    ok, _, err = actions.execute("android_info", {"serial": "192.168.1.20:5555"}, c)
    assert not ok and "ikke godkendt" in err
