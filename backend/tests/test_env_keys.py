"""Gemini- og Mistral-nøgler fra Vercel flyttes krypteret ind i databasen og slår de gratis reservemodeller til."""
import os

import pytest

pytest.importorskip("fastapi")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

from sqlalchemy import select  # noqa: E402

from app.db.models import ModelConfig, Secret  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.db.tenant import system_session  # noqa: E402
from app.llm import registry as R  # noqa: E402
from test_tenant_api import run, users  # noqa: E402,F401,F811


def test_noegler_fra_miljoeet(users, monkeypatch):
    monkeypatch.setattr(R._settings, "gemini_api_key", "g-test-noegle")
    monkeypatch.setattr(R._settings, "mistral_api_key", "")

    async def scenario():
        async with system_session(SessionLocal) as db:
            await db.execute(Secret.__table__.delete().where(Secret.name.in_(["gemini_api_key", "mistral_api_key"])))
            await db.commit()
            await R.registry.seed(db)
            sec = await db.scalar(select(Secret).where(Secret.name == "gemini_api_key"))
            assert sec is not None and sec.ciphertext != "g-test-noegle"                     # krypteret, ikke i klartekst
            assert await db.scalar(select(Secret).where(Secret.name == "mistral_api_key")) is None
            gem = (await db.scalars(select(ModelConfig).where(ModelConfig.secret_name == "gemini_api_key"))).all()
            mis = (await db.scalars(select(ModelConfig).where(ModelConfig.secret_name == "mistral_api_key"))).all()
            assert gem and all(m.enabled for m in gem)
            assert mis and not any(m.enabled for m in mis)
            specs = [s for s in await R.registry.specs(db) if s.provider == "gemini" or "generativelanguage" in (s.base_url or "")]
            assert specs and specs[0].api_key == "g-test-noegle" and specs[0].free
    run(scenario())


def test_ny_noegle_i_miljoeet_erstatter_den_gamle(users, monkeypatch):
    monkeypatch.setattr(R._settings, "mistral_api_key", "")

    async def scenario():
        async with system_session(SessionLocal) as db:
            await db.execute(Secret.__table__.delete().where(Secret.name == "gemini_api_key"))
            await db.commit()
            monkeypatch.setattr(R._settings, "gemini_api_key", "gammel-noegle")
            await R.registry.seed(db)
            monkeypatch.setattr(R._settings, "gemini_api_key", "ny-noegle")
            await R.registry.seed(db)
            specs = [s for s in await R.registry.specs(db) if "generativelanguage" in (s.base_url or "")]
            assert specs and all(s.api_key == "ny-noegle" for s in specs)
            n = len((await db.scalars(select(Secret).where(Secret.name == "gemini_api_key"))).all())
            assert n == 1                                                                    # erstattet, ikke dubleret
    run(scenario())
