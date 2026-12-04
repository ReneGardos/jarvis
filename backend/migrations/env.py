"""Alembic-miljø. Nye migrationer: alembic revision --autogenerate -m "beskrivelse"."""
import asyncio

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import get_settings
from app.db.models import Base

target_metadata = Base.metadata
# Migrationer kører over en DIREKTE forbindelse (Neon: uden "-pooler"); appen bruger den poolede.
MIGRATION_URL = get_settings().migration_database_url


def run_migrations_offline() -> None:
    context.configure(url=MIGRATION_URL, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def _do_run(connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
    with context.begin_transaction():
        if connection.dialect.name == "postgresql":
            # Flere serverinstanser kan starte samtidig (serverless): kun én migrerer ad gangen, de andre venter
            # og ser derefter at databasen allerede er på nyeste version.
            from sqlalchemy import text
            connection.execute(text("SELECT pg_advisory_xact_lock(727101)"))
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
