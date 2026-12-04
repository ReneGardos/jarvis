"""Jarvis backend – FastAPI. API-dokumentation: /api/docs (kræver login i UI for kald)."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text

from app.api.routes import admin, auth, chat, cron, documents, jobs, memory, planning, system
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import User
from app.db.session import SessionLocal
from app.llm.registry import registry

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("jarvis")
VERSION = "3.0.0-dev"


async def bootstrap() -> None:
    s = get_settings()
    missing = s.validate_required()
    if missing:
        raise RuntimeError(f"Manglende konfiguration: {', '.join(missing)}. Kør scripts/gen_secrets.py")
    from datetime import datetime, timezone
    from app.db.models import Assistant
    from app.db.tenant import system_session, user_session
    if s.run_migrations_on_start:
        import asyncio
        from app.db.migrate import run_migrations
        await asyncio.to_thread(run_migrations)
    async with system_session(SessionLocal) as db:
        if (await db.scalar(select(func.count()).select_from(User))) == 0:
            if not (s.admin_email and s.admin_password):
                raise RuntimeError("Ingen bruger findes. Sæt ADMIN_EMAIL og ADMIN_PASSWORD i .env")
            # Første bruger er platformens ejer
            owner = User(email=s.admin_email.lower(), password_hash=hash_password(s.admin_password), display_name="Ejer",
                         role="super_admin", status="active", email_verified_at=datetime.now(timezone.utc))
            db.add(owner)
            await db.commit()
            async with user_session(SessionLocal, owner.id) as udb:
                udb.add(Assistant(name="Jarvis"))
                await udb.commit()
            log.info("Bruger %s oprettet som super-admin. Fjern ADMIN_PASSWORD fra miljøet nu.", s.admin_email)
        await registry.seed(db)
    from app.memory.vectorstore import vectors
    try:
        if vectors.available:          # i skyen er der ingen lokal Qdrant – spring ventetiden over
            await vectors.ensure_collections()
    except Exception as e:
        log.warning("Qdrant/embeddings ikke klar endnu (%s). Hukommelse falder tilbage til tekstsøgning.", e)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await bootstrap()
    from app.services import automation
    if get_settings().scheduler_enabled:
        await automation.start()
    log.info("Jarvis %s kører%s", VERSION, " (serverless)" if get_settings().serverless else "")
    yield
    if get_settings().scheduler_enabled:
        automation.scheduler.shutdown(wait=False)


app = FastAPI(title="Jarvis API", version=VERSION, lifespan=lifespan, docs_url="/api/docs",
              openapi_url="/api/openapi.json", redoc_url="/api/redoc")

app.add_middleware(CORSMiddleware, allow_origins=get_settings().allowed_origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])
# Rate limiting pr. IP (login, chat, dokumenter, resten af API'et). Lægges yderst, så misbrug afvises tidligt.
from app.core.ratelimit import RateLimitMiddleware  # noqa: E402

app.add_middleware(RateLimitMiddleware)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["Cache-Control"] = resp.headers.get("Cache-Control", "no-store")
    return resp


from app.db.tenant import TenantViolation  # noqa: E402


@app.exception_handler(TenantViolation)
async def tenant_violation(request: Request, exc: TenantViolation):
    log.warning("Tenant-overtrædelse afvist på %s: %s", request.url.path, exc)
    return JSONResponse({"detail": "Ingen adgang til disse data"}, status_code=403)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("Uventet fejl på %s", request.url.path)
    return JSONResponse({"detail": "Intern fejl – se backend-loggen"}, status_code=500)


@app.get("/api/health", tags=["system"])
async def health():
    from app.llm.registry import ollama
    import httpx
    status = {"version": VERSION, "database": False, "ollama": False, "qdrant": False}
    try:
        async with SessionLocal() as db:
            await db.execute(text("select 1"))
        status["database"] = True
    except Exception:
        pass
    try:
        await ollama.list_models()
        status["ollama"] = True
    except Exception:
        pass
    try:
        s = get_settings()
        async with httpx.AsyncClient(timeout=3, headers={"api-key": s.qdrant_api_key}) as c:
            status["qdrant"] = (await c.get(f"{s.qdrant_url}/collections")).status_code == 200
    except Exception:
        pass
    return status


for r in (auth, admin, chat, memory, planning, documents, jobs, cron, system):
    app.include_router(r.router)
