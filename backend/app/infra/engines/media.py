"""ENGINE FIVE – Media Generation Engine: free-first image, audio and video production on the Mac.

Fallback order for video (spec §8), every step local:
  1. AI clips from ComfyUI video workflows – only when the Mac reports such a workflow (not assumed on an M1/16 GB),
  2. FFmpeg assembly of generated/selected images and clips,
  3. slideshow with motion (Ken Burns zoom) and title cards,
  4. Piper narration (local),
  5. subtitles from the script timing (or Whisper if installed), soft track + optional burn-in.
Nothing is sent to an external provider. Music is only added when the request states its licence.

`render_video()` is DB-free and runs real FFmpeg, so it is tested end-to-end in CI (tests/test_infra_media.py).
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import shutil
import subprocess
import textwrap
import time
import wave
from pathlib import Path

from app.infra import monitor
from app.infra import runtime as R
from app.infra.registry import TaskContext, handler

ASPECTS = {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350)}
FPS = 25
TRANSITION_S = 0.6
MIN_SCENE_S = 2.5
MAX_SCENES = 40
MAX_TOTAL_S = 600
PALETTE = ("#14213d", "#1b4332", "#3a0ca3", "#7f1d1d", "#0f4c5c", "#5b2a86")


# ------------------------------------------------------------------ pure: sizes, timing, filters, subtitles
def frame_size(aspect: str, max_side: int) -> tuple[int, int]:
    if aspect not in ASPECTS:
        raise R.PermanentError(f"Format skal være et af: {', '.join(ASPECTS)}")
    w, h = ASPECTS[aspect]
    scale = min(1.0, max_side / max(w, h))
    even = lambda v: max(2, int(round(v * scale / 2)) * 2)  # noqa: E731 – x264 needs even sizes
    return even(w), even(h)


def xfade_filter(durations: list[float], t: float = TRANSITION_S) -> tuple[str, float]:
    """Chain clips 0..n-1 with crossfades. Returns (filter_complex, total_seconds). Output label: [vout]."""
    n = len(durations)
    if n == 0:
        raise R.PermanentError("Ingen scener")
    if n == 1:
        return "[0:v]format=yuv420p[vout]", round(durations[0], 3)
    parts, prev, acc = [], "[0:v]", 0.0
    for k in range(1, n):
        acc += durations[k - 1] - t
        out = "[vout]" if k == n - 1 else f"[v{k}]"
        parts.append(f"{prev}[{k}:v]xfade=transition=fade:duration={t}:offset={acc:.3f}{out}")
        prev = out
    return ";".join(parts), round(sum(durations) - (n - 1) * t, 3)


def scene_windows(durations: list[float], t: float = TRANSITION_S) -> list[tuple[float, float]]:
    """(start, end) of each scene on the final timeline (crossfades overlap)."""
    out, start = [], 0.0
    for i, d in enumerate(durations):
        length = d - t if i < len(durations) - 1 else d
        out.append((round(start, 3), round(start + length, 3)))
        start += length
    return out


def srt_time(s: float) -> str:
    ms = int(round(s * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    sec, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{sec:02d},{ms:03d}"


def subtitles(texts: list[str], windows: list[tuple[float, float]], width: int = 42) -> str:
    """SRT from the script: each scene's text in ≤2-line chunks, timed proportionally to their length."""
    cues, n = [], 1
    for text, (a, b) in zip(texts, windows):
        lines = textwrap.wrap(" ".join((text or "").split()), width)
        chunks = ["\n".join(lines[i:i + 2]) for i in range(0, len(lines), 2)]
        total = sum(len(c) for c in chunks) or 1
        t = a
        for c in chunks:
            d = (b - a) * len(c) / total
            cues.append(f"{n}\n{srt_time(t)} --> {srt_time(min(b, t + d))}\n{c}\n")
            n, t = n + 1, t + d
    return "\n".join(cues)


def plan_scenes(spec: dict, narration_s: list[float | None]) -> list[float]:
    """Scene duration = narration + breathing room, at least MIN_SCENE_S, or the requested duration."""
    out = []
    for sc, ns in zip(spec["scenes"], narration_s):
        want = float(sc.get("duration") or 0)
        need = (ns + 0.8) if ns else 0
        out.append(round(max(MIN_SCENE_S, want, need) + TRANSITION_S, 2))
    if sum(out) > MAX_TOTAL_S:
        raise R.PermanentError(f"Videoen bliver over {MAX_TOTAL_S // 60} minutter – del den op")
    return out


