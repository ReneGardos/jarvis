"""Jarvis til Mac – logik testet med en falsk kommandokører (kører også på Linux/CI)."""
import os
import subprocess
from pathlib import Path

import pytest

from jarvis_mac import actions as A
from jarvis_mac import comfy, config, voice
from jarvis_mac.agent import handle_batch


class Runner:
    def __init__(self, outputs=None, fail=()):
        self.calls, self.outputs, self.fail = [], outputs or {}, set(fail)

    def __call__(self, args, input=None, timeout=30):
        self.calls.append((args, input))
        key = args[0] if args[0] != "osascript" else args[2]
        if args[0] in self.fail:
            return subprocess.CompletedProcess(args, 1, "", f"{args[0]} nægtet")
        for k, v in self.outputs.items():
            if key.startswith(k) or args[0] == k:
                return subprocess.CompletedProcess(args, 0, v, "")
        return subprocess.CompletedProcess(args, 0, "", "")


def ctx(tmp_path=None, **cfg):
    base = {**config.DEFAULTS, **cfg}
    if tmp_path is not None:
        base["folders"] = [str(tmp_path)]
    r = cfg.pop("runner", None) or Runner()
    return A.Ctx(base, run=r), r


def test_applescript_quoting_blocks_injection():
    assert A.q('Hej "verden" \\ ') == '"Hej \\"verden\\" \\\\ "'
    c, r = ctx()
    ok, _, _ = A.execute("notify", {"text": 'x" & do shell script "rm -rf ~', "title": "T"}, c)
    assert ok
    script = r.calls[0][0][2]
    assert 'do shell script "rm' not in script.replace('\\"', "")   # forsøget er en del af teksten, ikke kode


def test_hotkeys():
    assert A.hotkey_script("cmd+s") == 'tell application "System Events" to keystroke "s" using {command down}'
    assert A.hotkey_script("cmd+shift+return").endswith("key code 36 using {command down, shift down}")
    assert A.hotkey_script("esc") == 'tell application "System Events" to key code 53'
    with pytest.raises(A.ActionError):
        A.hotkey_script("hyper+x")
    with pytest.raises(A.ActionError):
        A.hotkey_script("cmd+banana")


def test_files_only_in_allowed_folders(tmp_path):
    (tmp_path / "noter.txt").write_text("Tilbud: 12.000 kr")
    (tmp_path / "sub").mkdir()
    c, _ = ctx(tmp_path)
    ok, res, _ = A.execute("read_file", {"path": str(tmp_path / "noter.txt")}, c)
    assert ok and "12.000" in res["text"]
    ok, res, _ = A.execute("list_dir", {"path": str(tmp_path)}, c)
    assert [i["name"] for i in res["items"]] == ["sub", "noter.txt"]
    ok, _, err = A.execute("read_file", {"path": "/etc/passwd"}, c)
    assert not ok and "ikke tilladt" in err
    ok, _, err = A.execute("read_file", {"path": str(tmp_path / ".." / "x")}, c)
    assert not ok
    link = tmp_path / "ud"
    os.symlink("/etc", link)
    ok, _, err = A.execute("list_dir", {"path": str(link)}, c)
    assert not ok and "ikke tilladt" in err        # symlinks ud af mappen afvises


def test_shell_is_off_by_default_and_needs_local_yes():
    c, r = ctx()
    ok, _, err = A.execute("shell", {"command": "ls"}, c)
    assert not ok and "slået fra" in err and not r.calls
    r = Runner(outputs={'display dialog': "button returned:Afvis"})
    c, _ = ctx(allow_shell=True, runner=r)
    ok, _, err = A.execute("shell", {"command": "ls"}, c)
    assert not ok and "Afvist" in err and not any(call[0][0] == "/bin/zsh" for call in r.calls)
    r = Runner(outputs={'display dialog': "button returned:Tillad, gave up:false", "/bin/zsh": "fil.txt"})
    c, _ = ctx(allow_shell=True, runner=r)
    ok, res, _ = A.execute("shell", {"command": "ls"}, c)
    assert ok and res["stdout"] == "fil.txt"


def test_disabled_action_and_unknown_and_errors():
    c, _ = ctx(enabled=["say"])
    assert A.execute("open_app", {"name": "Safari"}, c)[2].endswith("slået fra på denne Mac")
    assert "Ukendt" in A.execute("format_disk", {}, c)[2]
    c, _ = ctx(runner=Runner(fail=["open"]))
    ok, _, err = A.execute("open_app", {"name": "Findes Ikke"}, c)
    assert not ok and "nægtet" in err
    ok, _, err = A.execute("open_url", {"url": "file:///etc"}, c)
    assert not ok


