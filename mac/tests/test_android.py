"""Android via ADB: kun godkendte telefoner, ingen shell-strenge, faste operationer – testet uden telefon (falsk adb)."""
import sys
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


MDNS = ("List of discovered mdns services\n"
        "adb-2B101FDH200A9F-xUjpbH\t_adb-tls-connect._tcp\t192.168.1.31:41234\n"
        "jarvis-ab12cd\t_adb-tls-pairing._tcp\t192.168.1.31:37099\n"
        "adb-OTHERPHONE77-Qq1Ww2\t_adb-tls-connect._tcp\t192.168.1.40:39999\n")


def test_mdns_parsing_stable_ids_and_qr_payload():
    rows = android.parse_mdns(MDNS)
    assert [r["type"] for r in rows] == ["connect", "pairing", "connect"] and rows[0]["address"] == "192.168.1.31:41234"
    assert android.stable_id("adb-2B101FDH200A9F-xUjpbH") == "2B101FDH200A9F" and android.stable_id("studio-x") == ""
    assert android.qr_payload("jarvis-ab12cd", "Xy7kQ2mN9p") == "WIFI:T:ADB;S:jarvis-ab12cd;P:Xy7kQ2mN9p;;"


def test_discover_finds_phones_by_itself_and_reconnects_approved_ones():
    calls = []
    c = ctx({"android_devices": ["2B101FDH200A9F"]}, outputs={"mdns services": MDNS, "devices -l": "List of devices attached\nR58USB01 device usb:1-1 model:Galaxy_S23\n"},
            calls=calls)
    ok, res, err = actions.execute("android_discover", {}, c)
    assert ok, err
    by = {p["id"]: p for p in res["phones"]}
    assert by["2B101FDH200A9F"]["approved"] and by["2B101FDH200A9F"]["transport"] == "wifi"
    assert not by["OTHERPHONE77"]["approved"]                                       # found, but never touched
    assert by["R58USB01"]["transport"] == "usb" and by["R58USB01"]["model"] == "Galaxy S23" and not by["R58USB01"]["approved"]
    assert ["/usr/bin/adb", "connect", "192.168.1.31:41234"] in calls                # approved phone reconnected by itself
    assert ["/usr/bin/adb", "connect", "192.168.1.40:39999"] not in calls


def test_qr_pairing_waits_for_the_phone_pairs_connects_and_remembers_stable_id():
    calls = []
    c = ctx({"android_devices": [], "_sleep": lambda s: None},
            outputs={"mdns services": MDNS, "pair 192.168.1.31:37099": "Successfully paired to 192.168.1.31:37099",
                     "-s 192.168.1.31:41234": "Pixel 8"}, calls=calls)
    ok, res, err = actions.execute("android_qr_pair", {"name": "jarvis-ab12cd", "password": "Xy7kQ2mN9p", "wait": 10}, c)
    assert ok, err
    assert res["id"] == "2B101FDH200A9F" and c.cfg["android_devices"] == ["2B101FDH200A9F"]
    assert ["/usr/bin/adb", "pair", "192.168.1.31:37099", "Xy7kQ2mN9p"] in calls and ["/usr/bin/adb", "connect", "192.168.1.31:41234"] in calls
    ok, _, err = actions.execute("android_qr_pair", {"name": "evil; reboot", "password": "x"}, c)
    assert not ok and "Ugyldig" in err
    # the phone moved to a new port: the stable id still finds it
    moved = MDNS.replace("41234", "45555")
    c2 = ctx({"android_devices": ["2B101FDH200A9F"]}, outputs={"mdns services": moved}, calls=calls)
    ok, _, err = actions.execute("android_launch", {"serial": "2B101FDH200A9F", "package": "com.spotify.music"}, c2)
    assert ok, err
    assert ["/usr/bin/adb", "connect", "192.168.1.31:45555"] in calls and calls[-1][2] == "192.168.1.31:45555"


def test_qr_pairing_times_out_honestly_and_usb_adopt_needs_allow():
    c = ctx({"android_devices": [], "_sleep": lambda s: None}, outputs={"mdns services": ""})
    ok, _, err = actions.execute("android_qr_pair", {"name": "jarvis-zz99zz", "password": "Abcdefgh12", "wait": 10}, c)
    assert not ok and "scannede ikke" in err
    c = ctx({"android_devices": []}, outputs={"devices -l": "List of devices attached\nR58USB01 unauthorized usb:1-1\n"})
    ok, _, err = actions.execute("android_adopt", {"id": "R58USB01"}, c)
    assert not ok and "Tillad" in err
    c = ctx({"android_devices": []}, outputs={"devices -l": "List of devices attached\nR58USB01 device usb:1-1 model:Galaxy_S23\n"})
    ok, res, err = actions.execute("android_adopt", {"id": "R58USB01"}, c)
    assert ok and c.cfg["android_devices"] == ["R58USB01"]


@pytest.mark.skipif(sys.platform == "win32", reason="Mac- og Linux-filen har Unix-rettigheder")
def test_platform_tools_are_fetched_by_themselves(tmp_path, monkeypatch):
    import io
    import zipfile

    def fake_download(url, dest):
        assert url == "https://dl.google.com/android/repository/platform-tools-latest-darwin.zip"
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("platform-tools/adb", "#!/bin/sh\n")
        dest.write_bytes(buf.getvalue())
    monkeypatch.setattr(android, "_download", fake_download)
    path = android.install_platform_tools(tmp_path, "Darwin")
    assert path.endswith("platform-tools/adb") and (tmp_path / "platform-tools" / "adb").stat().st_mode & 0o111
    assert not (tmp_path / "platform-tools.zip").exists()
