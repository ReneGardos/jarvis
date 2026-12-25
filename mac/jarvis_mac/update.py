"""Jarvis til Mac opdaterer sig selv: hent nyeste kode (git), installér den i sit eget miljø, og genstart.

Serveren fortæller ved hvert start, hvilken version der er den nyeste (heartbeat → "latest"). Er den nyere, og er
auto_update slået til (standard), henter hjælperen den og afslutter med kode 75, så launchd starter den nye version.
Kun `git pull --ff-only` på Jarvis' egen mappe og `pip install` i Jarvis' eget miljø – intet med sudo, ingen ændrede
tilladelser (dine indstillinger i ~/.jarvis-mac/config.json bevares)."""
from __future__ import annotations

import logging
import os
import sys
from pathlib import Path

log = logging.getLogger("jarvis_mac.update")
RESTART_CODE = 75


def vtuple(v: str) -> tuple[int, ...]:
    out = []
    for part in str(v or "0").split("."):
        digits = "".join(ch for ch in part if ch.isdigit())
        out.append(int(digits or 0))
    return tuple(out)


def newer(latest: str, current: str) -> bool:
    return bool(latest) and vtuple(latest) > vtuple(current)


def repo_dir(cfg: dict) -> Path | None:
    """Mappen med Jarvis-koden (get.sh lægger den i ~/jarvis). Kun en git-mappe med mac/pyproject.toml godtages."""
    for p in (cfg.get("repo_dir"), os.environ.get("JARVIS_DIR"), str(Path.home() / "jarvis")):
        if p and (Path(p) / ".git").exists() and (Path(p) / "mac" / "pyproject.toml").exists():
            return Path(p)
    return None


PACKAGE = "https://github.com/ReneGardos/jarvis/archive/refs/heads/main.zip#subdirectory=mac"


def pip_update() -> dict:
    """Windows og Linux: hent nyeste version direkte fra Jarvis' kodelager ind i hjælperens eget miljø."""
    import subprocess

    from jarvis_mac.actions import ActionError
    p = subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--upgrade", "--force-reinstall", "--no-deps", "jarvis-mac @ " + PACKAGE],
                       capture_output=True, text=True, timeout=600)
    if p.returncode:
        raise ActionError("Opdateringen mislykkedes: " + (p.stderr or p.stdout)[-300:])
    return {"updated": True, "from": "", "to": "", "restart": True}


def self_update(a, ctx) -> dict:
    """Handling (og automatisk ved start): git pull + pip install. Genstart sker bagefter (kode 75 → launchd)."""
    from jarvis_mac.actions import ActionError
    repo = repo_dir(ctx.cfg)
    if not repo:
        raise ActionError("Fandt ikke Jarvis-mappen (~/jarvis). Kør installationslinjen fra appen én gang til.")
    before = ctx.sh(["git", "-C", str(repo), "rev-parse", "HEAD"])
    ctx.sh(["git", "-C", str(repo), "pull", "--ff-only", "-q"], timeout=120)
    after = ctx.sh(["git", "-C", str(repo), "rev-parse", "HEAD"])
    if after != before:
        ctx.sh([sys.executable, "-m", "pip", "install", "--quiet", "--upgrade", str(repo / "mac")], timeout=600)
    return {"updated": after != before, "from": before[:8], "to": after[:8], "restart": after != before}


def maybe_update(cfg: dict, latest: str, current: str, ctx) -> bool:
    """True = ny version installeret → kalderen afslutter med RESTART_CODE."""
    if not cfg.get("auto_update", True) or not newer(latest, current):
        return False
    try:
        r = pip_update() if getattr(ctx, "pc", False) and not repo_dir(cfg) and sys.prefix != sys.base_prefix else self_update({}, ctx)
        log.info("Opdateret %s → %s", r["from"], r["to"])
        return bool(r["updated"])
    except Exception as e:  # noqa: BLE001 – en mislykket opdatering må aldrig stoppe hjælperen
        log.warning("Automatisk opdatering mislykkedes: %s", e)
        return False
