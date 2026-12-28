"""Databasemodeller (PostgreSQL via SQLAlchemy 2.0)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import (JSON, BigInteger, Boolean, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text,
                        UniqueConstraint, func, true as sa_true)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.db.tenant import Owned


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


# ---------- Organisationer, brugere & sikkerhed ----------
ROLES = ("super_admin", "org_admin", "user", "restricted")
USER_STATUSES = ("pending", "active", "suspended")


class Organization(Base, TimestampMixin):
    __tablename__ = "organizations"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))


class User(Base, TimestampMixin):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(100), default="")
    language: Mapped[str] = mapped_column(String(5), default="da")
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 3.0: roller, organisation, status og profil
    role: Mapped[str] = mapped_column(String(20), default="user", server_default="user")
    status: Mapped[str] = mapped_column(String(20), default="active", server_default="active", index=True)
    org_id: Mapped[int | None] = mapped_column(ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True, index=True)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="Europe/Copenhagen", server_default="Europe/Copenhagen")
    avatar_url: Mapped[str] = mapped_column(String(500), default="", server_default="")
    preferences: Mapped[dict] = mapped_column(JSON, default=dict)
    # Adgang pr. bruger: funktioner ejeren har givet (NULL = alle). Kan ikke ændres af brugeren selv.
    features: Mapped[list | None] = mapped_column(JSON, nullable=True, default=None)


class AuthToken(Base):
    """Engangstokens til e-mailbekræftelse og nulstilling af adgangskode. Kun hash af tokenet gemmes."""
    __tablename__ = "auth_tokens"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # sha256 af tokenet
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(30))  # verify_email / reset_password
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Assistant(Owned, Base, TimestampMixin):
    """Brugerens personlige assistent: identitet, personlighed, stemme, agenter og budget."""
    __tablename__ = "assistants"
    __table_args__ = (UniqueConstraint("user_id", name="uq_assistant_user"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(60), default="Jarvis")
    personality: Mapped[str] = mapped_column(String(40), default="professionel")
    style: Mapped[str] = mapped_column(String(40), default="kortfattet")
    language: Mapped[str] = mapped_column(String(5), default="da")
    voice: Mapped[str] = mapped_column(String(60), default="")
    instructions: Mapped[str] = mapped_column(Text, default="")
    enabled_agents: Mapped[list] = mapped_column(JSON, default=list)   # tom = alle tilladte
    model_prefs: Mapped[dict] = mapped_column(JSON, default=dict)
    monthly_budget_dkk: Mapped[float] = mapped_column(Float, default=0.0)
    local_only: Mapped[bool] = mapped_column(Boolean, default=False)


class AuthSession(Base, TimestampMixin):
    __tablename__ = "auth_sessions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Secret(Base, TimestampMixin):
    """Krypterede API-nøgler (Fernet). Klarteksten forlader aldrig backend."""
    __tablename__ = "secrets"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    ciphertext: Mapped[str] = mapped_column(Text)


class Setting(Base, TimestampMixin):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    actor: Mapped[str] = mapped_column(String(50))          # user / agent:<navn> / system
    action: Mapped[str] = mapped_column(String(100), index=True)
    target: Mapped[str] = mapped_column(String(300), default="")
    decision: Mapped[str] = mapped_column(String(30), default="")
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    ip: Mapped[str] = mapped_column(String(64), default="")


class Approval(Owned, Base, TimestampMixin):
    """Handlinger AI'en har foreslået, som venter på din godkendelse."""
    __tablename__ = "approvals"
    id: Mapped[int] = mapped_column(primary_key=True)
    agent: Mapped[str] = mapped_column(String(50))
    tool: Mapped[str] = mapped_column(String(100))
    args: Mapped[dict] = mapped_column(JSON)
    risk: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(Text, default="")
    summary: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True)  # pending/approved/rejected/executed/failed
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    conversation_id: Mapped[int | None] = mapped_column(ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ---------- Samtaler ----------
class Conversation(Owned, Base, TimestampMixin):
    __tablename__ = "conversations"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200), default="Ny samtale")
    agent: Mapped[str] = mapped_column(String(50), default="main")
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    messages: Mapped[list["Message"]] = relationship(back_populates="conversation", cascade="all, delete-orphan",
                                                     order_by="Message.id")


class Message(Owned, Base):
    __tablename__ = "messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(20))  # user/assistant/tool/system
    content: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(String(100), default="")
    agent: Mapped[str] = mapped_column(String(50), default="")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)  # kilder, værktøjskald, tokens
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    conversation: Mapped[Conversation] = relationship(back_populates="messages")


# ---------- Hukommelse ----------
class Memory(Owned, Base, TimestampMixin):
    __tablename__ = "memories"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(30), index=True)  # preference/fact/project/decision/plan/person/task
    content: Mapped[str] = mapped_column(Text)
    tier: Mapped[str] = mapped_column(String(10), default="short", index=True)  # short / long
    importance: Mapped[float] = mapped_column(Float, default=0.5)
    access_count: Mapped[int] = mapped_column(Integer, default=0)
    last_accessed: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source_conversation_id: Mapped[int | None] = mapped_column(ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    superseded_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # 3.0: auto-udtrukne minder kan kræve godkendelse (pending) før assistenten bruger dem
    status: Mapped[str] = mapped_column(String(12), default="active", server_default="active", index=True)
    source: Mapped[str] = mapped_column(String(10), default="user", server_default="user")  # user / auto
    # 0017: semantisk søgning i Postgres (se memory/embedder.py) – vektor som JSON + hvilken model der lavede den
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True, deferred=True)
    embed_model: Mapped[str] = mapped_column(String(60), default="", server_default="")


