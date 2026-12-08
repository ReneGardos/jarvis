"""Billeder lokalt via ComfyUI (gratis, på din egen Mac). Kræver at ComfyUI kører og har en model.

ComfyUI: https://github.com/Comfy-Org/ComfyUI (GPL-3.0). Jarvis taler kun med det over dets lokale API –
ingen ComfyUI-kode er kopieret ind i Jarvis. Kun indbyggede noder bruges, så det virker på en ren installation.

Kan:
  * tekst → billede med indstillinger der passer til modellen (SD 1.5, SDXL, SDXL Turbo/Lightning, SD3, Flux)
  * format ("16:9", "9:16" …) i modellens egen opløsning
  * redigér et billede med ord (img2img): `source` = "last" (seneste billede Jarvis lavede) eller et filnavn i billedmappen
  * opskalering (2–4×) med en opskaleringsmodel hvis du har en, ellers Lanczos
"""
from __future__ import annotations

import base64
import json
import math
import os
import random
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

ASPECTS = {"1:1": 1, "4:5": 4 / 5, "5:4": 5 / 4, "3:2": 3 / 2, "2:3": 2 / 3, "4:3": 4 / 3, "3:4": 3 / 4, "16:9": 16 / 9, "9:16": 9 / 16}
NEGATIVE = "blurry, low quality, jpeg artifacts, watermark, text, deformed, extra fingers"
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp")


def preset(checkpoint: str) -> dict:
    """Sampler-indstillinger efter modelfamilie (aflæst af filnavnet). Forkerte indstillinger er den
    hyppigste årsag til grimme billeder – fx cfg 7 på Flux eller 25 trin på en Turbo-model."""
    n = checkpoint.lower()
    if "flux" in n:
        fast = "schnell" in n
        return {"family": "flux", "steps": 4 if fast else 20, "cfg": 1.0, "sampler": "euler", "scheduler": "simple",
                "base": 1024, "negative": False}
    if "sd3" in n or "sd_3" in n or "stable-diffusion-3" in n:
        return {"family": "sd3", "steps": 28, "cfg": 4.5, "sampler": "dpmpp_2m", "scheduler": "sgm_uniform", "base": 1024, "negative": True}
    if any(k in n for k in ("turbo", "lightning", "hyper", "lcm")):
        return {"family": "sdxl-fast", "steps": 6, "cfg": 2.0, "sampler": "dpmpp_sde", "scheduler": "karras", "base": 1024, "negative": True}
    if any(k in n for k in ("xl", "pony", "illustrious", "juggernaut", "playground")):
        return {"family": "sdxl", "steps": 30, "cfg": 6.0, "sampler": "dpmpp_2m", "scheduler": "karras", "base": 1024, "negative": True}
    return {"family": "sd15", "steps": 25, "cfg": 7.0, "sampler": "dpmpp_2m", "scheduler": "karras", "base": 512, "negative": True}


def _snap(v: float) -> int:
    return max(256, min(2048, int(round(v / 64)) * 64))


def size_for(p: dict, aspect: str | None = None, width=None, height=None) -> tuple[int, int]:
    """Bredde × højde: eksplicitte mål vinder, ellers modellens egen pixelmængde i det ønskede format."""
    if width or height:
        w = int(float(width or height)); h = int(float(height or width))
        return _snap(w), _snap(h)
    ar = ASPECTS.get(str(aspect or "1:1").strip().lower(), 1)
    area = p["base"] ** 2
    return _snap(math.sqrt(area * ar)), _snap(math.sqrt(area / ar))


