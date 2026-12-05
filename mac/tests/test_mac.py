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