def test_look_reports_permission_problem_honestly():
    r = Runner(outputs={'tell application "System Events" to get': "Safari"}, fail=["screencapture"])
    c, _ = ctx(runner=r)
    ok, res, _ = A.execute("look", {}, c)
    assert ok and res["app"] == "Safari" and "Skærmoptagelse" in res["note"] and "image" not in res


def test_media_prefers_spotify_and_volume_clamped():
    r = Runner(outputs={"tell application \"System Events\" to get name of every": "Finder, Spotify"})
    c, _ = ctx(runner=r)
    ok, res, _ = A.execute("media", {"command": "next"}, c)
    assert ok and res["player"] == "Spotify" and 'tell application "Spotify" to next track' in r.calls[-1][0][2]
    ok, res, _ = A.execute("volume", {"level": 250}, c)
    assert res["level"] == 100


def test_batch_reports_each_result():
    class FakeClient:
        def __init__(self):
            self.reports = []

        def report(self, aid, ok, result, err=""):
            self.reports.append((aid, ok, err))
    fc = FakeClient()
    c, _ = ctx(enabled=["say", "notify"])
    n = handle_batch(fc, [{"id": 1, "action": "say", "args": {"text": "Hej"}}, {"id": 2, "action": "shell", "args": {}}], c)
    assert n == 2 and fc.reports[0] == (1, True, "") and fc.reports[1][1] is False


def test_config_file_is_private(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "HOME", tmp_path / "h")
    monkeypatch.setattr(config, "FILE", tmp_path / "h" / "config.json")
    config.save({**config.DEFAULTS, "token": "jdv_x"})
    if os.name != "nt":                      # på Windows beskytter brugermappens egne rettigheder filen
        assert oct(os.stat(config.FILE).st_mode)[-3:] == "600"
    assert config.load()["token"] == "jdv_x"
    assert "shell" not in config.capabilities(config.load())
    assert "shell" in config.capabilities({**config.load(), "allow_shell": True})


def test_voice_local_commands_and_silence():
    assert voice.local_command("Hey Jarvis, åbn Spotify") == ("open_app", {"name": "Spotify"})
    assert voice.local_command("åbn dr.dk") == ("open_url", {"url": "https://dr.dk"})
    assert voice.local_command("sæt lyden til 40") == ("volume", {"level": 40})
    assert voice.local_command("næste sang") == ("media", {"command": "next"})
    assert voice.local_command("hvad er klokken?") == ("_time", {})
    assert voice.local_command("hvordan bliver vejret i morgen") is None
    assert voice.end_of_speech([0.0] * 60)                      # intet sagt i ~5 s
    assert not voice.end_of_speech([900.0] * 5 + [0.0] * 5)     # kort pause → lyt videre
    assert voice.end_of_speech([900.0] * 5 + [0.0] * 16)        # pause på 1,2 s → færdig
    assert voice.spoken_reply("open_app", {"name": "Mail"}, True) == "Åbner Mail."
    assert voice.spoken_reply("x", {}, False, "nej").startswith("Det kunne jeg ikke")
    wav = voice.to_wav(voice.pcm_from_floats([0, 1000, -1000]))
    assert wav[:4] == b"RIFF" and voice.rms([3, 4]) == pytest.approx(3.5355, 0.01)


def test_ollama_absent_returns_none(monkeypatch):
    monkeypatch.setattr(voice, "OLLAMA", "http://127.0.0.1:9")   # intet lytter her
    assert voice.ask_ollama("hej", [], "llama3.2", timeout=1) is None


def test_comfy_workflow_shape():
    wf = comfy.workflow("En tømrer på et tag ved solnedgang", "sdxl.safetensors", 768, 512, seed=7)
    assert wf["4"]["inputs"]["ckpt_name"] == "sdxl.safetensors"
    assert wf["5"]["inputs"]["width"] == 768 and wf["3"]["inputs"]["seed"] == 7
    assert wf["6"]["inputs"]["text"].startswith("En tømrer")
    c, _ = ctx(comfy_url="http://evil.example.com")
    ok, _, err = A.execute("generate_image", {"prompt": "x"}, c)
    assert not ok and "lokalt" in err