# ---------- Projekter, opgaver, kalender ----------
class Project(Owned, Base, TimestampMixin):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="active")
    folder: Mapped[str] = mapped_column(String(500), default="")  # sti under /workspace
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Task(Owned, Base, TimestampMixin):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(300))
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="todo", index=True)  # todo/doing/done
    priority: Mapped[int] = mapped_column(Integer, default=2)  # 1 høj – 4 lav
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    estimate_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    remind_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reminded: Mapped[bool] = mapped_column(Boolean, default=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CalendarEvent(Owned, Base, TimestampMixin):
    """Lokal cache + egne aftaler. Synkroniseres med CalDAV (Apple/Google/Nextcloud)."""
    __tablename__ = "calendar_events"
    __table_args__ = (UniqueConstraint("user_id", "uid", name="uq_event_user_uid"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    uid: Mapped[str] = mapped_column(String(300))
    calendar: Mapped[str] = mapped_column(String(200), default="local")
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")
    location: Mapped[str] = mapped_column(String(300), default="")
    start: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    all_day: Mapped[bool] = mapped_column(Boolean, default=False)
    remote_href: Mapped[str] = mapped_column(String(500), default="")
    remind_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reminded: Mapped[bool] = mapped_column(Boolean, default=False)


# ---------- Dokumenter & research ----------
class Document(Owned, Base, TimestampMixin):
    __tablename__ = "documents"
    id: Mapped[int] = mapped_column(primary_key=True)
    filename: Mapped[str] = mapped_column(String(300))
    path: Mapped[str] = mapped_column(String(500))
    mime: Mapped[str] = mapped_column(String(100))
    size: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    folder: Mapped[str] = mapped_column(String(200), default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    summary: Mapped[str] = mapped_column(Text, default="")
    text_preview: Mapped[str] = mapped_column(Text, default="")
    chunk_count: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="processing")
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)


class ResearchItem(Owned, Base, TimestampMixin):
    __tablename__ = "research_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    query: Mapped[str] = mapped_column(Text)
    report: Mapped[str] = mapped_column(Text, default="")
    sources: Mapped[list] = mapped_column(JSON, default=list)
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)


# ---------- Modeller ----------
class ModelConfig(Base, TimestampMixin):
    __tablename__ = "models"
    id: Mapped[int] = mapped_column(primary_key=True)
    provider: Mapped[str] = mapped_column(String(30))     # ollama / openai / anthropic / openai_compatible
    model: Mapped[str] = mapped_column(String(150))
    label: Mapped[str] = mapped_column(String(150), default="")
    tier: Mapped[str] = mapped_column(String(20), default="local_small")  # local_small/local_large/local_code/cloud
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    context_window: Mapped[int] = mapped_column(Integer, default=8192)
    cost_in_dkk_per_mtok: Mapped[float] = mapped_column(Float, default=0.0)
    cost_out_dkk_per_mtok: Mapped[float] = mapped_column(Float, default=0.0)
    base_url: Mapped[str] = mapped_column(String(300), default="")
    secret_name: Mapped[str] = mapped_column(String(100), default="")
    capabilities: Mapped[list] = mapped_column(JSON, default=list)  # tools, vision, code, reasoning


class UsageRecord(Owned, Base):
    __tablename__ = "usage"
    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    provider: Mapped[str] = mapped_column(String(30))
    model: Mapped[str] = mapped_column(String(150))
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    cost_dkk: Mapped[float] = mapped_column(Float, default=0.0)
    agent: Mapped[str] = mapped_column(String(50), default="")
    # 3.0: forbrug knyttet til en agent-opgave (sporing af tokens og pris pr. opgave)
    job_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)


# ---------- Automatisering ----------
class Automation(Owned, Base, TimestampMixin):
    __tablename__ = "automations"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(30))   # agent_prompt / daily_report / url_check / notify
    cron: Mapped[str] = mapped_column(String(100))  # standard 5-felts cron, Europe/Copenhagen
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_status: Mapped[str] = mapped_column(String(20), default="")
    last_output: Mapped[str] = mapped_column(Text, default="")


class AutomationRun(Owned, Base):
    __tablename__ = "automation_runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    automation_id: Mapped[int] = mapped_column(ForeignKey("automations.id", ondelete="CASCADE"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="running")
    output: Mapped[str] = mapped_column(Text, default="")


class Notification(Owned, Base):
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    level: Mapped[str] = mapped_column(String(20), default="info")
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    link: Mapped[str] = mapped_column(String(300), default="")


# ---------- 3.0: Persistent orkestrering (trin 4) ----------
class Job(Owned, Base, TimestampMixin):
    """En opgave til en agent, der overlever genstart. Tilstande: app/orchestration/states.py."""
    __tablename__ = "jobs"
    id: Mapped[int] = mapped_column(primary_key=True)
    goal: Mapped[str] = mapped_column(Text)
    agent: Mapped[str] = mapped_column(String(40), index=True)
    status: Mapped[str] = mapped_column(String(20), default="queued", index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=2)
    timeout_s: Mapped[int] = mapped_column(Integer, default=45)
    qa: Mapped[bool] = mapped_column(Boolean, default=True)
    repair_rounds: Mapped[int] = mapped_column(Integer, default=1)
    repairs_used: Mapped[int] = mapped_column(Integer, default=0)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    steps: Mapped[list] = mapped_column(JSON, default=list)
    result: Mapped[str] = mapped_column(Text, default="")
    error: Mapped[str] = mapped_column(Text, default="")
    review: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    pending_approvals: Mapped[list] = mapped_column(JSON, default=list)
    log: Mapped[list] = mapped_column(JSON, default=list)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    # 3.1: navngiven agent (faste instruktioner) og styring undervejs
    custom_agent_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    guidance: Mapped[list] = mapped_column(JSON, default=list)          # [{"at","text"}] – nye instrukser fra brugeren
    guidance_applied: Mapped[int] = mapped_column(Integer, default=0)   # hvor mange af dem agenten har fået