def validate_spec(p: dict) -> dict:
    scenes = p.get("scenes")
    if not isinstance(scenes, list) or not scenes or len(scenes) > MAX_SCENES:
        raise R.PermanentError(f"scenes skal være en liste med 1–{MAX_SCENES} scener")
    clean = []
    for i, s in enumerate(scenes, 1):
        if not isinstance(s, dict):
            raise R.PermanentError(f"scene {i}: skal være et objekt")
        clean.append({"text": str(s.get("text") or "")[:600], "title": str(s.get("title") or "")[:80],
                      "image": str(s.get("image") or ""), "duration": max(0.0, min(30.0, float(s.get("duration") or 0))),
                      "color": s.get("color") if isinstance(s.get("color"), str) and s.get("color", "").startswith("#") and len(s["color"]) in (4, 7) else ""})
    music = p.get("music") or {}
    if music and not str(music.get("license") or "").strip():
        raise R.PermanentError("Musik kræver en licens (fx 'CC0', 'egen', 'YouTube Audio Library') – ellers tilføjes ingen musik")
    return {"aspect": p.get("aspect") or "9:16", "scenes": clean, "voice": bool(p.get("voice", True)), "lang": "en" if p.get("lang") == "en" else "da",
            "burn_subtitles": bool(p.get("burn_subtitles", True)), "quality": str(p.get("quality") or "1080p"),
            "music": {"path": str(music.get("path") or ""), "license": str(music.get("license") or "")[:120]} if music else {}}


# ------------------------------------------------------------------ FFmpeg runner
def ffmpeg_bin() -> str:
    b = shutil.which("ffmpeg")
    if not b:
        raise R.Unsupported("FFmpeg er ikke installeret på serveren (Mac: brew install ffmpeg)")
    return b


def has_filter(name: str) -> bool:
    try:
        out = subprocess.run([ffmpeg_bin(), "-hide_banner", "-filters"], capture_output=True, text=True, timeout=20).stdout
    except Exception:  # noqa: BLE001
        return False
    return any(line.split()[1:2] == [name] for line in out.splitlines() if len(line.split()) > 1)


def run_ffmpeg(args: list[str], timeout: float = 600) -> None:
    p = subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", *args], capture_output=True, text=True, timeout=timeout)
    if p.returncode != 0:
        raise R.PermanentError("FFmpeg fejlede: " + (p.stderr or "").strip()[-400:])


def probe_seconds(path: str | Path) -> float:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        return 0.0
    p = subprocess.run([ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)], capture_output=True, text=True, timeout=30)
    try:
        return float(json.loads(p.stdout)["format"]["duration"])
    except (ValueError, KeyError):
        return 0.0


def wav_seconds(path: Path) -> float:
    with wave.open(str(path)) as w:
        return w.getnframes() / float(w.getframerate())


def _scene_clip(sc: dict, i: int, d: float, size: tuple[int, int], profile: dict, work: Path, drawtext: bool) -> Path:
    w, h = size
    out = work / f"scene-{i:02d}.mp4"
    frames = int(round(d * FPS))
    enc = ["-c:v", "libx264", "-preset", profile["preset"], "-crf", str(profile["crf"]), "-pix_fmt", "yuv420p", "-r", str(FPS), "-an"]
    if sc.get("image") and Path(sc["image"]).is_file():
        vf = (f"scale={w * 2}:{h * 2}:force_original_aspect_ratio=increase,crop={w * 2}:{h * 2},"
              f"zoompan=z='min(zoom+0.0009,1.15)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={w}x{h}:fps={FPS}")
        run_ffmpeg(["-i", sc["image"], "-vf", vf, "-frames:v", str(frames), *enc, str(out)])
        return out
    color = sc.get("color") or PALETTE[i % len(PALETTE)]
    vf = "format=yuv420p"
    title = (sc.get("title") or "").strip()
    if title and drawtext:
        tf = work / f"title-{i:02d}.txt"
        tf.write_text("\n".join(textwrap.wrap(title, 22)), encoding="utf-8")
        vf = (f"drawtext=textfile='{tf}':fontcolor=white:fontsize={max(20, min(h // 16, w // 11))}:line_spacing={h // 80}:"
              f"x=(w-text_w)/2:y=(h-text_h)/2,format=yuv420p")
    run_ffmpeg(["-f", "lavfi", "-i", f"color=c={color}:s={w}x{h}:d={d}:r={FPS}", "-vf", vf, "-t", str(d), *enc, str(out)])
    return out