def test_cli_status_without_pairing(tmp_path, monkeypatch, capsys):
    from jarvis_mac.__main__ import main
    monkeypatch.setattr(config, "FILE", Path(tmp_path) / "none.json")
    assert main(["status"]) == 0
    assert "Parret: nej" in capsys.readouterr().out


def test_home_assistant(monkeypatch):
    states = [{"entity_id": "light.stue", "state": "on", "attributes": {"friendly_name": "Stue"}},
              {"entity_id": "sensor.temp", "state": "21.5", "attributes": {"friendly_name": "Temperatur", "unit_of_measurement": "°C"}},
              {"entity_id": "automation.x", "state": "on", "attributes": {}}]
    assert A.ha_brief(states) == [{"id": "light.stue", "name": "Stue", "state": "on"},
                                  {"id": "sensor.temp", "name": "Temperatur", "state": "21.5 °C"}]
    assert [e["id"] for e in A.ha_brief(states, "stue")] == ["light.stue"]
    c, _ = ctx()
    ok, _, err = A.execute("ha_states", {}, c)
    assert not ok and "ikke sat op" in err
    calls = []
    monkeypatch.setattr(A, "_ha", lambda ctx, m, p, b=None: calls.append((m, p, b)) or [{"entity_id": "light.stue"}])
    ok, res, _ = A.execute("ha_service", {"domain": "light", "service": "turn_on", "entity_id": "light.stue",
                                          "data": '{"brightness_pct": 40}'}, c)
    assert ok and calls[-1] == ("POST", "/api/services/light/turn_on", {"brightness_pct": 40, "entity_id": "light.stue"})
    ok, _, err = A.execute("ha_service", {"domain": "shell_command", "service": "x"}, c)
    assert not ok and "blokeret" in err
    ok, _, err = A.execute("ha_service", {"domain": "light", "service": "turn_on; rm"}, c)
    assert not ok


def test_browser_task_guards_and_settings(monkeypatch):
    import builtins
    import pytest
    from jarvis_mac import browseruse as bu
    with pytest.raises(bu.BrowserTaskError, match="køb"):
        bu.check_task("Køb billigste flybillet til Rom og betal med mit kort")
    with pytest.raises(bu.BrowserTaskError):
        bu.check_task("Log ind med min adgangskode på netbank")
    assert bu.check_task("Find åbningstiderne for genbrugspladsen i Odense").startswith("Find")
    assert bu.llm_settings({"ollama_model": "qwen2.5:14b"}) == {"model": "qwen2.5:14b", "base_url": "http://localhost:11434/v1", "api_key": "ollama"}
    assert bu.domains({"allowed_domains": "odense.dk, *.odense.dk, ikke et domæne, javascript:alert(1)"}) == ["odense.dk", "*.odense.dk"]
    # uden pakken: tydelig besked, og der spørges ikke på Mac'en
    real = builtins.__import__

    def fake_import(name, *a, **k):
        if name == "browser_use":
            raise ImportError("no")
        return real(name, *a, **k)
    monkeypatch.setattr(builtins, "__import__", fake_import)
    asked = []
    with pytest.raises(bu.BrowserTaskError, match="install.sh --browser"):
        bu.run({"task": "Find åbningstider på odense.dk"}, {}, lambda t: asked.append(t) or True)
    assert asked == []
    with pytest.raises(bu.BrowserTaskError, match="https"):
        bu.run({"task": "Find åbningstider", "start_url": "http://x.dk"}, {}, lambda t: True)


def test_browser_task_is_off_by_default_and_registered():
    from jarvis_mac import actions, config
    assert "browser_task" in actions.HANDLERS
    assert "browser_task" not in config.DEFAULT_ENABLED
    ok, _, err = actions.execute("browser_task", {"task": "x"}, actions.Ctx(cfg=config.DEFAULTS) if hasattr(actions, "Ctx") else None)
    assert not ok and "slået fra" in err


# ------------------------------------------------------------------ 4.4 SMS og e-Boks
def test_sms_contacts_and_attributed_body():
    from jarvis_mac.actions import apple_time, norm_contact, text_from_attributed
    assert norm_contact("12 34 56 78") == "+4512345678"
    assert norm_contact("0045 12345678") == "+4512345678"
    assert norm_contact("Lone@Mail.dk") == "lone@mail.dk"
    blob = b"\x04\x0bstreamtyped\x81\xe8\x03\x84\x01@\x84\x84\x84\x12NSAttributedString\x00\x84\x84\x08NSObject\x00\x85\x92\x84\x84\x84\x08NSString\x01\x94\x84\x01+\x05Hej !\x86"
    assert text_from_attributed(blob) == "Hej !"
    assert text_from_attributed(None) == ""
    assert apple_time(0) == "" and apple_time(700000000).startswith("2023")