class AgentSetting(Owned, Base, TimestampMixin):
    """Brugerens egne grænser pr. agent (agent-registret). Mangler en række, gælder standarden fra definitions.py."""
    __tablename__ = "agent_settings"
    __table_args__ = (UniqueConstraint("user_id", "agent", name="uq_agent_setting_user_agent"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    agent: Mapped[str] = mapped_column(String(40))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    max_steps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timeout_s: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_attempts: Mapped[int | None] = mapped_column(Integer, nullable=True)
    qa: Mapped[bool] = mapped_column(Boolean, default=True)


class DocumentChunk(Owned, Base):
    """Dokumenttekst i stykker. Gør søgning mulig uden vektordatabase (skyen) og resumé uden originalfilen."""
    __tablename__ = "document_chunks"
    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    idx: Mapped[int] = mapped_column(Integer)
    content: Mapped[str] = mapped_column(Text)


class SyncDoc(Owned, Base):
    """Appens data pr. samling (opgaver, samtaler …) til synkronisering mellem enheder. rev tælles op ved hver
    skrivning; en skrivning med forældet rev afvises (409), så klienten fletter og prøver igen."""
    __tablename__ = "sync_docs"
    __table_args__ = (UniqueConstraint("user_id", "collection", name="uq_sync_user_collection"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    collection: Mapped[str] = mapped_column(String(40))
    rev: Mapped[int] = mapped_column(Integer, default=0)
    data: Mapped[list] = mapped_column(JSON, default=list)
    bytes: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ChatTurn(Owned, Base, TimestampMixin):
    """Én chatbesked og dens svar på serveren (server først): gemmes med request-id, FØR modellen kaldes, og opdateres
    mens svaret skrives. Samme request-id to gange giver samme række (idempotens). Afbrudte svar kan genoptages fra
    en anden enhed. Selve modelkaldet går stadig gennem chat-gatewayen (api/)."""
    __tablename__ = "chat_turns"
    __table_args__ = (UniqueConstraint("user_id", "request_id", name="uq_chat_turn_request"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    request_id: Mapped[str] = mapped_column(String(64))
    conv_id: Mapped[str] = mapped_column(String(64), index=True)
    user_text: Mapped[str] = mapped_column(Text, default="")
    answer: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")    # pending / streaming / done / error / stopped
    model: Mapped[str] = mapped_column(String(120), default="")
    error: Mapped[str] = mapped_column(String(300), default="")
    device: Mapped[str] = mapped_column(String(64), default="")


class PushSubscription(Owned, Base):
    """En enheds abonnement på notifikationer (Web Push). Endpoint er unikt for enheden/browseren."""
    __tablename__ = "push_subscriptions"
    id: Mapped[int] = mapped_column(primary_key=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    device: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------- 3.1: Navngivne agenter ----------
class CustomAgent(Owned, Base, TimestampMixin):
    """Brugerens egne agenter: en indbygget agent + faste instruktioner + tilstand (Billigst/Balanceret/Mest kapabel)."""
    __tablename__ = "custom_agents"
    __table_args__ = (UniqueConstraint("user_id", "name", name="uq_custom_agent_user_name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    base_agent: Mapped[str] = mapped_column(String(40))
    instructions: Mapped[str] = mapped_column(Text, default="")
    mode: Mapped[str] = mapped_column(String(20), default="")     # "" = brug brugerens standard
    icon: Mapped[str] = mapped_column(String(16), default="")
    # 3.10 agent-firma: rolle, mål, leder (anden agent), månedsbudget (0 = intet loft) og fast tjek-ind (cron)
    role: Mapped[str] = mapped_column(String(80), default="", server_default="")
    goal: Mapped[str] = mapped_column(Text, default="", server_default="")
    reports_to: Mapped[int | None] = mapped_column(Integer, nullable=True)
    budget_dkk: Mapped[float] = mapped_column(Float, default=0.0, server_default="0")
    heartbeat: Mapped[str] = mapped_column(String(60), default="", server_default="")
    # 4.4 agent-virksomhed: afdeling (katalog-nøgle), autonomi (suggest/assist/auto) og om agenten selv vågner af signaler
    department: Mapped[str] = mapped_column(String(40), default="", server_default="")
    autonomy: Mapped[str] = mapped_column(String(12), default="assist", server_default="assist")
    proactive: Mapped[bool] = mapped_column(Boolean, default=True, server_default=sa_true())


# ---------- 3.2: Computerstyring (Jarvis til Mac m.fl.) ----------
class Device(Owned, Base, TimestampMixin):
    """En af brugerens computere med Jarvis-hjælperen. Token gemmes kun som SHA-256 (som adgangskoder)."""
    __tablename__ = "devices"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), default="")
    platform: Mapped[str] = mapped_column(String(20), default="mac")
    status: Mapped[str] = mapped_column(String(20), default="pairing")      # pairing / active / revoked
    pair_code_hash: Mapped[str] = mapped_column(String(64), default="", index=True)
    pair_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    token_hash: Mapped[str] = mapped_column(String(64), default="", index=True)
    capabilities: Mapped[list] = mapped_column(JSON, default=list)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    version: Mapped[str] = mapped_column(String(20), default="")
    # 2.0 netværksbro: indstillinger fra appen (fx scan_minutes) og hvad broen sidst meldte om sit netværk
    settings: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    network: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    last_scan_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_scan_error: Mapped[str] = mapped_column(String(300), default="", server_default="")


class NetworkDevice(Owned, Base, TimestampMixin):
    """En enhed, som en netværksbro har fundet på sit netværk (TV, højttaler, printer, HA-lys …).
    Identitet = (bro, stable_id) – aldrig IP-adressen alene, da den kan skifte."""
    __tablename__ = "network_devices"
    __table_args__ = (UniqueConstraint("bridge_id", "stable_id", name="uq_network_device_bridge_stable"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    bridge_id: Mapped[int] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), index=True)
    stable_id: Mapped[str] = mapped_column(String(140))
    name: Mapped[str] = mapped_column(String(80), default="", server_default="")            # dit eget navn ("" = fundet navn)
    discovered_name: Mapped[str] = mapped_column(String(80), default="", server_default="")
    ip: Mapped[str] = mapped_column(String(45), default="", server_default="")
    mac: Mapped[str] = mapped_column(String(17), default="", server_default="")
    hostname: Mapped[str] = mapped_column(String(120), default="", server_default="")
    manufacturer: Mapped[str] = mapped_column(String(80), default="", server_default="")
    model: Mapped[str] = mapped_column(String(80), default="", server_default="")
    category: Mapped[str] = mapped_column(String(20), default="other", server_default="other", index=True)
    os: Mapped[str] = mapped_column(String(20), default="", server_default="")
    protocols: Mapped[list] = mapped_column(JSON, default=list)
    capabilities: Mapped[list] = mapped_column(JSON, default=list)
    services: Mapped[list] = mapped_column(JSON, default=list)
    state: Mapped[str] = mapped_column(String(60), default="", server_default="")
    confidence: Mapped[float] = mapped_column(Float, default=0.0, server_default="0")
    online: Mapped[bool] = mapped_column(Boolean, default=True, server_default=sa_true(), index=True)
    permission_level: Mapped[int] = mapped_column(Integer, default=3, server_default="3")
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class DeviceAction(Owned, Base):
    """Én handling på en computer: i kø → kører → færdig/fejlet/udløbet. Alt logges, intet slettes før 7 dage."""
    __tablename__ = "device_actions"
    id: Mapped[int] = mapped_column(primary_key=True)
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), index=True)
    action: Mapped[str] = mapped_column(String(40))
    args: Mapped[dict] = mapped_column(JSON, default=dict)
    risk: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="queued", index=True)
    requested_by: Mapped[str] = mapped_column(String(40), default="user")
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    error: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 2.0: kommandoer til enheder på netværket (bruges også som "NetworkCommand")
    network_device_id: Mapped[int | None] = mapped_column(ForeignKey("network_devices.id", ondelete="SET NULL"), nullable=True,
                                                          index=True)
    level: Mapped[int] = mapped_column(Integer, default=0, server_default="0")              # tilladelsesniveau 1–5
    approval: Mapped[str] = mapped_column(String(12), default="", server_default="")         # "" / pending / approved / rejected
    idempotency_key: Mapped[str] = mapped_column(String(64), default="", server_default="", index=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Universel styring: pause/stop fra appen og de skridt, computeren har meldt
    control: Mapped[str] = mapped_column(String(10), default="", server_default="")          # "" / pause / stop
    progress: Mapped[list] = mapped_column(JSON, default=list, server_default="[]")          # [{at, text}] – de seneste 60


# ---------- Universel styring: levende skærm og fjernstyring (app/services/remote.py) ----------
class RemoteSession(Owned, Base):
    """En fjernsession til én computer. Alle brugerens enheder kan se med; én ad gangen styrer."""
    __tablename__ = "remote_sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    device_id: Mapped[int] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(10), default="open", index=True)              # open / paused / closed
    controller: Mapped[str] = mapped_column(String(40), default="", server_default="")       # den enhed, der styrer
    controller_name: Mapped[str] = mapped_column(String(60), default="", server_default="")
    quality: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")           # {w, fps}
    reason: Mapped[str] = mapped_column(String(200), default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    device_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class RemoteViewer(Owned, Base):
    __tablename__ = "remote_viewers"
    __table_args__ = (UniqueConstraint("session_id", "client", name="uq_remote_viewer"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("remote_sessions.id", ondelete="CASCADE"), index=True)
    client: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(60), default="")
    instance: Mapped[str] = mapped_column(String(20), default="")                            # hvilken server-instans seeren hænger på
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RemoteFrame(Owned, Base):
    """Kun det SENESTE billede pr. session. UNLOGGED: skrives aldrig i Postgres' log eller backup."""
    __tablename__ = "remote_frames"
    __table_args__ = {"prefixes": ["UNLOGGED"]}
    session_id: Mapped[int] = mapped_column(ForeignKey("remote_sessions.id", ondelete="CASCADE"), primary_key=True)
    n: Mapped[int] = mapped_column(BigInteger, default=0)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RemoteInput(Owned, Base):
    """Mus og tastatur på vej til computeren (slettes, når de er hentet). UNLOGGED som billederne."""
    __tablename__ = "remote_inputs"
    __table_args__ = {"prefixes": ["UNLOGGED"]}
    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("remote_sessions.id", ondelete="CASCADE"), index=True)
    events: Mapped[list] = mapped_column(JSON, default=list)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------- Fjernsyn som skærm: parring med kode + postkasse mellem fjernsyn og telefon ----------
class TvLink(Base):
    """Et fjernsyn (eller en computer ved fjernsynet), der viser appen. Uden ejer, indtil telefonen har sagt ja til koden.
    Kode og hemmelighed gemmes kun som SHA-256. session_id er fjernsynets eget login, som kan trækkes tilbage."""
    __tablename__ = "tv_links"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True)
    status: Mapped[str] = mapped_column(String(10), default="pending", index=True)           # pending / linked / closed
    code_hash: Mapped[str] = mapped_column(String(64), default="", index=True)
    secret_hash: Mapped[str] = mapped_column(String(64), default="")
    name: Mapped[str] = mapped_column(String(60), default="")
    phone: Mapped[str] = mapped_column(String(60), default="", server_default="")            # enheden, der sagde ja
    session_id: Mapped[str] = mapped_column(String(64), default="", server_default="")
    ip: Mapped[str] = mapped_column(String(64), default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))                    # kodens udløb
    linked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class TvMsg(Base):
    """Post mellem fjernsyn og telefon (slettes, når den er hentet). UNLOGGED: aldrig i Postgres' log eller backup."""
    __tablename__ = "tv_msgs"
    __table_args__ = {"prefixes": ["UNLOGGED"]}
    id: Mapped[int] = mapped_column(primary_key=True)
    link_id: Mapped[int] = mapped_column(ForeignKey("tv_links.id", ondelete="CASCADE"), index=True)
    dest: Mapped[str] = mapped_column(String(4))                                              # tv / ctl
    body: Mapped[dict] = mapped_column(JSON, default=dict)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------- 3.3: Personlig mail (IMAP/SMTP med app-adgangskode) ----------
class MailAccount(Owned, Base, TimestampMixin):
    """Brugerens egen mailkonto. Adgangskoden er krypteret (Fernet) og sendes aldrig tilbage til appen eller AI'en."""
    __tablename__ = "mail_accounts"
    __table_args__ = (UniqueConstraint("user_id", name="uq_mail_account_user"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(200))
    provider: Mapped[str] = mapped_column(String(30), default="custom")
    imap_host: Mapped[str] = mapped_column(String(200))
    imap_port: Mapped[int] = mapped_column(Integer, default=993)
    smtp_host: Mapped[str] = mapped_column(String(200))
    smtp_port: Mapped[int] = mapped_column(Integer, default=587)
    username: Mapped[str] = mapped_column(String(200))
    password_cipher: Mapped[str] = mapped_column(Text)
    display_name: Mapped[str] = mapped_column(String(120), default="")


# ---------- 6.0: JARVIS Intelligence Engine (vidensbase + vidensgraf) ----------
class IntelReport(Owned, Base, TimestampMixin):
    """En research-rapport. source_ids peger på IntelDocument-rækker (vidensbasen), i rapportens kilderækkefølge."""
    __tablename__ = "intel_reports"
    id: Mapped[int] = mapped_column(primary_key=True)
    query: Mapped[str] = mapped_column(Text)
    depth: Mapped[str] = mapped_column(String(20), default="standard")
    categories: Mapped[list] = mapped_column(JSON, default=list)
    report: Mapped[str] = mapped_column(Text, default="")
    claims: Mapped[list] = mapped_column(JSON, default=list)
    source_ids: Mapped[list] = mapped_column(JSON, default=list)
    stats: Mapped[dict] = mapped_column(JSON, default=dict)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)


class IntelDocument(Owned, Base, TimestampMixin):
    """Én kilde i vidensbasen. Samme kilde (DOI/URL) gemmes kun én gang pr. bruger og opdateres ved nye fund."""
    __tablename__ = "intel_documents"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_intel_doc_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(64))
    url: Mapped[str] = mapped_column(Text, default="")
    title: Mapped[str] = mapped_column(Text, default="")
    provider: Mapped[str] = mapped_column(String(40), default="")
    source_name: Mapped[str] = mapped_column(String(300), default="")
    category: Mapped[str] = mapped_column(String(20), default="web", index=True)
    kind: Mapped[str] = mapped_column(String(40), default="page")
    published: Mapped[str] = mapped_column(String(40), default="")
    retrieved_at: Mapped[str] = mapped_column(String(40), default="")
    snippet: Mapped[str] = mapped_column(Text, default="")
    content: Mapped[str] = mapped_column(Text, default="")
    verification: Mapped[str] = mapped_column(String(20), default="single")
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)
    seen_count: Mapped[int] = mapped_column(Integer, default=1)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)


