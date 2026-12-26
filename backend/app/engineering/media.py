"""Billeder ind: kontrol af filtype, fjernelse af skjulte data (fx GPS) og nedskalering. Formatet afgøres af indholdet, ikke af navnet."""
from __future__ import annotations

import base64
import binascii
import io
import re

MAX_IMAGE = 5 * 1024 * 1024
MAX_SIDE = 2400              # gemmes stort, så typeskiltet kan klippes ud og læses igen
LOOK_SIDE = 1600             # det, AI'en ser i første omgang
MAX_IMAGES = 8


def decode(data_url: str, limit: int) -> bytes:
    m = re.fullmatch(r"(?:data:[\w.+/-]*(?:;[\w=.-]+)*;base64,)?([A-Za-z0-9+/=\s]+)", data_url or "")
    if not m:
        raise ValueError("Filen er ikke sendt rigtigt (base64 mangler)")
    if len(m.group(1)) > limit * 4 // 3 + 1000:
        raise ValueError(f"Filen er for stor (højst {limit / 1_000_000:.0f} MB)")
    try:
        return base64.b64decode(m.group(1), validate=False)
    except (binascii.Error, ValueError) as e:
        raise ValueError("Filen er beskadiget") from e


def clean_image(data: bytes) -> bytes:
    """→ JPEG uden metadata, vendt rigtigt og højst 2400 px. Kaster ValueError, hvis det ikke er et billede."""
    from PIL import Image, ImageOps
    if len(data) > MAX_IMAGE:
        raise ValueError("Billedet er større end 5 MB")
    try:
        with Image.open(io.BytesIO(data)) as im:
            if im.format not in ("JPEG", "PNG", "WEBP", "GIF", "MPO"):
                raise ValueError("Brug JPEG, PNG eller WebP")
            if im.width * im.height > 60_000_000 or min(im.size) < 32:
                raise ValueError("Billedet er for stort eller for lille")
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((MAX_SIDE, MAX_SIDE))
            out = io.BytesIO()
            im.save(out, "JPEG", quality=84)            # exif gives ikke videre, så sted og kamera følger ikke med
            return out.getvalue()
    except ValueError:
        raise
    except Exception as e:  # noqa: BLE001 – Pillow kaster mange slags fejl på ødelagte filer
        raise ValueError("Filen er ikke et gyldigt billede") from e


def fit(jpeg: bytes, side: int = LOOK_SIDE, quality: int = 84) -> bytes:
    """Mindre udgave; billedet røres ikke, hvis det er lille nok."""
    from PIL import Image
    with Image.open(io.BytesIO(jpeg)) as im:
        if max(im.size) <= side:
            return jpeg
        im.thumbnail((side, side))
        out = io.BytesIO()
        im.save(out, "JPEG", quality=quality)
        return out.getvalue()


def thumb(jpeg: bytes, side: int = 320) -> bytes:
    from PIL import Image
    with Image.open(io.BytesIO(jpeg)) as im:
        im.thumbnail((side, side))
        out = io.BytesIO()
        im.save(out, "JPEG", quality=72)
        return out.getvalue()


def data_url(jpeg: bytes) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()
