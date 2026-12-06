"""Røst – Jarvis' naturlige danske stemme, der kører her på Mac'en.

Røst-v3 er en åben dansk tale-model fra Alexandra Instituttet (CoRal-projektet), bygget på Chatterbox fra Resemble AI.
Den lyder som et menneske, er gratis og kører uden nogen tjeneste. Første gang hentes modellen (ca. 1–2 GB).

  roest_model = "350m"  → hurtigst (Chatterbox-Turbo) – god til samtaler. Standard.
  roest_model = "500m"  → lidt bedre klang, langsommere.
  roest_voice = sti til et lydklip (WAV, ca. 10–20 sek. tydelig tale) → Røst taler med den stemme (fx din egen).

Installeres med:  ./install.sh --roest
"""
from __future__ import annotations

import base64
import logging
import os
import re
import struct
import threading
import time
from pathlib import Path

log = logging.getLogger("jarvis-mac")

MODELS = {
    "350m": "CoRal-project/roest-v3-chatterbox-350m",
    "500m": "CoRal-project/roest-v3-chatterbox-500m",
}
PATTERNS = ["*.safetensors", "*.json", "*.txt", "*.pt", "*.model"]
MAX_CHARS = 400            # modellen klarer ikke lange tekster – vi deler i sætninger


def split_text(text: str, max_chars: int = 220) -> list[str]:
    """Del tekst i sætninger på højst max_chars tegn (Røst er bedst til én sætning ad gangen). Ren funktion."""
    t = re.sub(r"\s+", " ", str(text or "")).strip()[:MAX_CHARS * 4]
    if not t:
        return []
    parts = re.split(r"(?<=[.!?])\s+(?=[A-ZÆØÅ0-9\"“])", t)
    out: list[str] = []
    for p in parts:
        while len(p) > max_chars:
            cut = p.rfind(", ", 0, max_chars)
            cut = cut + 1 if cut > 40 else (p.rfind(" ", 0, max_chars) if p.rfind(" ", 0, max_chars) > 40 else max_chars)
            out.append(p[:cut].strip())
            p = p[cut:].strip()
        if p:
            out.append(p)
    return out


def wav_bytes(samples, rate: int) -> bytes:
    """Float-lyd (-1..1) → 16-bit mono WAV. Ren funktion (virker med lister og numpy-arrays)."""
    try:
        import numpy as np
        a = np.clip(np.asarray(samples, dtype="float32").reshape(-1), -1.0, 1.0)
        pcm = (a * 32767.0).astype("<i2").tobytes()
    except ImportError:
        pcm = b"".join(struct.pack("<h", int(max(-1.0, min(1.0, float(x))) * 32767)) for x in samples)
    n = len(pcm)
    head = b"RIFF" + struct.pack("<I", 36 + n) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16)
    return head + b"data" + struct.pack("<I", n) + pcm


def silence(rate: int, ms: int):
    return [0.0] * int(rate * ms / 1000)