def test_sms_read_from_messages_db(tmp_path):
    import sqlite3
    from jarvis_mac.actions import Ctx, execute
    db = tmp_path / "chat.db"
    con = sqlite3.connect(db)
    con.executescript("""CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
      CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, attributedBody BLOB, is_from_me INT, is_read INT, date INT, handle_id INT, item_type INT);
      INSERT INTO handle VALUES (1, '+4512345678'), (2, '+4587654321');
      INSERT INTO message VALUES (1, 'Kommer I kl. 8 i morgen?', NULL, 0, 0, 700000000000000000, 1, 0);
      INSERT INTO message VALUES (2, 'Ja tak', NULL, 1, 1, 700000100000000000, 1, 0);
      INSERT INTO message VALUES (3, 'Andet', NULL, 0, 1, 700000200000000000, 2, 0);""")
    con.commit(); con.close()
    cfg = {"enabled": [], "messages": True, "messages_db": str(db)}
    ok, res, err = execute("sms_read", {"limit": 10}, Ctx(cfg))
    assert ok, err
    assert [m["text"] for m in res["messages"]] == ["Andet", "Ja tak", "Kommer I kl. 8 i morgen?"]
    ok, res, _ = execute("sms_read", {"unread": "true"}, Ctx(cfg))
    assert [m["text"] for m in res["messages"]] == ["Kommer I kl. 8 i morgen?"]
    ok, res, _ = execute("sms_read", {"contact": "87654321"}, Ctx(cfg))
    assert [m["contact"] for m in res["messages"]] == ["+4587654321"]
    ok, _, err = execute("sms_read", {}, Ctx({"enabled": []}))
    assert not ok and "slået fra" in err                      # SMS er slået fra som standard


def test_sms_send_confirms_unless_auto_contact():
    from jarvis_mac.actions import Ctx, execute
    calls = []

    def run(args, input=None, timeout=30):
        calls.append(args)
        import subprocess
        if "display dialog" in " ".join(args):
            return subprocess.CompletedProcess(args, 1, "", "User canceled")   # brugeren siger nej
        return subprocess.CompletedProcess(args, 0, "", "")
    cfg = {"enabled": [], "messages": True, "sms_auto_contacts": ["12345678"]}
    ok, res, err = execute("sms_send", {"to": "+45 12 34 56 78", "text": "Det passer fint, vi ses kl. 8"}, Ctx(cfg, run))
    assert ok and res["auto"] and not any("display dialog" in " ".join(c) for c in calls)
    assert "Messages" in calls[-1][-1] and 'participant "+4512345678"' in calls[-1][-1]
    ok, _, err = execute("sms_send", {"to": "87654321", "text": "Hej"}, Ctx(cfg, run))
    assert not ok and "Afvist" in err


def test_eboks_reads_folder(tmp_path):
    import os
    from jarvis_mac.actions import Ctx, execute
    (tmp_path / "Skat").mkdir()
    (tmp_path / "Skat" / "brev.txt").write_text("Årsopgørelse 2026. Restskat: 1.200 kr.")
    old = tmp_path / "gammel.txt"
    old.write_text("gammel")
    os.utime(old, (0, 0))
    ok, res, err = execute("eboks_list", {"days": 30}, Ctx({"enabled": [], "eboks_folder": str(tmp_path)}))
    assert ok, err
    assert [l["file"] for l in res["letters"]] == ["brev.txt"] and "Restskat" in res["letters"][0]["text"]
    ok, res, _ = execute("eboks_list", {"query": "faktura"}, Ctx({"enabled": [], "eboks_folder": str(tmp_path)}))
    assert res["letters"] == []
    ok, _, err = execute("eboks_list", {}, Ctx({"enabled": [], "eboks_folder": str(tmp_path / "findes-ikke")}))
    assert not ok and "e-Boks-mappe" in err


# ---------------------------------------------------------------- Røst (naturlig dansk stemme)
from jarvis_mac import roest as R


def test_roest_split_text_keeps_sentences_short():
    t = "Hej René. Klokken er 8.30, og du har tre møder i dag! " + "ord " * 80
    parts = R.split_text(t, 120)
    assert parts[0] == "Hej René." and parts[1].startswith("Klokken er 8.30")
    assert all(len(p) <= 120 for p in parts) and len(parts) > 3
    assert R.split_text("   ") == []