class IntelEntity(Owned, Base):
    __tablename__ = "intel_entities"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_intel_entity_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(260))
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(20), default="concept")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class IntelEdge(Owned, Base):
    """Relation i vidensgrafen. confirmed=False betyder udledt (fx af AI) – vises altid som udledt."""
    __tablename__ = "intel_edges"
    __table_args__ = (UniqueConstraint("user_id", "src_id", "dst_id", "relation", name="uq_intel_edge"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    src_id: Mapped[int] = mapped_column(ForeignKey("intel_entities.id", ondelete="CASCADE"), index=True)
    dst_id: Mapped[int] = mapped_column(ForeignKey("intel_entities.id", ondelete="CASCADE"), index=True)
    relation: Mapped[str] = mapped_column(String(60))
    confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    evidence: Mapped[list] = mapped_column(JSON, default=list)        # IntelDocument-id'er
    report_id: Mapped[int | None] = mapped_column(ForeignKey("intel_reports.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------- Universal Engineering Intelligence (docs/ENGINEERING.md) ----------
class EngObject(Owned, Base, TimestampMixin):
    """Et produkt, en maskine eller en bygningsdel, som Jarvis kender. Samme mærke + model samles i én række (key)."""
    __tablename__ = "eng_objects"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_eng_object_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(200))                     # "BOSCH|WAU28S90" eller "u:<tilfældig>", når modellen ikke er kendt
    name: Mapped[str] = mapped_column(String(250))
    object_type: Mapped[str] = mapped_column(String(120), default="")
    manufacturer: Mapped[str] = mapped_column(String(80), default="", index=True)
    model: Mapped[str] = mapped_column(String(80), default="")
    domain: Mapped[str] = mapped_column(String(20), default="general", index=True)
    id_status: Mapped[str] = mapped_column(String(20), default="uncertain")
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    summary: Mapped[str] = mapped_column(Text, default="")
    system: Mapped[dict] = mapped_column(JSON, default=dict)          # forklaring, forbindelser og virkninger (AI – vises som sådan)
    doc_ids: Mapped[list] = mapped_column(JSON, default=list)         # IntelDocument-id'er
    researched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    owned: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")          # din egen: placering, købsdato, garanti (engineering/care.py)


class EngService(Owned, Base, TimestampMixin):
    """En vedligeholdelsesopgave med interval."""
    __tablename__ = "eng_service"
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int] = mapped_column(ForeignKey("eng_objects.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    interval_days: Mapped[int] = mapped_column(Integer)
    last_done: Mapped[str] = mapped_column(String(10), default="")
    next_due: Mapped[str] = mapped_column(String(10), index=True)
    how: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="user")   # hvor intervallet kommer fra (knowledge.STATUS)
    evidence: Mapped[list] = mapped_column(JSON, default=list)
    professional: Mapped[bool] = mapped_column(Boolean, default=False)


class EngLog(Owned, Base):
    """Logbogen: service, reparationer, lydmålinger, aflæsninger og noter."""
    __tablename__ = "eng_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int] = mapped_column(ForeignKey("eng_objects.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10), default="note")
    day: Mapped[str] = mapped_column(String(10))
    text: Mapped[str] = mapped_column(Text, default="")
    cost: Mapped[float | None] = mapped_column(Float, nullable=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class EngComponent(Owned, Base, TimestampMixin):
    __tablename__ = "eng_components"
    __table_args__ = (UniqueConstraint("object_id", "key", name="uq_eng_component_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int] = mapped_column(ForeignKey("eng_objects.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(100), index=True)
    name: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(40), default="")
    seen: Mapped[bool] = mapped_column(Boolean, default=False)        # set på et af brugerens billeder


class EngKnowledge(Owned, Base, TimestampMixin):
    """Én oplysning med beviser, status og version. En erstattet oplysning slettes ikke: status bliver "outdated", og superseded_by peger på den nye."""
    __tablename__ = "eng_knowledge"
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int] = mapped_column(ForeignKey("eng_objects.id", ondelete="CASCADE"), index=True)
    component_id: Mapped[int | None] = mapped_column(ForeignKey("eng_components.id", ondelete="CASCADE"), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(20), index=True)
    name: Mapped[str] = mapped_column(String(100), default="")
    text: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="hypothesis", index=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.25)
    evidence: Mapped[list] = mapped_column(JSON, default=list)
    version: Mapped[int] = mapped_column(Integer, default=1)
    superseded_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    conflicts_with: Mapped[int | None] = mapped_column(Integer, nullable=True)
    embedding: Mapped[list | None] = mapped_column(JSON, nullable=True)
    embed_model: Mapped[str] = mapped_column(String(60), default="")


