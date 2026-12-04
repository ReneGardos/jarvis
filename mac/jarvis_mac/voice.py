"""Håndfri tale på Mac'en: sig "Hey Jarvis", så lytter den, forstår og svarer med stemme.

Kræver de valgfrie pakker (install.sh --voice): openwakeword, sounddevice, numpy, faster-whisper.
  · Vækkeord: openWakeWord (Apache-2.0). NB: den færdigtrænede "hey jarvis"-model er CC BY-NC-SA 4.0
    – fin til personlig brug, ikke til at sælge videre.
  · Tale → tekst: faster-whisper på selve Mac'en (offline, ingen lyd forlader Mac'en).
  · Svar: lynkommandoer udføres her med det samme (offline). Spørgsmål besvares af Ollama på Mac'en hvis den kører
    (offline), ellers af Jarvis-serveren (kræver en AI-nøgle i ejerpanelet).
"""
from __future__ import annotations

import io
import json
import re
import struct
import urllib.request
import wave
from datetime import datetime

OLLAMA = "http://127.0.0.1:11434"
RATE = 16000
CHUNK = 1280                       # 80 ms – det openWakeWord forventer


# ------------------------------------------------------------------ rene funktioner
def rms(samples) -> float:
    if not len(samples):
        return 0.0
    return (sum(float(x) * float(x) for x in samples) / len(samples)) ** 0.5


def to_wav(pcm16: bytes, rate: int = RATE) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm16)
    return buf.getvalue()


def end_of_speech(levels: list[float], *, quiet: float = 300.0, chunk_s: float = 0.08, pause_s: float = 1.2,
                  max_s: float = 12.0, grace_s: float = 4.0) -> bool:
    """Stop når der har været stille i `pause_s` efter tale, efter `max_s`, eller hvis intet er sagt på `grace_s`."""
    n = len(levels)
    if n * chunk_s >= max_s:
        return True
    spoke = any(x > quiet for x in levels)
    if not spoke:
        return n * chunk_s >= grace_s
    tail = int(pause_s / chunk_s)
    return n > tail and all(x <= quiet for x in levels[-tail:])


_URLISH = re.compile(r"\b[\w-]+\.(dk|com|org|net|io|se|no|de)\b", re.I)


def local_command(text: str) -> tuple[str, dict] | None:
    """Lynkommandoer der udføres direkte på Mac'en uden AI. Returnerer (handling, args) eller None."""
    t = text.strip().rstrip(".!?").lower()
    t = re.sub(r"^(hey |hej )?jarvis[, ]*", "", t)
    m = re.match(r"^(åbn|start|open)\s+(.+)$", t)
    if m:
        target = m.group(2).strip()
        if _URLISH.search(target):
            url = target.replace(" punktum ", ".").replace(" ", "")
            return "open_url", {"url": url if url.startswith("http") else "https://" + url}
        return "open_app", {"name": target.title() if target.islower() else target}
    m = re.search(r"\b(?:lyd(?:en|styrken?)?|volume)\s+(?:på\s+|til\s+)?(\d{1,3})\b", t)
    if m:
        return "volume", {"level": min(100, int(m.group(1)))}
    if re.search(r"\b(skru ned|lavere)\b", t):
        return "volume", {"level": 25}
    if re.search(r"\b(skru op|højere)\b", t):
        return "volume", {"level": 70}
    if re.search(r"\b(næste (sang|nummer)|spring over)\b", t):
        return "media", {"command": "next"}
    if re.search(r"\b(forrige (sang|nummer))\b", t):
        return "media", {"command": "previous"}
    if re.search(r"\b(pause|stop musikken)\b", t):
        return "media", {"command": "pause"}
    if re.search(r"\b(spil|afspil) (musik|videre)\b", t):
        return "media", {"command": "play"}
    if re.search(r"\bhvad er klokken\b", t):
        return "_time", {}
    return None


def spoken_reply(action: str, args: dict, ok: bool, err: str = "") -> str:
    if not ok:
        return f"Det kunne jeg ikke: {err}"
    return {
        "open_app": f"Åbner {args.get('name', '')}.",
        "open_url": "Åbner siden.",
        "volume": f"Lyden er på {args.get('level')}.",
        "media": "Okay.",
        "_time": f"Klokken er {datetime.now():%H:%M}.",
    }.get(action, "Klaret.")


# ------------------------------------------------------------------ tale og svar
_whisper = None