def test_roest_wav_is_valid():
    w = R.wav_bytes([0.0, 0.5, -0.5, 2.0], 24000)
    assert w[:4] == b"RIFF" and w[8:12] == b"WAVE" and len(w) == 44 + 8
    import struct
    assert struct.unpack("<I", w[24:28])[0] == 24000
    assert struct.unpack("<h", w[50:52])[0] == 32767       # klippes til 1.0


def test_roest_action_only_when_enabled_and_honest_when_missing(monkeypatch):
    assert "speak_audio" not in config.capabilities({**config.DEFAULTS})
    c, _ = ctx(roest=True)
    assert "speak_audio" in config.capabilities(c.cfg)
    monkeypatch.setattr(R, "installed", lambda: False)
    ok, _, err = A.execute("speak_audio", {"text": "Hej"}, c)
    assert not ok and "install.sh --roest" in err


def test_roest_action_returns_audio(monkeypatch):
    class Fake:
        kind = "350m"
        def speak(self, text):
            return R.wav_bytes([0.0] * 10, 24000), 24000, 0.2
    monkeypatch.setattr(R, "installed", lambda: True)
    monkeypatch.setattr(R, "engine", lambda cfg: Fake())
    c, _ = ctx(roest=True)
    ok, res, err = A.execute("speak_audio", {"text": "Hej René"}, c)
    assert ok, err
    assert res["audio"].startswith("data:audio/wav;base64,") and res["rate"] == 24000 and res["voice"] == "roest-350m"


def test_say_falls_back_to_macos_voice_without_roest(monkeypatch):
    monkeypatch.setattr(R, "installed", lambda: False)
    c, r = ctx()
    ok, res, _ = A.execute("say", {"text": "Hej"}, c)
    assert ok and res == {"said": True} and r.calls[0][0][0] == "say"


def test_home_overview_camera_and_security(monkeypatch):
    states = [
        {"entity_id": "camera.hoveddor", "state": "idle", "attributes": {"friendly_name": "Hoveddør"}},
        {"entity_id": "camera.have", "state": "recording", "attributes": {"friendly_name": "Have"}},
        {"entity_id": "alarm_control_panel.hus", "state": "disarmed", "attributes": {"friendly_name": "Alarm"}},
        {"entity_id": "binary_sensor.fordor", "state": "off", "attributes": {"friendly_name": "Fordør", "device_class": "door"}},
        {"entity_id": "binary_sensor.gang", "state": "on", "attributes": {"friendly_name": "Gang", "device_class": "motion"}},
        {"entity_id": "media_player.stue_tv", "state": "playing", "attributes": {"friendly_name": "Stue TV"}},
        {"entity_id": "sensor.ude", "state": "3.5", "attributes": {"friendly_name": "Ude", "device_class": "temperature", "unit_of_measurement": "°C"}},
        {"entity_id": "sensor.batteri", "state": "80", "attributes": {"device_class": "battery"}},
    ]
    g = {x["group"]: x for x in A.ha_groups(states)}
    assert list(g) == ["Kameraer", "Alarm", "Døre og vinduer", "Bevægelse", "TV og højttalere", "Temperatur"]
    assert g["Kameraer"]["count"] == 2 and g["Temperatur"]["items"][0]["state"] == "3.5 °C"
    assert A.pick_camera(states, "have")["entity_id"] == "camera.have"
    assert A.pick_camera(states)["entity_id"] == "camera.hoveddor"
    assert A.pick_camera(states, "garage") is None

    c, r = ctx()
    assert "ha_overview" in config.capabilities(c.cfg) and "ha_camera" in config.capabilities(c.cfg)
    assert "ha_camera" in config.capabilities({"enabled": ["ha_states"]})      # gamle indstillinger får dem også
    jpeg = b"\xff\xd8\xff fake"
    monkeypatch.setattr(A, "_ha", lambda ctx, m, p, b=None, raw=False: jpeg if raw else states)
    ok, res, _ = A.execute("ha_overview", {}, c)
    assert ok and res["total"] == 7
    ok, res, err = A.execute("ha_camera", {"name": "have"}, c)
    assert ok, err
    assert res["camera"] == "Have" and res["image"].startswith("data:image/jpeg;base64,")
    assert any(a[0] == "sips" for a, _ in r.calls)
    ok, _, err = A.execute("ha_camera", {"name": "garage"}, c)
    assert not ok and "Hoveddør, Have" in err

    # alarmen må slås TIL, men aldrig FRA; døre må låses, men aldrig låses op
    calls = []
    monkeypatch.setattr(A, "_ha", lambda ctx, m, p, b=None, raw=False: calls.append(p) or [])
    for svc in ("alarm_control_panel/alarm_disarm", "lock/unlock", "lock/open"):
        d, s_ = svc.split("/")
        ok, _, err = A.execute("ha_service", {"domain": d, "service": s_, "entity_id": "x.y"}, c)
        assert not ok and "aldrig" in err, svc
    assert calls == []
    ok, _, _ = A.execute("ha_service", {"domain": "alarm_control_panel", "service": "alarm_arm_away", "entity_id": "alarm_control_panel.hus"}, c)
    assert ok and calls == ["/api/services/alarm_control_panel/alarm_arm_away"]


