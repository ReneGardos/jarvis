# Media Generation Engine

Code: `backend/app/infra/engines/media.py`. Everything runs locally on the Mac; nothing is sent to an external
provider. Tools: FFmpeg (LGPL/GPL), Piper (MIT), faster-whisper (MIT), Pillow, ComfyUI (GPL-3.0, already used by the
Mac helper). Licences were checked for the versions pinned in `requirements-local.txt` / the Mac helper.

## Video pipeline (`media.render_video`)

Project spec (`POST /api/infra/media/projects`):
```json
{"title": "Jul", "aspect": "9:16", "spec": {"quality": "1080p", "voice": true, "lang": "da", "burn_subtitles": true,
 "scenes": [{"title": "Success Cleaning", "text": "Velkommen"}, {"image": "/data/infra/media/1/images/a.png", "text": "…"}],
 "music": {"path": "/data/infra/media/1/music.mp3", "license": "CC0"}}}
```
1. concept/script/storyboard: write scenes yourself, or let `social.generate` draft them;
2. images: your own files, `media.ai_image` (ComfyUI on the Mac), or a title card;
3. scene clips: image + Ken Burns zoom, or a title card (FFmpeg `drawtext`);
4. voiceover: Piper per scene (scene length follows the narration);
5. subtitles: SRT from the script timing (exact Whisper timing via `media.transcribe`), burned in (libass) or as a soft track;
6. crossfade transitions (`xfade`), optional **licensed** music (refused without a licence text), AAC audio, H.264, `+faststart`;
7. export: `media.export` re-frames to 16:9, 9:16, 1:1, 4:5 (centre crop, no stretching).

Checkpoints per scene: a restart resumes from the scenes already on disk.

### Fallback order (honest)

1. ComfyUI **video** workflows – only if your Mac has one installed and it fits; not assumed on an M1/16 GB.
2. FFmpeg assembly of generated/selected images and clips. ← default
3. Slideshow with motion and title cards.
4. Piper narration; 5. Whisper subtitles.
6. Remote compute: **none configured** – no verified free GPU service. GitHub Actions has no free GPU.

## Hardware-aware

`monitor.snapshot()` reads RAM, CPU load, disk, Metal and installed tools. Before rendering, `fits()` keeps 2 GB free for
macOS and the backend; if the Mac is busy the task waits and retries. `pick_profile()` chooses 1080p (≥ 6 GB free),
720p (≥ 3 GB) or a 640 px preview. Docker caps the worker at 4 GB / 4 CPUs (change in `docker-compose.yml`).
Local LLMs: `/api/infra/health` lists each installed Ollama model with its RAM need and whether it fits right now.

## Other kinds

`media.tts` (Piper → WAV) · `media.transcribe` (Whisper → text + SRT) · `media.image` (resize, crop, convert,
thumbnail, `fit` = new aspect with blurred background) · `media.ai_image` (ComfyUI via the Mac helper) · `media.export`.

Files: `data/infra/media/<user>/…`, downloaded through `GET /api/infra/media/projects/{id}/file` (owner only).