def render_video(spec: dict, work: Path, *, profile: dict, narrate=None, checkpoint: dict | None = None, save=None) -> dict:
    """Render a whole video synchronously (run it in a thread). `narrate(text) -> Path|None` makes a WAV per scene.
    Resumes from `checkpoint` (scene clips and narration already on disk are reused)."""
    cp = checkpoint if checkpoint is not None else {}
    work.mkdir(parents=True, exist_ok=True)
    size = frame_size(spec["aspect"], profile["max_side"])
    drawtext = has_filter("drawtext")
    # 1. narration per scene (Piper)
    narr: list[Path | None] = []
    for i, sc in enumerate(spec["scenes"]):
        f = work / f"voice-{i:02d}.wav"
        if f.exists():
            narr.append(f)
        elif spec.get("voice") and narrate and sc["text"].strip():
            narr.append(narrate(sc["text"], f))
        else:
            narr.append(None)
    durations = plan_scenes(spec, [wav_seconds(n) if n else None for n in narr])
    cp["durations"] = durations
    # 2. scene clips (image + motion, or title card)
    clips = []
    for i, (sc, d) in enumerate(zip(spec["scenes"], durations)):
        f = work / f"scene-{i:02d}.mp4"
        if not (f.exists() and i in cp.get("scenes_done", [])):
            _scene_clip(sc, i, d, size, profile, work, drawtext)
            cp["scenes_done"] = sorted(set(cp.get("scenes_done", [])) | {i})
            if save:
                save(dict(cp))
        clips.append(f)
    # 3. transitions
    vfilter, total = xfade_filter(durations)
    windows = scene_windows(durations)
    srt = work / "subtitles.srt"
    srt.write_text(subtitles([s["text"] for s in spec["scenes"]], windows), encoding="utf-8")
    # 4. audio: each scene's narration padded/trimmed to its window, concatenated; optional licensed music underneath
    inputs: list[str] = []
    for c in clips:
        inputs += ["-i", str(c)]
    afilters, alabels = [], []
    for i, (n, (a, b)) in enumerate(zip(narr, windows)):
        length = round(b - a, 3)
        if n:
            inputs += ["-i", str(n)]
            idx = len(clips) + sum(1 for x in narr[:i] if x)
            afilters.append(f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:{length}[a{i}]")
        else:
            afilters.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{length}[a{i}]")
        alabels.append(f"[a{i}]")
    afilters.append(f"{''.join(alabels)}concat=n={len(alabels)}:v=0:a=1[voice]")
    amap = "[voice]"
    music = spec.get("music") or {}
    if music.get("path") and Path(music["path"]).is_file():
        inputs += ["-stream_loop", "-1", "-i", music["path"]]
        midx = len(clips) + sum(1 for x in narr if x)
        afilters.append(f"[{midx}:a]volume=0.12,atrim=0:{total},afade=t=out:st={max(0, total - 2)}:d=2[music]")
        afilters.append("[voice][music]amix=inputs=2:duration=first:dropout_transition=0[aout]")
        amap = "[aout]"
    burn = spec.get("burn_subtitles") and has_filter("subtitles") and any(s["text"].strip() for s in spec["scenes"])
    vlabel = "[vout]"
    if burn:
        esc = str(srt).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
        vfilter += f";[vout]subtitles='{esc}':force_style='FontSize={max(10, size[1] // 70)},Outline=2,MarginV={size[1] // 12}'[vsub]"
        vlabel = "[vsub]"
    out = work / "final.mp4"
    run_ffmpeg([*inputs, "-filter_complex", vfilter + ";" + ";".join(afilters), "-map", vlabel, "-map", amap,
                "-c:v", "libx264", "-preset", profile["preset"], "-crf", str(profile["crf"]), "-pix_fmt", "yuv420p", "-r", str(FPS),
                "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-t", str(total), str(out)], timeout=1800)
    if not burn:                                         # soft subtitle track instead
        soft = work / "final-subs.mp4"
        run_ffmpeg(["-i", str(out), "-i", str(srt), "-map", "0", "-map", "1", "-c", "copy", "-c:s", "mov_text",
                    "-metadata:s:s:0", "language=dan", str(soft)])
        soft.replace(out)
    return {"path": str(out), "width": size[0], "height": size[1], "seconds": round(probe_seconds(out) or total, 2),
            "bytes": out.stat().st_size, "subtitles": str(srt), "burned_subtitles": bool(burn), "profile": profile["name"],
            "engine": "ffmpeg-slideshow", "scenes": len(clips), "narrated": sum(1 for n in narr if n)}


def export_variant(src: str, aspect: str, profile: dict, dest: Path) -> dict:
    """Re-frame a finished video for another platform format (centre crop to fill, no stretching)."""
    w, h = frame_size(aspect, profile["max_side"])
    run_ffmpeg(["-i", src, "-vf", f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1",
                "-c:v", "libx264", "-preset", profile["preset"], "-crf", str(profile["crf"]), "-pix_fmt", "yuv420p",
                "-c:a", "copy", "-movflags", "+faststart", str(dest)], timeout=1800)
    return {"aspect": aspect, "path": str(dest), "width": w, "height": h, "bytes": dest.stat().st_size}


# ------------------------------------------------------------------ images (Pillow, local)
def image_op(src: Path, op: str, dest: Path, **kw) -> dict:
    from PIL import Image, ImageFilter
    with Image.open(src) as im:
        im = im.convert("RGB")
        if op == "resize":
            im.thumbnail((int(kw.get("width", 1080)), int(kw.get("height", 1080))))
        elif op == "crop":
            box = tuple(int(kw[k]) for k in ("left", "top", "right", "bottom"))
            im = im.crop(box)
        elif op == "thumbnail":
            im.thumbnail((320, 320))
        elif op == "fit":                              # new aspect with a blurred version of itself as background
            tw, th = frame_size(kw.get("aspect", "1:1"), int(kw.get("max_side", 1080)))
            bg = im.copy().resize((tw, th)).filter(ImageFilter.GaussianBlur(24))
            fg = im.copy()
            fg.thumbnail((tw, th))
            bg.paste(fg, ((tw - fg.width) // 2, (th - fg.height) // 2))
            im = bg
        elif op != "convert":
            raise R.PermanentError("op skal være resize, crop, thumbnail, fit eller convert")
        fmt = {"png": "PNG", "webp": "WEBP"}.get(dest.suffix.lstrip(".").lower(), "JPEG")
        im.save(dest, fmt, quality=90)
        return {"path": str(dest), "width": im.width, "height": im.height, "bytes": dest.stat().st_size}


# ------------------------------------------------------------------ signed public URLs (for platforms that fetch media)
def _sign(path: str, exp: int) -> str:
    from app.core.config import get_settings
    return hmac.new(get_settings().jwt_secret.encode(), f"{path}|{exp}".encode(), hashlib.sha256).hexdigest()[:40]


def public_url(user_id: int, path: str, ttl_s: int = 6 * 3600) -> str:
    base = os.environ.get("PUBLIC_API_URL", "").rstrip("/")
    if not base.startswith("https://"):
        return ""
    from urllib.parse import quote
    exp = int(time.time()) + ttl_s
    return f"{base}/api/infra/media/public?p={quote(path)}&e={exp}&s={_sign(path, exp)}"


def check_signature(path: str, exp: int, sig: str) -> bool:
    return exp > time.time() and hmac.compare_digest(_sign(path, exp), sig or "")


# ------------------------------------------------------------------ handlers
def _narrator(lang: str):
    """Local Piper only – private media never goes to a cloud TTS from here."""
    def narrate(text: str, dest: Path) -> Path | None:
        try:
            from app.services.voice import _synthesize
            dest.write_bytes(_synthesize(text, lang))
            return dest
        except Exception:  # noqa: BLE001 – no Piper voice installed → silent scene, the video still renders
            return None
    return narrate


def _v_video(p: dict) -> dict:
    return {"project_id": int(p.get("project_id") or 0), "notify": bool(p.get("notify"))}


@handler("media.render_video", worker="media", risk=R.LOW, description="Lav video (FFmpeg, lokalt)", validate=_v_video,
         services=("ffmpeg",), timeout_s=3600, max_attempts=2, local_only=True)
async def render_video_task(ctx: TaskContext) -> dict:
    from app.db.models import MediaProject
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.infra.paths import user_dir
    async with user_session(SessionLocal, ctx.user_id) as db:
        proj = await db.get(MediaProject, ctx.payload["project_id"])
        if not proj:
            raise R.PermanentError("Medieprojektet findes ikke")
        spec = validate_spec({**(proj.spec or {}), "aspect": proj.aspect})
        proj.status = "rendering"
        await db.commit()
    snap = monitor.snapshot(str(user_dir("media", ctx.user_id)))
    ok, why = monitor.fits(snap, monitor.Need("Videorendering", mem_gb=1.5, disk_gb=2.0, max_load_per_cpu=2.5))
    if not ok:
        raise R.TaskError(why)                                 # busy Mac → retry later, never overload it
    profile = monitor.pick_profile(snap, spec["quality"])
    work = user_dir("media", ctx.user_id, f"project-{proj.id}")
    loop = asyncio.get_running_loop()

    def save(cp):
        asyncio.run_coroutine_threadsafe(ctx.save(**cp), loop)
    try:
        out = await asyncio.to_thread(render_video, spec, work, profile=profile, narrate=_narrator(spec["lang"]),
                                      checkpoint=dict(ctx.checkpoint), save=save)
    except Exception:
        async with user_session(SessionLocal, ctx.user_id) as db:
            p = await db.get(MediaProject, proj.id)
            p.status = "failed"
            await db.commit()
        raise
    async with user_session(SessionLocal, ctx.user_id) as db:
        p = await db.get(MediaProject, proj.id)
        p.output, p.status = out, "done"
        p.assets = [a for a in (p.assets or []) if a.get("kind") != "render"] + [{"kind": "render", **out, "at": time.time()}]
        await db.commit()
    return out


def _v_export(p: dict) -> dict:
    aspects = [a for a in (p.get("aspects") or []) if a in ASPECTS]
    if not aspects:
        raise R.PermanentError("Vælg mindst ét format: " + ", ".join(ASPECTS))
    return {"project_id": int(p.get("project_id") or 0), "aspects": sorted(set(aspects))}


@handler("media.export", worker="media", risk=R.LOW, description="Eksportér video til sociale formater", validate=_v_export,
         services=("ffmpeg",), timeout_s=3600, local_only=True)
async def export_task(ctx: TaskContext) -> dict:
    from app.db.models import MediaProject
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    async with user_session(SessionLocal, ctx.user_id) as db:
        proj = await db.get(MediaProject, ctx.payload["project_id"])
        if not proj or not (proj.output or {}).get("path"):
            raise R.PermanentError("Videoen er ikke renderet endnu")
        src = proj.output["path"]
    profile = monitor.pick_profile(monitor.snapshot(), "1080p")
    out = []
    for a in ctx.payload["aspects"]:
        dest = Path(src).with_name(f"export-{a.replace(':', 'x')}.mp4")
        out.append(await asyncio.to_thread(export_variant, src, a, profile, dest))
        await ctx.save(done=[x["aspect"] for x in out])
    async with user_session(SessionLocal, ctx.user_id) as db:
        p = await db.get(MediaProject, ctx.payload["project_id"])
        p.assets = [x for x in (p.assets or []) if x.get("kind") != "export"] + [{"kind": "export", **x} for x in out]
        await db.commit()
    return {"exports": out}


def _v_tts(p: dict) -> dict:
    text = str(p.get("text") or "").strip()
    if not text:
        raise R.PermanentError("Ingen tekst")
    return {"text": text[:4000], "lang": "en" if p.get("lang") == "en" else "da"}


@handler("media.tts", worker="media", risk=R.LOW, description="Tekst til tale (Piper, lokalt)", validate=_v_tts, services=("piper",),
         timeout_s=300, local_only=True)
async def tts_task(ctx: TaskContext) -> dict:
    from app.infra.paths import user_dir
    dest = user_dir("media", ctx.user_id, "audio") / f"tts-{ctx.task_id}.wav"
    try:
        from app.services.voice import _synthesize
        dest.write_bytes(await asyncio.to_thread(_synthesize, ctx.payload["text"], ctx.payload["lang"]))
    except FileNotFoundError as e:
        raise R.Unsupported(f"Piper-stemmen er ikke installeret: {e}") from e
    except ImportError as e:
        raise R.Unsupported("Piper er ikke installeret (pip install piper-tts)") from e
    return {"path": str(dest), "seconds": round(wav_seconds(dest), 2), "bytes": dest.stat().st_size}


def _v_stt(p: dict) -> dict:
    path = str(p.get("path") or "")
    if not path:
        raise R.PermanentError("Angiv lydfilen")
    return {"path": path, "lang": str(p.get("lang") or "da")[:5]}


@handler("media.transcribe", worker="media", risk=R.LOW, description="Tale til tekst og undertekster (Whisper, lokalt)",
         validate=_v_stt, services=("whisper",), timeout_s=1800, local_only=True)
async def transcribe_task(ctx: TaskContext) -> dict:
    from app.infra.paths import data_root, inside, user_dir
    src = Path(ctx.payload["path"])
    if not src.is_file() or not inside(src, data_root()):
        raise R.PermanentError("Filen skal ligge i Jarvis' egne mapper")
    try:
        from app.services.voice import _whisper
    except ImportError as e:
        raise R.Unsupported("faster-whisper er ikke installeret") from e

    def run():
        segs, info = _whisper().transcribe(str(src), language=ctx.payload["lang"] or None, vad_filter=True)
        return [(s.start, s.end, s.text.strip()) for s in segs], info.language
    try:
        segs, lang = await asyncio.to_thread(run)
    except ImportError as e:
        raise R.Unsupported("faster-whisper er ikke installeret") from e
    srt = "\n".join(f"{i}\n{srt_time(a)} --> {srt_time(b)}\n{t}\n" for i, (a, b, t) in enumerate(segs, 1))
    dest = user_dir("media", ctx.user_id, "audio") / f"stt-{ctx.task_id}.srt"
    dest.write_text(srt, encoding="utf-8")
    return {"language": lang, "text": " ".join(t for _, _, t in segs)[:20000], "srt": str(dest), "segments": len(segs)}


def _v_image(p: dict) -> dict:
    return {"path": str(p.get("path") or ""), "op": str(p.get("op") or "convert"), "format": str(p.get("format") or "jpg")[:4],
            "args": {k: v for k, v in (p.get("args") or {}).items() if k in ("width", "height", "left", "top", "right", "bottom", "aspect", "max_side")}}


@handler("media.image", worker="media", risk=R.LOW, description="Billedbehandling (størrelse, beskær, format, miniature)",
         validate=_v_image, timeout_s=120, local_only=True)
async def image_task(ctx: TaskContext) -> dict:
    from app.infra.paths import data_root, inside, user_dir
    src = Path(ctx.payload["path"])
    if not src.is_file() or not inside(src, data_root()):
        raise R.PermanentError("Billedet skal ligge i Jarvis' egne mapper")
    dest = user_dir("media", ctx.user_id, "images") / f"img-{ctx.task_id}.{ctx.payload['format']}"
    return await asyncio.to_thread(image_op, src, ctx.payload["op"], dest, **ctx.payload["args"])


def _v_ai_image(p: dict) -> dict:
    prompt = str(p.get("prompt") or "").strip()
    if len(prompt) < 3:
        raise R.PermanentError("Beskriv billedet")
    return {"prompt": prompt[:1000], "aspect": p.get("aspect") if p.get("aspect") in ASPECTS else "1:1",
            "project_id": int(p.get("project_id") or 0)}


@handler("media.ai_image", worker="media", risk=R.LOW, description="AI-billede lokalt (ComfyUI på Mac'en)", validate=_v_ai_image,
         services=("comfyui",), timeout_s=900, max_attempts=3)
async def ai_image_task(ctx: TaskContext) -> dict:
    """Runs ComfyUI on the user's Mac through the existing Mac helper (generate_image). Hardware limits are the Mac's."""
    import base64

    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.infra.engines.phone import run_on_bridge
    from app.infra.paths import user_dir
    from app.services import devices as dv
    async with user_session(SessionLocal, ctx.user_id) as db:
        mac = await dv.online_device(db)
    if not mac or not dv.is_online(mac.last_seen_at):
        raise R.TaskError("Mac'en med ComfyUI er ikke online – prøver igen senere")
    res = await run_on_bridge(ctx.user_id, mac, "generate_image", {"prompt": ctx.payload["prompt"], "aspect": ctx.payload["aspect"]},
                              timeout_s=600)
    b64 = res.get("image") or res.get("png_base64") or ""
    if not b64:
        raise R.PermanentError("ComfyUI returnerede intet billede")
    dest = user_dir("media", ctx.user_id, "images") / f"ai-{ctx.task_id}.png"
    dest.write_bytes(base64.b64decode(b64))
    return {"path": str(dest), "bytes": dest.stat().st_size, "engine": "comfyui"}
