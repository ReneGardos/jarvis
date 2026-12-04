"""Kører Alembic-migrationer programmatisk (fx ved opstart på Vercel, hvor der ikke er en shell)."""
from __future__ import annotations

from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]


def run_migrations() -> None:
    """Synkron – kald den i en tråd (asyncio.to_thread), da Alembics env.py selv kører en event loop."""
    from alembic import command
    from alembic.config import Config
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    command.upgrade(cfg, "head")