class EngInvestigation(Owned, Base, TimestampMixin):
    """En undersøgelse. state holder hele forløbet, så den kan genoptages og åbnes på alle enheder."""
    __tablename__ = "eng_investigations"
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int | None] = mapped_column(ForeignKey("eng_objects.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(250), default="Ny undersøgelse")
    question: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="queued", index=True)
    state: Mapped[dict] = mapped_column(JSON, default=dict)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    runs: Mapped[int] = mapped_column(Integer, default=0)


class EngFile(Owned, Base):
    """Billeder og tekniske filer. Ligger i databasen, fordi serveren ikke har et vedvarende filsystem. Loft pr. bruger i store.py."""
    __tablename__ = "eng_files"
    id: Mapped[int] = mapped_column(primary_key=True)
    investigation_id: Mapped[int] = mapped_column(ForeignKey("eng_investigations.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))                     # image | cad | document
    name: Mapped[str] = mapped_column(String(160), default="")
    size: Mapped[int] = mapped_column(Integer, default=0)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    thumb: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    info: Mapped[dict] = mapped_column(JSON, default=dict)            # CAD-analyse eller udtrukket tekst
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class EngDiagnosis(Owned, Base, TimestampMixin):
    __tablename__ = "eng_diagnoses"
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int] = mapped_column(ForeignKey("eng_objects.id", ondelete="CASCADE"), index=True)
    investigation_id: Mapped[int | None] = mapped_column(ForeignKey("eng_investigations.id", ondelete="SET NULL"), nullable=True, index=True)
    symptom: Mapped[str] = mapped_column(Text)
    result: Mapped[dict] = mapped_column(JSON, default=dict)
    plan: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    outcome: Mapped[str] = mapped_column(String(20), default="open")   # open | confirmed | solved | not_solved
    cause: Mapped[str] = mapped_column(String(160), default="")
    note: Mapped[str] = mapped_column(Text, default="")


# ---------- Zero-cost infrastructure (docs/ZERO_COST_INFRASTRUCTURE_IMPLEMENTATION.md) ----------
class InfraTask(Owned, Base, TimestampMixin):
    """En opgave i den fælles infrastruktur-kørsel (computer, telefon, Google, sociale medier, medier, cloud).
    Overlever genstart: tilstand, checkpoint og hvert forsøg (history = TaskExecution) gemmes her.
    Tilstande: app/infra/runtime.py. Samme idempotensnøgle for samme bruger → samme opgave (aldrig to kørsler)."""
    __tablename__ = "infra_tasks"
    __table_args__ = (UniqueConstraint("user_id", "idempotency_key", name="uq_infra_task_idem"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(60), index=True)
    worker: Mapped[str] = mapped_column(String(20), index=True)
    title: Mapped[str] = mapped_column(String(200), default="")
    status: Mapped[str] = mapped_column(String(20), default="queued", index=True)
    risk: Mapped[int] = mapped_column(Integer, default=0)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    result: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    error: Mapped[str] = mapped_column(Text, default="")
    error_kind: Mapped[str] = mapped_column(String(20), default="")
    idempotency_key: Mapped[str] = mapped_column(String(80))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3)
    run_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    checkpoint: Mapped[dict] = mapped_column(JSON, default=dict)
    history: Mapped[list] = mapped_column(JSON, default=list)
    approval_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    approved: Mapped[bool] = mapped_column(Boolean, default=False)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    locked_by: Mapped[str] = mapped_column(String(80), default="")
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class GoogleProperty(Owned, Base, TimestampMixin):
    """Et website/en virksomhedsprofil med egne Google-data (Search Console-egenskab og GA4-egenskab). Flere pr. bruger."""
    __tablename__ = "google_properties"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    site_url: Mapped[str] = mapped_column(String(300), default="")          # fx "sc-domain:successcleaning.dk" eller "https://…/"
    ga4_property: Mapped[str] = mapped_column(String(40), default="")       # fx "properties/123456789"
    gsc_conn_id: Mapped[str] = mapped_column(String(40), default="")        # forbindelse i app/services/connect (krypteret token)
    ga4_conn_id: Mapped[str] = mapped_column(String(40), default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    snapshot: Mapped[dict] = mapped_column(JSON, default=dict)              # seneste rigtige data (aldrig opdigtet)
    recommendations: Mapped[list] = mapped_column(JSON, default=list)       # [{id, text, status, created, implemented_at, baseline}]


class SocialPost(Owned, Base, TimestampMixin):
    """Et opslag til en eller flere platforme. Kladde → afventer godkendelse → planlagt → udgivet / fejlet."""
    __tablename__ = "social_posts"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    platforms: Mapped[list] = mapped_column(JSON, default=list)
    variants: Mapped[dict] = mapped_column(JSON, default=dict)              # {platform: {"text", "hashtags", "title"}}
    media: Mapped[list] = mapped_column(JSON, default=list)                 # [{"asset_id" | "url", "kind"}]
    status: Mapped[str] = mapped_column(String(24), default="draft", index=True)
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    profile: Mapped[str] = mapped_column(String(120), default="")           # firma/profil (fx "Success Cleaning")
    # SUCCESS MARKETING: sat → opslaget udgives KUN via virksomhedens egen konto (mk_accounts), aldrig brugerens fælles
    mk_business_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)


class SocialPublication(Owned, Base, TimestampMixin):
    """Ét forsøg på at udgive ét opslag på én platform. Unik pr. (opslag, platform) → aldrig dobbelt udgivelse."""
    __tablename__ = "social_publications"
    __table_args__ = (UniqueConstraint("post_id", "platform", name="uq_social_pub_post_platform"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("social_posts.id", ondelete="CASCADE"), index=True)
    platform: Mapped[str] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(20), default="pending")      # pending/publishing/published/failed/uncertain
    external_id: Mapped[str] = mapped_column(String(200), default="")
    url: Mapped[str] = mapped_column(String(500), default="")
    error: Mapped[str] = mapped_column(Text, default="")
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)


class MediaProject(Owned, Base, TimestampMixin):
    """Et medieprojekt (video, billede, lyd): manuskript, scener, aktiver og renderingens metadata."""
    __tablename__ = "media_projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200), default="")
    kind: Mapped[str] = mapped_column(String(20), default="video")
    aspect: Mapped[str] = mapped_column(String(8), default="9:16")
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)  # draft/rendering/done/failed
    spec: Mapped[dict] = mapped_column(JSON, default=dict)                  # {"script", "scenes": [...], "voice", "subtitles"}
    assets: Mapped[list] = mapped_column(JSON, default=list)                # [{"id","kind","path","bytes","meta"}]
    output: Mapped[dict] = mapped_column(JSON, default=dict)                # {"path","width","height","seconds","bytes","engine"}