class Roest:
    """Indlæser modellen én gang (i baggrunden) og laver tale. Trådsikker."""

    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.model = None
        self.kind = cfg.get("roest_model") if cfg.get("roest_model") in MODELS else "350m"
        self.err = ""
        self.lock = threading.Lock()
        self.loading = False

    # ------------------------------------------------------------------ indlæsning
    def device(self) -> str:
        import torch
        if torch.backends.mps.is_available():
            return "mps"
        if torch.cuda.is_available():
            return "cuda"
        return "cpu"

    def load(self):
        if self.model is not None:
            return self.model
        with self.lock:
            if self.model is not None:
                return self.model
            self.loading = True
            t0 = time.monotonic()
            try:
                from huggingface_hub import snapshot_download
                path = snapshot_download(repo_id=MODELS[self.kind], allow_patterns=PATTERNS, token=os.getenv("HF_TOKEN") or None)
                dev = self.device()
                if self.kind == "350m":
                    from chatterbox.tts_turbo import ChatterboxTurboTTS
                    m = ChatterboxTurboTTS.from_local(path, dev)
                else:
                    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
                    m = ChatterboxMultilingualTTS.from_local(path, device=dev)
                self.model = m
                self.err = ""
                log.info("Røst %s klar på %s (%.0f s)", self.kind, dev, time.monotonic() - t0)
            except ImportError:
                self.err = "Røst er ikke installeret. Kør:  ./install.sh --roest"
                raise RuntimeError(self.err) from None
            except Exception as e:  # noqa: BLE001
                self.err = f"Røst kunne ikke indlæses: {e}"
                raise RuntimeError(self.err) from None
            finally:
                self.loading = False
        return self.model

    def warm(self) -> None:
        """Start indlæsning i baggrunden, så første svar er hurtigt."""
        threading.Thread(target=lambda: self._safe_load(), daemon=True).start()

    def _safe_load(self):
        try:
            self.load()
            self.speak("Hej.")          # første kørsel er langsom – varm modellen op
        except Exception as e:  # noqa: BLE001
            log.warning("Røst: %s", e)

    # ------------------------------------------------------------------ tale
    def voice_prompt(self) -> str | None:
        p = str(self.cfg.get("roest_voice") or "").strip()
        if not p:
            return None
        path = Path(p).expanduser()
        return str(path) if path.is_file() else None

    def speak(self, text: str) -> tuple[bytes, int, float]:
        """Lav tale af teksten. Returnerer (wav-bytes, sample-rate, sekunder det tog)."""
        m = self.load()
        t0 = time.monotonic()
        prompt = self.voice_prompt()
        chunks = []
        with self.lock:                      # én ad gangen – modellen er ikke trådsikker
            for s in split_text(text):
                kw = {"audio_prompt_path": prompt} if prompt else {}
                if self.kind == "500m":
                    kw.update(language_id="da", temperature=0.7, top_p=0.95)
                wav = m.generate(s, **kw)
                chunks.append(wav.squeeze().detach().cpu().numpy())
                chunks.append(silence(m.sr, 160))
        if not chunks:
            raise ValueError("Ingen tekst")
        try:
            import numpy as np
            audio = np.concatenate([np.asarray(c, dtype="float32") for c in chunks[:-1]])
        except ImportError:
            audio = [x for c in chunks[:-1] for x in c]
        return wav_bytes(audio, m.sr), m.sr, time.monotonic() - t0


_ENGINE: Roest | None = None


def engine(cfg: dict) -> Roest:
    global _ENGINE
    if _ENGINE is None or _ENGINE.cfg is not cfg:
        _ENGINE = Roest(cfg)
    return _ENGINE


def installed() -> bool:
    try:
        import chatterbox  # noqa: F401
        return True
    except ImportError:
        return False


def speak_audio(a: dict, ctx) -> dict:
    """Handling til serveren: lav tale med Røst og send lyden tilbage (spilles i appen)."""
    text = str(a.get("text") or "").strip()[:MAX_CHARS * 3]
    if not text:
        raise ValueError("Ingen tekst")
    wav, rate, secs = engine(ctx.cfg).speak(text)
    return {"audio": "data:audio/wav;base64," + base64.b64encode(wav).decode(), "rate": rate, "ms": int(secs * 1000),
            "voice": "roest-" + engine(ctx.cfg).kind}


def play_local(text: str, cfg: dict) -> bool:
    """Læs op her på Mac'en med Røst (bruges af "Hey Jarvis" og handlingen say). False hvis Røst ikke kan."""
    if not installed():
        return False
    try:
        wav, _, _ = engine(cfg).speak(text)
    except Exception as e:  # noqa: BLE001
        log.warning("Røst: %s", e)
        return False
    import subprocess
    import tempfile
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as f:
        f.write(wav)
        name = f.name
    try:
        subprocess.run(["afplay", name], check=False, timeout=120)
    finally:
        try:
            os.unlink(name)
        except OSError:
            pass
    return True


__all__ = ["Roest", "engine", "installed", "play_local", "speak_audio", "split_text", "wav_bytes"]
