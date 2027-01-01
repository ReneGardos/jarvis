"""Central konfiguration. Læses fra miljøvariabler (se .env.example)."""
from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, Field


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def _is_serverless() -> bool:
    return _env("JARVIS_SERVERLESS", "") == "1" or bool(_env("VERCEL", ""))


def valid_timezone(name: str | None, default: str = "Europe/Copenhagen") -> str:
    """Serverless-platforme sætter TZ=':UTC' (POSIX-format med kolon) som platformens standard. Det er ikke brugerens
    tidszone, så den ignoreres. Ellers bruges navnet kun, hvis det er en gyldig IANA-tidszone."""
    from zoneinfo import ZoneInfo
    n = (name or "").strip()
    if not n or n.startswith(":"):
        return default
    try:
        ZoneInfo(n)
        return n
    except Exception:  # noqa: BLE001
        return default


def asyncpg_url(url: str) -> str:
    """Omsætter en almindelig Postgres-URL (fx fra Neon/Vercel: postgresql://…?sslmode=require&channel_binding=require)
    til SQLAlchemy+asyncpg-format. asyncpg kender ikke sslmode/channel_binding, men bruger ssl=require."""
    from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
    if not url or url.startswith("sqlite"):
        return url
    parts = urlsplit(url)
    scheme = "postgresql+asyncpg" if parts.scheme in ("postgres", "postgresql", "postgresql+asyncpg") else parts.scheme
    q = dict(parse_qsl(parts.query))
    sslmode = q.pop("sslmode", None)
    q.pop("channel_binding", None)
    if sslmode and sslmode != "disable" and "ssl" not in q:
        q["ssl"] = "require"
    return urlunsplit((scheme, parts.netloc, parts.path, urlencode(q), parts.fragment))