# SUCCESS MARKETING's tabeller ligger i deres eget modul, men hører til samme metadata (Alembic og create_all skal se dem)
from app.marketing import models as _marketing_models  # noqa: E402,F401


# ---------------- Fælles projekter ----------------
# Disse tabeller er med vilje IKKE Owned: flere brugere deler dem. Adgangen afgøres derfor ét sted, i
# app/services/sharing.py (role_in / file_for) – alle ruter skal gå gennem de to funktioner.
class SharedProject(Base):
    """Et projekt, som ejeren har delt med andre. seq tælles op ved hver ændring, så enhederne kan hente "alt nyt siden"."""
    __tablename__ = "shared_projects"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    seq: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SharedMember(Base):
    """En deltager. status "invited", til personen selv har sagt ja. user_id er tom, til mailen har en konto."""
    __tablename__ = "shared_members"
    __table_args__ = (UniqueConstraint("project_id", "email", name="uq_shared_member"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("shared_projects.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(255), index=True)
    role: Mapped[str] = mapped_column(String(10), default="editor")       # editor / viewer
    status: Mapped[str] = mapped_column(String(10), default="invited")    # invited / active
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SharedItem(Base):
    """Én ting i projektet: tegning, 3D-model, beregning, dokument, fil, opgave, samtale eller projektets oplysninger.
    Slettede rækker beholdes uden indhold, så de andre enheder får besked."""
    __tablename__ = "shared_items"
    __table_args__ = (UniqueConstraint("project_id", "kind", "item_id", name="uq_shared_item"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("shared_projects.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    item_id: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(200), default="")
    data: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    size: Mapped[int] = mapped_column(Integer, default=0)
    rev: Mapped[int] = mapped_column(Integer, default=0)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ProjectFile(Base):
    """Den originale fil (PDF, DXF, STL, billede …). Uden project_id kan kun den, der lagde den op, hente den."""
    __tablename__ = "project_files"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("shared_projects.id", ondelete="SET NULL"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    size: Mapped[int] = mapped_column(Integer)
    parts: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ProjectFilePart(Base):
    __tablename__ = "project_file_parts"
    file_id: Mapped[str] = mapped_column(ForeignKey("project_files.id", ondelete="CASCADE"), primary_key=True)
    n: Mapped[int] = mapped_column(Integer, primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary)


class UserContact(Base):
    """To brugere, der er forbundet med hinanden. user_id spurgte; other_id er tom, til mailen har en konto.
    status: invited / active / declined (et nej vises aldrig for den, der spurgte)."""
    __tablename__ = "user_contacts"
    __table_args__ = (UniqueConstraint("user_id", "email", name="uq_user_contact"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    other_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(255), index=True)
    status: Mapped[str] = mapped_column(String(10), default="invited")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------- JARVIS 4.0: personlig intelligens (app/personal) ----------
class Recommendation(Owned, Base, TimestampMixin):
    """Noget, Jarvis har fundet, med begrundelse og kilder. Samme nøgle = samme sag; fingerprint skifter, når sagen ændrer sig."""
    __tablename__ = "recommendations"
    __table_args__ = (UniqueConstraint("user_id", "key", name="uq_recommendation_user_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(180))
    kind: Mapped[str] = mapped_column(String(40))
    source: Mapped[str] = mapped_column(String(20))                       # mail / kalender / app / agenter / faerdigheder
    priority: Mapped[str] = mapped_column(String(10), default="low")      # urgent / important / low
    status: Mapped[str] = mapped_column(String(12), default="open", index=True)  # open/snoozed/accepted/rejected/done/resolved
    fingerprint: Mapped[str] = mapped_column(String(24), default="")
    data: Mapped[dict] = mapped_column(JSON, default=dict)                # titel, fund, hvorfor, forslag, gevinst, kilder, handling
    snooze_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_seen: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    job_id: Mapped[int | None] = mapped_column(ForeignKey("jobs.id", ondelete="SET NULL"), nullable=True)


class AssistantSkill(Owned, Base, TimestampMixin):
    """En lært fremgangsmåde. Selve indholdet ligger i versionerne (app/personal/skills.py har reglerne)."""
    __tablename__ = "assistant_skills"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(12), default="draft", index=True)  # draft / tested / active / paused
    version: Mapped[int] = mapped_column(Integer, default=1)
    auto: Mapped[bool] = mapped_column(Boolean, default=False)            # kør selv, når hændelsen sker (kun ufarlige værktøjer)
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AssistantSkillVersion(Owned, Base):
    __tablename__ = "assistant_skill_versions"
    __table_args__ = (UniqueConstraint("skill_id", "version", name="uq_skill_version"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    skill_id: Mapped[int] = mapped_column(ForeignKey("assistant_skills.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    definition: Mapped[dict] = mapped_column(JSON, default=dict)
    note: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SkillExecution(Owned, Base):
    """Én kørsel. (skill_id, event_key) er unik, så den samme mail aldrig starter en færdighed to gange."""
    __tablename__ = "skill_executions"
    __table_args__ = (UniqueConstraint("skill_id", "event_key", name="uq_skill_event"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    skill_id: Mapped[int] = mapped_column(ForeignKey("assistant_skills.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    job_id: Mapped[int | None] = mapped_column(ForeignKey("jobs.id", ondelete="SET NULL"), nullable=True)
    event_key: Mapped[str | None] = mapped_column(String(200), nullable=True)
    event: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    test: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(12), default="running", index=True)  # offered / running / ok / failed / skipped
    reasons: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
