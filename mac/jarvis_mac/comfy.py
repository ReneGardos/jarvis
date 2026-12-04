"""Billedgenerering lokalt via ComfyUI (gratis, på din egen Mac). Kræver at ComfyUI kører og har en model.

ComfyUI: https://github.com/Comfy-Org/ComfyUI (GPL-3.0). Jarvis taler kun med det over dets lokale API –
ingen ComfyUI-kode er kopieret ind i Jarvis."""
from __future__ import annotations

import base64
import json
import os
import random
import time
import urllib.parse
import urllib.request
from pathlib import Path


def workflow(prompt: str, checkpoint: str, width: int = 1024, height: int = 1024, seed: int | None = None,
             steps: int = 25) -> dict:
    """Standard tekst→billede-graf (som ComfyUI's eget eksempel). Ren funktion."""
    seed = random.randint(1, 2**31 - 1) if seed is None else seed
    return {
        "3": {"class_type": "KSampler", "inputs": {"seed": seed, "steps": steps, "cfg": 7, "sampler_name": "euler",
                                                   "scheduler": "normal", "denoise": 1, "model": ["4", 0],
                                                   "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["5", 0]}},
        "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": checkpoint}},
        "5": {"class_type": "EmptyLatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["4", 1]}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"text": "blurry, low quality, watermark, text", "clip": ["4", 1]}},
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
        "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": "jarvis", "images": ["8", 0]}},
    }


def _get(url: str, timeout: float = 10):
    with urllib.request.urlopen(url, timeout=timeout) as r:  # noqa: S310 – kun localhost (ComfyUI)
        return r.read()


def _post(url: str, data: dict, timeout: float = 10):
    req = urllib.request.Request(url, data=json.dumps(data).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310
        return json.loads(r.read())


def generate(a: dict, cfg: dict, wait_s: float = 300) -> dict:
    from jarvis_mac.actions import ActionError
    base = (cfg.get("comfy_url") or "http://127.0.0.1:8188").rstrip("/")
    if not base.startswith(("http://127.0.0.1", "http://localhost")):
        raise ActionError("ComfyUI skal køre lokalt (127.0.0.1)")
    try:
        models = json.loads(_get(f"{base}/object_info/CheckpointLoaderSimple"))
    except Exception:
        raise ActionError("ComfyUI kører ikke. Start ComfyUI og prøv igen (se README).") from None
    names = models.get("CheckpointLoaderSimple", {}).get("input", {}).get("required", {}).get("ckpt_name", [[]])[0]
    ckpt = cfg.get("comfy_checkpoint") or (names[0] if names else "")
    if not ckpt:
        raise ActionError("ComfyUI har ingen model. Læg en checkpoint-fil i ComfyUI/models/checkpoints.")
    w = max(256, min(2048, int(a.get("width") or 1024)))
    h = max(256, min(2048, int(a.get("height") or 1024)))
    pid = _post(f"{base}/prompt", {"prompt": workflow(str(a["prompt"]), ckpt, w, h)})["prompt_id"]
    end = time.time() + wait_s
    while time.time() < end:
        hist = json.loads(_get(f"{base}/history/{pid}"))
        if pid in hist:
            imgs = [i for node in hist[pid].get("outputs", {}).values() for i in node.get("images", [])]
            if not imgs:
                raise ActionError("ComfyUI lavede intet billede")
            i = imgs[0]
            raw = _get(f"{base}/view?filename={urllib.parse.quote(i['filename'])}&subfolder="
                       f"{urllib.parse.quote(i.get('subfolder', ''))}&type={i.get('type', 'output')}", timeout=30)
            out_dir = Path(os.path.expanduser(cfg.get("image_dir") or "~/Pictures/Jarvis"))
            out_dir.mkdir(parents=True, exist_ok=True)
            path = out_dir / f"jarvis-{int(time.time())}.png"
            path.write_bytes(raw)
            thumb = raw if len(raw) < 900_000 else None
            return {"path": str(path), "model": ckpt, "image": ("data:image/png;base64," + base64.b64encode(thumb).decode())
                    if thumb else None}
        time.sleep(2)
    raise ActionError("Billedet tog for lang tid – det bliver færdigt i ComfyUI")

