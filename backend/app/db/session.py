from __future__ import annotations

import uuid
from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings
import app.db.tenant  # noqa: F401  – registrerer tenant-hændelserne på alle sessioner


def _engine_kwargs(url: str) -> dict:
    """Forbindelsesindstillinger efter miljø.

    * Serverless (Vercel) mod Neons PgBouncer (transaction mode): ingen klient-pool og ingen genbrugte
      prepared statements (TD-1 i docs/TECHNOLOGY-DECISIONS.md).
    * SQLite (tests): ingen pool-parametre.
    * Ellers (selvhostet Postgres): almindelig pool.
    """
    s = get_settings()
    if url.startswith("sqlite"):
        return {}
    if s.serverless or "-pooler." in url:
        return {
            "poolclass": NullPool,
            "connect_args": {
                "statement_cache_size": 0,
                "prepared_statement_cache_size": 0,
                "prepared_statement_name_func": lambda: f"__asyncpg_{uuid.uuid4().hex}__",
            },
        }
    return {"pool_pre_ping": True, "pool_size": 10, "max_overflow": 5}


_url = get_settings().database_url
engine = create_async_engine(_url, **_engine_kwargs(_url))
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