def transcribe(pcm16: bytes, lang: str = "da", model_size: str = "small") -> str:   # pragma: no cover – kræver model
    """Lokal tale→tekst med faster-whisper (første gang hentes modellen, ca. 500 MB)."""
    global _whisper
    import numpy as np
    from faster_whisper import WhisperModel
    if _whisper is None:
        _whisper = WhisperModel(model_size, device="cpu", compute_type="int8")
    audio = np.frombuffer(pcm16, dtype=np.int16).astype(np.float32) / 32768.0
    segs, _ = _whisper.transcribe(audio, language=lang, vad_filter=True)
    return " ".join(s.text.strip() for s in segs).strip()


SYSTEM = ("Du er Jarvis, en dansk stemmeassistent på brugerens Mac. Svar kort og naturligt på dansk – "
          "højst tre sætninger, ingen markdown.")


def ask_ollama(text: str, history: list[dict], model: str, timeout: float = 60) -> str | None:
    """Svar fra en lokal model i Ollama, eller None hvis Ollama ikke kører."""
    body = {"model": model, "stream": False,
            "messages": [{"role": "system", "content": SYSTEM}, *history[-8:], {"role": "user", "content": text}]}
    req = urllib.request.Request(f"{OLLAMA}/api/chat", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 – localhost
            return (json.loads(r.read()).get("message") or {}).get("content", "").strip() or None
    except Exception:  # noqa: BLE001
        return None


def ask(text: str, history: list[dict], cfg: dict) -> str:
    local = ask_ollama(text, history, cfg.get("ollama_model") or "llama3.2")
    if local:
        return local
    from jarvis_mac.client import Client, ServerError
    try:
        return Client(cfg["server"], cfg["token"]).call("POST", "/api/device/ask",
                                                        {"text": text, "history": history[-8:]}, timeout=60)["text"]
    except ServerError as e:
        return f"Jeg kan ikke svare lige nu: {e}"


# ------------------------------------------------------------------ løkken (kræver mikrofon)
def listen_forever(cfg: dict) -> None:   # pragma: no cover – kræver mikrofon og de valgfrie pakker
    try:
        import numpy as np
        import sounddevice as sd
        from faster_whisper import WhisperModel  # noqa: F401 – tjek at den er installeret
        from openwakeword.model import Model
        from openwakeword.utils import download_models
    except ImportError:
        raise SystemExit("Tale kræver ekstra pakker. Kør:  ./install.sh --voice") from None
    from jarvis_mac.actions import Ctx, execute
    ctx = Ctx(cfg)
    download_models(["hey_jarvis"])
    model = Model(wakeword_models=["hey_jarvis"], inference_framework="onnx")
    threshold = float(cfg.get("wake_threshold") or 0.5)
    history: list[dict] = []
    print('Lytter efter "Hey Jarvis" … (Ctrl+C for at stoppe)')
    with sd.InputStream(samplerate=RATE, channels=1, dtype="int16", blocksize=CHUNK) as stream:
        while True:
            frame, _ = stream.read(CHUNK)
            scores = model.predict(np.squeeze(frame))
            if max(scores.values()) < threshold:
                continue
            model.reset()
            execute("say", {"text": "Ja?"}, ctx)
            chunks, levels = [], []
            while not end_of_speech(levels):
                f, _ = stream.read(CHUNK)
                chunks.append(f.tobytes())
                levels.append(rms(np.squeeze(f)))
            try:
                text = transcribe(b"".join(chunks))
            except Exception as e:  # noqa: BLE001
                execute("say", {"text": "Jeg kunne ikke høre dig."}, ctx)
                print("Tale-fejl:", e)
                continue
            if not text:
                continue
            print("Du:", text)
            cmd = local_command(text)
            if cmd:
                action, args = cmd
                ok, _, err = (True, {}, "") if action == "_time" else execute(action, args, ctx)
                reply = spoken_reply(action, args, ok, err)
            else:
                try:
                    reply = ask(text, history, cfg) or "Det har jeg ikke et svar på."
                except Exception as e:  # noqa: BLE001
                    reply = "Jeg kan ikke nå serveren lige nu."
                    print("AI-fejl:", e)
                history += [{"role": "user", "content": text}, {"role": "assistant", "content": reply}]
            print("Jarvis:", reply)
            execute("say", {"text": reply}, ctx)
            model.reset()


def pcm_from_floats(values) -> bytes:
    return b"".join(struct.pack("<h", max(-32768, min(32767, int(v)))) for v in values)
