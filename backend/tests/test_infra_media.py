"""Media engine: pure timing/subtitle logic + a REAL FFmpeg render (title cards, Ken Burns image scene, narration,
crossfades, subtitles) and export to other social formats. Skipped where FFmpeg is not installed."""
import math
import shutil
import struct
import subprocess
import time
import wave

import pytest

from app.infra import monitor
from app.infra import runtime as R
from app.infra.engines import media as M


def test_frame_sizes_and_profiles():
    assert M.frame_size("9:16", 1920) == (1080, 1920) and M.frame_size("16:9", 1280) == (1280, 720)
    assert M.frame_size("1:1", 640) == (640, 640)
    w, h = M.frame_size("4:5", 999)
    assert w % 2 == 0 and h % 2 == 0
    with pytest.raises(R.PermanentError):
        M.frame_size("21:9", 1080)


def test_crossfade_chain_and_timeline():
    f, total = M.xfade_filter([3.0, 4.0, 5.0], 0.5)
    assert "offset=2.500" in f and "offset=6.000" in f and f.endswith("[vout]") and total == 11.0
    assert M.xfade_filter([3.0])[1] == 3.0
    assert M.scene_windows([3.0, 4.0, 5.0], 0.5) == [(0.0, 2.5), (2.5, 6.0), (6.0, 11.0)]


def test_subtitles_are_timed_inside_each_scene():
    srt = M.subtitles(["Kort tekst.", "En længere tekst der helt sikkert skal deles over flere linjer i undertekstsporet."], [(0, 2.5), (2.5, 8)])
    assert srt.startswith("1\n00:00:00,000 --> 00:00:02,500\nKort tekst.")
    assert "00:00:02,500 -->" in srt and M.srt_time(3661.5) == "01:01:01,500"


def test_spec_validation_and_licensed_music_only():
    s = M.validate_spec({"aspect": "9:16", "scenes": [{"text": "hej", "duration": 99, "color": "#fff"}]})
    assert s["scenes"][0]["duration"] == 30.0 and s["scenes"][0]["color"] == "#fff"
    with pytest.raises(R.PermanentError, match="licens"):
        M.validate_spec({"scenes": [{"text": "x"}], "music": {"path": "/x.mp3"}})
    with pytest.raises(R.PermanentError):
        M.validate_spec({"scenes": []})
    assert M.plan_scenes(s, [None]) == [30.6]
    with pytest.raises(R.PermanentError):
        M.plan_scenes({"scenes": [{"duration": 30}] * 25}, [None] * 25)


def test_signed_public_links(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "test-jwt-secret-som-er-lang-nok-til-hs256")
    monkeypatch.delenv("PUBLIC_API_URL", raising=False)
    assert M.public_url(1, "/data/media/1/x.mp4") == ""              # no public https address → honest empty
    monkeypatch.setenv("PUBLIC_API_URL", "https://jarvis.example.dk")
    url = M.public_url(1, "/data/media/1/x.mp4")
    assert url.startswith("https://jarvis.example.dk/api/infra/media/public?p=")
    from urllib.parse import parse_qs, urlsplit
    q = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
    assert M.check_signature(q["p"], int(q["e"]), q["s"])
    assert not M.check_signature("/data/media/1/other.mp4", int(q["e"]), q["s"])
    assert not M.check_signature(q["p"], int(time.time()) - 1, q["s"])


needs_ffmpeg = pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="FFmpeg er ikke installeret")


def _tone(dest, seconds=1.2):
    with wave.open(str(dest), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(22050)
        w.writeframes(b"".join(struct.pack("<h", int(2500 * math.sin(i / 9))) for i in range(int(22050 * seconds))))
    return dest


@needs_ffmpeg
def test_real_render_with_narration_subtitles_and_export(tmp_path):
    from PIL import Image
    img = tmp_path / "foto.jpg"
    Image.new("RGB", (900, 600), (30, 120, 200)).save(img)
    spec = M.validate_spec({"aspect": "9:16", "scenes": [
        {"title": "Success Cleaning", "text": "Velkommen."},
        {"image": str(img), "text": "Vi gør rent i hele Odense."},
        {"text": "", "duration": 2}]})
    saved = []
    out = M.render_video(spec, tmp_path / "work", profile=monitor.pick_profile({"mem_available_gb": 0}), narrate=lambda t, d: _tone(d),
                         save=saved.append)
    assert out["width"] == 360 and out["height"] == 640 and out["narrated"] == 2 and out["scenes"] == 3
    assert saved and saved[-1]["scenes_done"] == [0, 1, 2]                      # checkpoints written per scene
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", out["path"]],
                           capture_output=True, text=True).stdout.split()
    assert "video" in probe and "audio" in probe
    expected = sum(M.plan_scenes(spec, [1.2, 1.2, None])) - 2 * M.TRANSITION_S
    assert abs(out["seconds"] - expected) < 0.5
    # resume: a second render reuses the finished scene clips (checkpoint) and gives the same result
    again = M.render_video(spec, tmp_path / "work", profile=monitor.pick_profile({"mem_available_gb": 0}), narrate=lambda t, d: _tone(d),
                           checkpoint={"scenes_done": [0, 1, 2]})
    assert abs(again["seconds"] - out["seconds"]) < 0.2
    sq = M.export_variant(out["path"], "1:1", monitor.pick_profile({"mem_available_gb": 0}), tmp_path / "sq.mp4")
    assert sq["width"] == sq["height"] == 640


@needs_ffmpeg
def test_image_operations(tmp_path):
    from PIL import Image
    src = tmp_path / "a.png"
    Image.new("RGB", (1200, 800), (200, 50, 50)).save(src)
    assert M.image_op(src, "thumbnail", tmp_path / "t.jpg")["width"] == 320
    fit = M.image_op(src, "fit", tmp_path / "f.jpg", aspect="9:16", max_side=640)
    assert (fit["width"], fit["height"]) == (360, 640)
    assert M.image_op(src, "crop", tmp_path / "c.webp", left=0, top=0, right=100, bottom=50)["width"] == 100
    with pytest.raises(R.PermanentError):
        M.image_op(src, "explode", tmp_path / "x.jpg")
