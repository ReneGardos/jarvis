"""Alembic-miljø. Nye migrationer: alembic revision --autogenerate -m "beskrivelse"."""
import asyncio

import os

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.db.models import Base

target_metadata = Base.metadata
# Migrationer kører over en DIREKTE forbindelse (Neon: uden "-pooler"); appen bruger den poolede.
MIGRATION_URL = os.environ.get("MIGRATION_DATABASE_URL") or get_settings().database_url


def run_migrations_offline() -> None:
    context.configure(url=MIGRATION_URL, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def _do_run(connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    engine = create_async_engine(MIGRATION_URL)
    async with engine.connect() as conn:
        await conn.run_sync(_do_run)
    await engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