class Settings(BaseModel):
    database_url: str = Field(default_factory=lambda: asyncpg_url(_env("DATABASE_URL", "postgresql+asyncpg://jarvis:jarvis@localhost:5432/jarvis")))
    # Migrationer over en direkte forbindelse (Neon via Vercel sætter DATABASE_URL_UNPOOLED)
    migration_database_url: str = Field(default_factory=lambda: asyncpg_url(
        _env("MIGRATION_DATABASE_URL") or _env("DATABASE_URL_UNPOOLED") or _env("DATABASE_URL", "postgresql+asyncpg://jarvis:jarvis@localhost:5432/jarvis")))
    # Serverless har ingen baggrundsproces: Vercel Cron / GitHub Actions kalder /api/cron/tick med denne hemmelighed
    cron_secret: str = Field(default_factory=lambda: _env("CRON_SECRET"))
    # Ekstra nøgle til et eksternt ur (Neon-funktionen "ur"). Egen nøgle, så den kan skiftes uden at ramme Vercel Cron og GitHub.
    cron_secret_clock: str = Field(default_factory=lambda: _env("CRON_SECRET_CLOCK"))
    run_migrations_on_start: bool = Field(default_factory=lambda: _env("RUN_MIGRATIONS_ON_START", "0") == "1")
    qdrant_url: str = Field(default_factory=lambda: _env("QDRANT_URL", "http://localhost:6333"))
    qdrant_api_key: str = Field(default_factory=lambda: _env("QDRANT_API_KEY"))
    ollama_url: str = Field(default_factory=lambda: _env("OLLAMA_URL", "http://localhost:11434"))
    searxng_url: str = Field(default_factory=lambda: _env("SEARXNG_URL", "http://localhost:8080"))

    master_key: str = Field(default_factory=lambda: _env("JARVIS_MASTER_KEY"))
    jwt_secret: str = Field(default_factory=lambda: _env("JWT_SECRET"))
    jwt_ttl_minutes: int = Field(default_factory=lambda: int(_env("JWT_TTL_MINUTES", "129600")))   # 90 dage; fornys ved brug (/api/auth/renew)
    admin_email: str = Field(default_factory=lambda: _env("ADMIN_EMAIL"))
    admin_password: str = Field(default_factory=lambda: _env("ADMIN_PASSWORD"))
    # Nødnøgle til ejeren: sæt ADMIN_PASSWORD til en ny adgangskode og ADMIN_PASSWORD_RESET=1, udrul, log ind,
    # og slet så begge. Adgangskoden vælges af ejeren selv i Vercel og passerer aldrig gennem chat eller app.
    admin_password_reset: bool = Field(default_factory=lambda: _env("ADMIN_PASSWORD_RESET", "0") == "1")
    frontend_origin: str = Field(default_factory=lambda: _env("FRONTEND_ORIGIN", "http://localhost:3000"))

    ollama_default_model: str = Field(default_factory=lambda: _env("OLLAMA_DEFAULT_MODEL", "qwen2.5:7b-instruct"))
    ollama_large_model: str = Field(default_factory=lambda: _env("OLLAMA_LARGE_MODEL", "qwen2.5:14b-instruct"))
    ollama_code_model: str = Field(default_factory=lambda: _env("OLLAMA_CODE_MODEL", "qwen2.5-coder:7b"))
    ollama_embed_model: str = Field(default_factory=lambda: _env("OLLAMA_EMBED_MODEL", "nomic-embed-text"))
    openai_api_key: str = Field(default_factory=lambda: _env("OPENAI_API_KEY"))
    anthropic_api_key: str = Field(default_factory=lambda: _env("ANTHROPIC_API_KEY"))
    # Pris-firewall (app/llm/costpolicy.py): 0 kr. som standard. Betalte udbydere kræver BÅDE tilladelse og budget.
    cloud_budget_dkk_month: float = Field(default_factory=lambda: float(
        _env("AI_MONTHLY_BUDGET_DKK") or _env("CLOUD_BUDGET_DKK_MONTH", "0")))
    ai_allow_paid_providers: bool = Field(default_factory=lambda: _env("AI_ALLOW_PAID_PROVIDERS", "false").strip().lower()
                                          in ("1", "true", "yes", "ja", "on"))
    ai_free_hosts: str = Field(default_factory=lambda: _env("AI_FREE_HOSTS"))   # ekstra gratis-adresser, kommasepareret
    # 0 kr.-tilstand (app/infra/zerocost.py): blokerer betalte AI-udbydere, E2B og betalte forbindelser. Standard: TIL.
    zero_cost_mode: bool = Field(default_factory=lambda: _env("ZERO_COST_MODE", "true").lower() not in ("0", "false", "no", "nej", "off"))

    brave_api_key: str = Field(default_factory=lambda: _env("BRAVE_API_KEY"))

    caldav_url: str = Field(default_factory=lambda: _env("CALDAV_URL", "https://caldav.icloud.com"))
    caldav_username: str = Field(default_factory=lambda: _env("CALDAV_USERNAME"))
    caldav_password: str = Field(default_factory=lambda: _env("CALDAV_PASSWORD"))

    ntfy_url: str = Field(default_factory=lambda: _env("NTFY_URL", "https://ntfy.sh"))
    ntfy_topic: str = Field(default_factory=lambda: _env("NTFY_TOPIC"))
    smtp_host: str = Field(default_factory=lambda: _env("SMTP_HOST"))
    smtp_port: int = Field(default_factory=lambda: int(_env("SMTP_PORT", "587")))
    smtp_user: str = Field(default_factory=lambda: _env("SMTP_USER"))
    smtp_password: str = Field(default_factory=lambda: _env("SMTP_PASSWORD"))
    notify_email: str = Field(default_factory=lambda: _env("NOTIFY_EMAIL"))

    # I serverless er kun /tmp skrivbar (og midlertidig): originalfiler bevares ikke, men teksten gemmes i databasen
    upload_dir: Path = Field(default_factory=lambda: Path(_env("UPLOAD_DIR", "/tmp/jarvis/uploads" if _is_serverless() else "/data/uploads")))
    backup_dir: Path = Field(default_factory=lambda: Path(_env("BACKUP_DIR", "/tmp/jarvis/backups" if _is_serverless() else "/data/backups")))
    voice_model_dir: Path = Field(default_factory=lambda: Path(_env("VOICE_MODEL_DIR", "/data/voice-models")))
    workspace_roots: list[str] = Field(default_factory=lambda: [p for p in _env("WORKSPACE_ROOTS", "/workspace").split(",") if p])

    whisper_model: str = Field(default_factory=lambda: _env("WHISPER_MODEL", "small"))
    piper_voice: str = Field(default_factory=lambda: _env("PIPER_VOICE", "da_DK-talesyntese-medium"))
    timezone: str = Field(default_factory=lambda: valid_timezone(_env("JARVIS_TIMEZONE") or _env("TZ")))

    # ---- 3.0: drift, konti og cloud ----
    # Serverless (Vercel sætter VERCEL=1): ingen klient-pool mod databasen og ingen baggrunds-planlægger i processen.
    serverless: bool = Field(default_factory=lambda: _env("JARVIS_SERVERLESS", "1" if _env("VERCEL") else "0") == "1")
    scheduler_enabled: bool = Field(default_factory=lambda: _env("JARVIS_SCHEDULER", "0" if (_env("VERCEL") or _env("JARVIS_SERVERLESS") == "1") else "1") == "1")
    # closed = kun admin opretter konti · approval = alle kan registrere, admin godkender · open = åben med e-mailbekræftelse
    registration_mode: str = Field(default_factory=lambda: _env("REGISTRATION_MODE", "approval"))
    public_app_url: str = Field(default_factory=lambda: _env("PUBLIC_APP_URL", "https://renegardos.github.io/jarvis/"))
    # Flere tilladte afsendere (kommasepareret) ud over FRONTEND_ORIGIN, fx Lite-appen på GitHub Pages
    extra_origins: list[str] = Field(default_factory=lambda: [o.strip() for o in _env("EXTRA_ORIGINS").split(",") if o.strip()])
    groq_api_key: str = Field(default_factory=lambda: _env("GROQ_API_KEY"))
    # Gratis reserver til agenterne. Sættes i Vercel (samme navne som på jarvis-ai virker også) og flyttes
    # krypteret ind i databasen ved start – præcis som GROQ_API_KEY. Kan også lægges i appen under Konto → Nøgler.
    gemini_api_key: str = Field(default_factory=lambda: _env("GEMINI_API_KEY") or _env("GEMINI_KEY"))
    mistral_api_key: str = Field(default_factory=lambda: _env("MISTRAL_API_KEY") or _env("MISTRAL_KEY"))
    nvidia_api_key: str = Field(default_factory=lambda: _env("NVIDIA_API_KEY") or _env("NVIDIA_KEY"))   # kun til selvudvikling
    # Egen AI-server (selfhost/): adresse + nøgle fra installationen. Kan også lægges ind i appen (Konto → Nøgler)
    own_ai_url: str = Field(default_factory=lambda: _env("OWN_AI_URL"))
    own_ai_key: str = Field(default_factory=lambda: _env("OWN_AI_KEY"))
    # Cookies på tværs af domæner (app på github.io, API på vercel.app) kræver SameSite=None; Secure
    cross_site_cookies: bool = Field(default_factory=lambda: _env("CROSS_SITE_COOKIES", "0") == "1")

    @property
    def allowed_origins(self) -> list[str]:
        return [o for o in [self.frontend_origin, *self.extra_origins] if o]

    def validate_required(self) -> list[str]:
        missing = [n for n, v in {
            "JARVIS_MASTER_KEY": self.master_key,
            "JWT_SECRET": self.jwt_secret,
        }.items() if not v]
        return missing


@lru_cache
def get_settings() -> Settings:
    return Settings()
