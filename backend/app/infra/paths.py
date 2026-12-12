"""Where engines keep files on the Mac/server. Everything lives under one data root so backup-jarvis.sh gets it all."""
from __future__ import annotations

import os
import re
from pathlib import Path


def data_root() -> Path:
    from app.core.config import get_settings
    raw = os.environ.get("JARVIS_DATA_DIR", "")
    return Path(raw) if raw else get_settings().upload_dir.parent


def user_dir(kind: str, user_id: int, *parts: str) -> Path:
    """data/<kind>/<user_id>/<parts…> – created with owner-only permissions. Names are sanitised (no ../)."""
    safe = [re.sub(r"[^A-Za-z0-9._-]", "_", p)[:80] or "_" for p in parts]
    p = data_root().joinpath(kind, str(int(user_id)), *safe)
    p.mkdir(parents=True, exist_ok=True, mode=0o700)
    return p


def inside(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False