def test_comfy_presets_follow_model_family():
    assert comfy.preset("flux1-schnell-fp8.safetensors")["steps"] == 4
    f = comfy.preset("flux1-dev-fp8.safetensors"); assert f["cfg"] == 1.0 and f["scheduler"] == "simple" and not f["negative"]
    assert comfy.preset("sd_xl_base_1.0.safetensors")["family"] == "sdxl"
    assert comfy.preset("sdxl_lightning_4step.safetensors")["steps"] == 6
    assert comfy.preset("sd3.5_medium.safetensors")["family"] == "sd3"
    assert comfy.preset("v1-5-pruned-emaonly.safetensors")["base"] == 512
    xl = comfy.preset("juggernautXL.safetensors")
    assert comfy.size_for(xl, "16:9") == (1344, 768) and comfy.size_for(xl, "9:16") == (768, 1344)
    assert comfy.size_for(comfy.preset("v1-5.ckpt")) == (512, 512)
    assert comfy.size_for(xl, "16:9", width=1000, height=700) == (1024, 704)
    wf = comfy.workflow("x", "flux1-dev.safetensors", 1024, 1024, seed=1)
    assert wf["7"]["inputs"]["text"] == "" and wf["3"]["inputs"]["cfg"] == 1.0


def test_comfy_img2img_and_upscale_graph():
    wf = comfy.workflow("gør himlen orange", "sdxl.safetensors", seed=3, source_image="jarvis-src-a.png", strength=0.4,
                        upscale=2, upscale_model="4x-UltraSharp.pth")
    assert "5" not in wf and wf["10"]["inputs"]["image"] == "jarvis-src-a.png"
    assert wf["3"]["inputs"]["latent_image"] == ["12", 0] and wf["3"]["inputs"]["denoise"] == 0.4
    assert wf["14"]["inputs"]["image"] == ["8", 0] and wf["15"]["inputs"]["scale_by"] == 0.5
    assert wf["9"]["inputs"]["images"] == ["15", 0]
    plain = comfy.workflow("x", "sdxl.safetensors", upscale=2)
    assert plain["15"]["inputs"]["scale_by"] == 2 and "13" not in plain
    two = comfy.workflow("x", "sdxl.safetensors", upscale=2, upscale_model="RealESRGAN_x2.pth")
    assert "15" not in two and two["9"]["inputs"]["images"] == ["14", 0]
    # Alle referencer peger på noder der findes
    for g in (wf, plain, two):
        for node in g.values():
            for v in node["inputs"].values():
                if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str):
                    assert v[0] in g


def test_comfy_source_stays_in_image_dir(tmp_path):
    from jarvis_mac.actions import ActionError
    (tmp_path / "a.png").write_bytes(b"1"); time_b = tmp_path / "b.jpg"; time_b.write_bytes(b"2")
    os.utime(tmp_path / "a.png", (1, 1))
    assert comfy.find_source("last", tmp_path) == time_b
    assert comfy.find_source("a.png", tmp_path) == (tmp_path / "a.png").resolve()
    (tmp_path.parent / "hemmelig.png").write_bytes(b"x")
    for bad in ("../hemmelig.png", "/etc/passwd", "noter.txt", "findes-ikke.png"):
        with pytest.raises(ActionError):
            comfy.find_source(bad, tmp_path)
    with pytest.raises(ActionError):
        comfy.find_source("last", tmp_path / "tom")
    body, ctype = comfy.multipart({"overwrite": "true"}, "image", "x.png", b"PNGDATA")
    assert ctype.startswith("multipart/form-data; boundary=") and b"PNGDATA" in body and b'name="overwrite"' in body