def workflow(prompt: str, checkpoint: str, width: int = 1024, height: int = 1024, seed: int | None = None,
             steps: int | None = None, *, negative: str | None = None, p: dict | None = None,
             source_image: str | None = None, strength: float = 0.55, upscale: float = 1.0,
             upscale_model: str | None = None) -> dict:
    """ComfyUI-graf (API-format). Ren funktion – ingen netværk."""
    p = p or preset(checkpoint)
    seed = random.randint(1, 2**31 - 1) if seed is None else int(seed)
    neg = (negative if negative is not None else NEGATIVE) if p["negative"] else ""
    g: dict = {
        "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": checkpoint}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["4", 1]}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"text": neg, "clip": ["4", 1]}},
    }
    if source_image:
        # img2img: indlæs, skalér til modellens pixelmængde (bevarer formatet), kod til latent
        g["10"] = {"class_type": "LoadImage", "inputs": {"image": source_image}}
        g["11"] = {"class_type": "ImageScaleToTotalPixels",
                   "inputs": {"image": ["10", 0], "upscale_method": "lanczos", "megapixels": round(p["base"] ** 2 / 1e6, 2)}}
        g["12"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["11", 0], "vae": ["4", 2]}}
        latent, denoise = ["12", 0], max(0.1, min(1.0, float(strength)))
    else:
        g["5"] = {"class_type": "EmptyLatentImage", "inputs": {"width": int(width), "height": int(height), "batch_size": 1}}
        latent, denoise = ["5", 0], 1.0
    g["3"] = {"class_type": "KSampler", "inputs": {
        "seed": seed, "steps": int(steps or p["steps"]), "cfg": p["cfg"], "sampler_name": p["sampler"], "scheduler": p["scheduler"],
        "denoise": denoise, "model": ["4", 0], "positive": ["6", 0], "negative": ["7", 0], "latent_image": latent}}
    g["8"] = {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}}
    out = ["8", 0]
    factor = max(1.0, min(4.0, float(upscale or 1)))
    if factor > 1:
        if upscale_model:
            n = upscale_model.lower()
            native = 2 if ("2x" in n or "x2" in n) else 8 if ("8x" in n or "x8" in n) else 4
            g["13"] = {"class_type": "UpscaleModelLoader", "inputs": {"model_name": upscale_model}}
            g["14"] = {"class_type": "ImageUpscaleWithModel", "inputs": {"upscale_model": ["13", 0], "image": out}}
            out = ["14", 0]
            if abs(factor - native) > 0.01:
                g["15"] = {"class_type": "ImageScaleBy", "inputs": {"image": out, "upscale_method": "lanczos", "scale_by": round(factor / native, 3)}}
                out = ["15", 0]
        else:
            g["15"] = {"class_type": "ImageScaleBy", "inputs": {"image": out, "upscale_method": "lanczos", "scale_by": factor}}
            out = ["15", 0]
    g["9"] = {"class_type": "SaveImage", "inputs": {"filename_prefix": "jarvis", "images": out}}
    return g


def image_dir(cfg: dict) -> Path:
    return Path(os.path.expanduser(cfg.get("image_dir") or "~/Pictures/Jarvis"))


def find_source(source: str, folder: Path) -> Path:
    """'last'/'seneste' = nyeste billede i billedmappen; ellers et filnavn i mappen. Kun inden for mappen."""
    from jarvis_mac.actions import ActionError
    s = str(source).strip()
    if s.lower() in ("last", "seneste", "sidste", "latest"):
        files = [f for f in folder.glob("*") if f.suffix.lower() in IMAGE_EXT and f.is_file()] if folder.is_dir() else []
        if not files:
            raise ActionError(f"Der er ingen billeder i {folder} endnu. Lav et billede først.")
        return max(files, key=lambda f: f.stat().st_mtime)
    f = (folder / s).resolve()
    if folder.resolve() not in f.parents or f.suffix.lower() not in IMAGE_EXT or not f.is_file():
        raise ActionError(f"Billedet skal ligge i {folder} (png, jpg eller webp)")
    return f


def multipart(fields: dict, file_field: str, filename: str, data: bytes) -> tuple[bytes, str]:
    b = "----jarvis" + uuid.uuid4().hex
    parts = [f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()]
    parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
                 f"Content-Type: application/octet-stream\r\n\r\n".encode() + data + b"\r\n")
    return b"".join(parts) + f"--{b}--\r\n".encode(), f"multipart/form-data; boundary={b}"


def _get(url: str, timeout: float = 10):
    with urllib.request.urlopen(url, timeout=timeout) as r:  # noqa: S310 – kun localhost (ComfyUI)
        return r.read()


def _post(url: str, data: dict, timeout: float = 10):
    req = urllib.request.Request(url, data=json.dumps(data).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310
        return json.loads(r.read())


def _upload(base: str, path: Path) -> str:
    body, ctype = multipart({"overwrite": "true", "type": "input"}, "image", f"jarvis-src-{path.name}", path.read_bytes())
    req = urllib.request.Request(f"{base}/upload/image", data=body, headers={"Content-Type": ctype})
    with urllib.request.urlopen(req, timeout=30) as r:  # noqa: S310
        j = json.loads(r.read())
    return f"{j['subfolder']}/{j['name']}" if j.get("subfolder") else j["name"]


def _options(base: str, node: str, field: str) -> list[str]:
    try:
        info = json.loads(_get(f"{base}/object_info/{node}"))
        return list(info.get(node, {}).get("input", {}).get("required", {}).get(field, [[]])[0] or [])
    except Exception:
        return []


def generate(a: dict, cfg: dict, wait_s: float = 300) -> dict:
    from jarvis_mac.actions import ActionError
    base = (cfg.get("comfy_url") or "http://127.0.0.1:8188").rstrip("/")
    if not base.startswith(("http://127.0.0.1", "http://localhost")):
        raise ActionError("ComfyUI skal køre lokalt (127.0.0.1)")
    prompt = str(a.get("prompt") or "").strip()
    if not prompt:
        raise ActionError("Beskriv billedet (prompt)")
    try:
        names = json.loads(_get(f"{base}/object_info/CheckpointLoaderSimple"))
    except Exception:
        raise ActionError("ComfyUI kører ikke. Start ComfyUI og prøv igen (se README).") from None
    names = names.get("CheckpointLoaderSimple", {}).get("input", {}).get("required", {}).get("ckpt_name", [[]])[0]
    ckpt = cfg.get("comfy_checkpoint") or (names[0] if names else "")
    if not ckpt:
        raise ActionError("ComfyUI har ingen model. Læg en checkpoint-fil i ComfyUI/models/checkpoints.")
    p = preset(ckpt)
    folder = image_dir(cfg)
    src = None
    if a.get("source"):
        src_path = find_source(a["source"], folder)
        src = _upload(base, src_path)
    factor = float(a.get("upscale") or 1)
    up_model = None
    if factor > 1:
        up_model = cfg.get("comfy_upscale_model") or next(iter(_options(base, "UpscaleModelLoader", "model_name")), None)
    w, h = size_for(p, a.get("aspect"), a.get("width"), a.get("height"))
    seed = int(a["seed"]) if str(a.get("seed") or "").strip().isdigit() else random.randint(1, 2**31 - 1)
    wf = workflow(prompt, ckpt, w, h, seed, negative=a.get("negative"), p=p, source_image=src,
                  strength=float(a.get("strength") or 0.55), upscale=factor, upscale_model=up_model)
    pid = _post(f"{base}/prompt", {"prompt": wf})["prompt_id"]
    end = time.time() + wait_s
    while time.time() < end:
        hist = json.loads(_get(f"{base}/history/{pid}"))
        if pid in hist:
            entry = hist[pid]
            if entry.get("status", {}).get("status_str") == "error":
                msgs = [m[1].get("exception_message", "") for m in entry["status"].get("messages", []) if m and m[0] == "execution_error"]
                raise ActionError("ComfyUI fejlede: " + (msgs[0][:200] if msgs else "ukendt fejl"))
            imgs = [i for node in entry.get("outputs", {}).values() for i in node.get("images", [])]
            if not imgs:
                raise ActionError("ComfyUI lavede intet billede")
            i = imgs[0]
            raw = _get(f"{base}/view?filename={urllib.parse.quote(i['filename'])}&subfolder="
                       f"{urllib.parse.quote(i.get('subfolder', ''))}&type={i.get('type', 'output')}", timeout=30)
            folder.mkdir(parents=True, exist_ok=True)
            path = folder / f"jarvis-{int(time.time())}.png"
            path.write_bytes(raw)
            thumb = raw if len(raw) < 900_000 else None
            return {"path": str(path), "model": ckpt, "family": p["family"], "seed": seed,
                    "mode": "redigeret" if src else "nyt", "size": f"{w}x{h}" if not src else None,
                    "upscale": factor if factor > 1 else None, "upscale_model": up_model,
                    "image": ("data:image/png;base64," + base64.b64encode(thumb).decode()) if thumb else None}
        time.sleep(1)
    raise ActionError("Billedet tog for lang tid – det bliver færdigt i ComfyUI")
