"""Tabellerne til SUCCESS MARKETING (migration 0020). Alt undtagen selve virksomheden er `BusinessOwned`."""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.models import Base, TimestampMixin
from app.db.tenant import Owned
from app.marketing.scope import BusinessOwned

TS = DateTime(timezone=True)


class MkBusiness(Owned, Base, TimestampMixin):
    """En virksomhed, bureauet arbejder for. Profil, brand, rammer og godkendelsespolitik."""
    __tablename__ = "mk_businesses"
    __table_args__ = (UniqueConstraint("user_id", "name", name="uq_mk_business_user_name"),)
    __mapper_args__ = {"eager_defaults": True}
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    aliases: Mapped[list] = mapped_column(JSON, default=list)               # andre navne, brugeren siger
    cvr: Mapped[str] = mapped_column(String(12), default="")
    website: Mapped[str] = mapped_column(String(300), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    logo_url: Mapped[str] = mapped_column(String(500), default="")
    colors: Mapped[list] = mapped_column(JSON, default=list)
    design_manual: Mapped[str] = mapped_column(Text, default="")
    tone: Mapped[str] = mapped_column(Text, default="")
    products: Mapped[list] = mapped_column(JSON, default=list)
    services: Mapped[list] = mapped_column(JSON, default=list)
    audiences: Mapped[list] = mapped_column(JSON, default=list)
    geography: Mapped[str] = mapped_column(String(300), default="")
    strategy: Mapped[str] = mapped_column(Text, default="")
    monthly_budget_dkk: Mapped[float] = mapped_column(Float, default=0.0)   # samlet marketingbudget (til overblik)
    ad_daily_limit_dkk: Mapped[float] = mapped_column(Float, default=0.0)   # hårdt loft: 0 = ingen annoncer må starte
    ad_monthly_limit_dkk: Mapped[float] = mapped_column(Float, default=0.0)
    level: Mapped[int] = mapped_column(Integer, default=1)                  # autonominiveau 1-3
    policy: Mapped[dict] = mapped_column(JSON, default=dict)                # se marketing/policy.py
    schedule: Mapped[dict] = mapped_column(JSON, default=dict)              # {tid: "HH:MM" | ""}
    google_property_id: Mapped[int | None] = mapped_column(ForeignKey("google_properties.id", ondelete="SET NULL"), nullable=True)
    stopped: Mapped[bool] = mapped_column(Boolean, default=False)           # nødstop for virksomheden
    archived: Mapped[bool] = mapped_column(Boolean, default=False)


class MkAccount(BusinessOwned, Base, TimestampMixin):
    """En ekstern konto (side, profil, annoncekonto), der tilhører én virksomhed. Tokenet er krypteret."""
    __tablename__ = "mk_accounts"
    __table_args__ = (UniqueConstraint("business_id", "platform", name="uq_mk_account_platform"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    platform: Mapped[str] = mapped_column(String(30))
    name: Mapped[str] = mapped_column(String(160), default="")
    fields: Mapped[dict] = mapped_column(JSON, default=dict)
    ciphertext: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="untested")     # untested/ok/error
    error: Mapped[str] = mapped_column(Text, default="")
    checked_at: Mapped[datetime | None] = mapped_column(TS, nullable=True)


class MkCampaign(BusinessOwned, Base, TimestampMixin):
    __tablename__ = "mk_campaigns"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    goal: Mapped[str] = mapped_column(Text, default="")
    audience: Mapped[str] = mapped_column(Text, default="")
    geography: Mapped[str] = mapped_column(String(300), default="")
    budget_dkk: Mapped[float] = mapped_column(Float, default=0.0)
    start_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    channels: Mapped[list] = mapped_column(JSON, default=list)
    kpis: Mapped[list] = mapped_column(JSON, default=list)                  # [{"key","target"}]
    agents: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)
    phase: Mapped[str] = mapped_column(String(20), default="")
    phases: Mapped[dict] = mapped_column(JSON, default=dict)                # {fase: {"status","at","note","job_id"}}
    plan_job_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    result: Mapped[str] = mapped_column(Text, default="")


class MkTask(BusinessOwned, Base, TimestampMixin):
    """Binder en JARVIS-opgave (jobs) til én virksomhed. Sættes af serveren og kan ikke ændres af en agent (SM-2)."""
    __tablename__ = "mk_tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"), unique=True)
    parent_job_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mk_campaigns.id", ondelete="SET NULL"), nullable=True, index=True)
    agent: Mapped[str] = mapped_column(String(40), index=True)
    title: Mapped[str] = mapped_column(String(300), default="")


class MkContent(BusinessOwned, Base, TimestampMixin):
    """Et stykke indhold: opslag, artikel, landingsside, annoncetekst, billed- eller videobrief."""
    __tablename__ = "mk_content"
    id: Mapped[int] = mapped_column(primary_key=True)
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mk_campaigns.id", ondelete="SET NULL"), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(30))
    platform: Mapped[str] = mapped_column(String(30), default="")
    title: Mapped[str] = mapped_column(String(300), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    hashtags: Mapped[list] = mapped_column(JSON, default=list)
    media: Mapped[list] = mapped_column(JSON, default=list)                 # [{"asset_id"}] eller [{"kind","url"}]
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)
    review: Mapped[dict] = mapped_column(JSON, default=dict)                # {"ok","notes","by","version"}
    version: Mapped[int] = mapped_column(Integer, default=1)
    history: Mapped[list] = mapped_column(JSON, default=list)               # tidligere versioner
    from_web: Mapped[bool] = mapped_column(Boolean, default=False)          # lavet ud fra ubetroet materiale
    agent: Mapped[str] = mapped_column(String(40), default="")
    scheduled_at: Mapped[datetime | None] = mapped_column(TS, nullable=True, index=True)
    social_post_id: Mapped[int | None] = mapped_column(ForeignKey("social_posts.id", ondelete="SET NULL"), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(TS, nullable=True)
    url: Mapped[str] = mapped_column(String(500), default="")
    error: Mapped[str] = mapped_column(Text, default="")
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)


class MkAsset(BusinessOwned, Base, TimestampMixin):
    """Mediebiblioteket: billeder, video, logoer og filer med oprindelse, version og godkendelse."""
    __tablename__ = "mk_assets"
    id: Mapped[int] = mapped_column(primary_key=True)
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mk_campaigns.id", ondelete="SET NULL"), nullable=True, index=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("mk_assets.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(200), default="")
    kind: Mapped[str] = mapped_column(String(20), default="image")          # image/video/logo/document/brief
    mime: Mapped[str] = mapped_column(String(80), default="")
    url: Mapped[str] = mapped_column(String(1000), default="")
    data: Mapped[str] = mapped_column(Text, default="")                     # små billeder som data-URL (gemt i databasen)
    media_project_id: Mapped[int | None] = mapped_column(ForeignKey("media_projects.id", ondelete="SET NULL"), nullable=True)
    model: Mapped[str] = mapped_column(String(120), default="")
    prompt: Mapped[str] = mapped_column(Text, default="")
    aspect: Mapped[str] = mapped_column(String(10), default="1:1")
    version: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)   # requested/draft/approved/rejected
    agent: Mapped[str] = mapped_column(String(40), default="")


class MkCompany(BusinessOwned, Base, TimestampMixin):
    """CRM: en virksomhed (kunde eller mulig kunde)."""
    __tablename__ = "mk_companies"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    cvr: Mapped[str] = mapped_column(String(12), default="", index=True)
    industry: Mapped[str] = mapped_column(String(200), default="")
    city: Mapped[str] = mapped_column(String(120), default="")
    address: Mapped[str] = mapped_column(String(300), default="")
    website: Mapped[str] = mapped_column(String(300), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    employees: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ad_protected: Mapped[bool | None] = mapped_column(Boolean, nullable=True)      # reklamebeskyttet i CVR (None = ukendt)
    source: Mapped[str] = mapped_column(String(500), default="")
    customer: Mapped[bool] = mapped_column(Boolean, default=False)


class MkContact(BusinessOwned, Base, TimestampMixin):
    __tablename__ = "mk_contacts"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int | None] = mapped_column(ForeignKey("mk_companies.id", ondelete="CASCADE"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(160), default="")
    role: Mapped[str] = mapped_column(String(120), default="")
    email: Mapped[str] = mapped_column(String(254), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    source: Mapped[str] = mapped_column(String(500), default="")


class MkDeal(BusinessOwned, Base, TimestampMixin):
    """Et lead eller en salgsmulighed i pipelinen."""
    __tablename__ = "mk_deals"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int | None] = mapped_column(ForeignKey("mk_companies.id", ondelete="CASCADE"), nullable=True, index=True)
    contact_id: Mapped[int | None] = mapped_column(ForeignKey("mk_contacts.id", ondelete="SET NULL"), nullable=True)
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mk_campaigns.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(300))
    stage: Mapped[str] = mapped_column(String(20), default="new", index=True)
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    score_why: Mapped[list] = mapped_column(JSON, default=list)
    category: Mapped[str] = mapped_column(String(80), default="")
    channel: Mapped[str] = mapped_column(String(40), default="")
    value_dkk: Mapped[float | None] = mapped_column(Float, nullable=True)
    follow_up_on: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    won_at: Mapped[datetime | None] = mapped_column(TS, nullable=True)
    lost_reason: Mapped[str] = mapped_column(String(300), default="")


class MkActivity(BusinessOwned, Base, TimestampMixin):
    """Note, opkald, møde, tilbud eller statusskift på et lead."""
    __tablename__ = "mk_activities"
    id: Mapped[int] = mapped_column(primary_key=True)
    deal_id: Mapped[int | None] = mapped_column(ForeignKey("mk_deals.id", ondelete="CASCADE"), nullable=True, index=True)
    company_id: Mapped[int | None] = mapped_column(ForeignKey("mk_companies.id", ondelete="CASCADE"), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(20), default="note")           # note/call/email/meeting/quote/stage
    text: Mapped[str] = mapped_column(Text, default="")
    amount_dkk: Mapped[float | None] = mapped_column(Float, nullable=True)
    by: Mapped[str] = mapped_column(String(40), default="user")


class MkSubscriber(BusinessOwned, Base, TimestampMixin):
    """En modtager med dokumenteret samtykke. Uden kilde og tidspunkt for samtykket kan rækken ikke oprettes."""
    __tablename__ = "mk_subscribers"
    __table_args__ = (UniqueConstraint("business_id", "email", name="uq_mk_subscriber_email"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254))
    name: Mapped[str] = mapped_column(String(160), default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(20), default="active", index=True)  # active/unsubscribed/bounced
    consent_source: Mapped[str] = mapped_column(String(300))
    consent_at: Mapped[datetime] = mapped_column(TS)
    token: Mapped[str] = mapped_column(String(64), unique=True)
    unsubscribed_at: Mapped[datetime | None] = mapped_column(TS, nullable=True)


class MkMailing(BusinessOwned, Base, TimestampMixin):
    """Et nyhedsbrev, en kampagnemail, en skabelon eller et trin i et automatisk flow."""
    __tablename__ = "mk_mailings"
    id: Mapped[int] = mapped_column(primary_key=True)
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mk_campaigns.id", ondelete="SET NULL"), nullable=True, index=True)
    kind: Mapped[str] = mapped_column(String(20), default="newsletter")     # newsletter/campaign/template/flow
    name: Mapped[str] = mapped_column(String(200), default="")
    subject: Mapped[str] = mapped_column(String(200), default="")
    subject_b: Mapped[str] = mapped_column(String(200), default="")         # A/B-test af emnelinjen
    body: Mapped[str] = mapped_column(Text, default="")
    segment: Mapped[list] = mapped_column(JSON, default=list)               # tags; tom = alle aktive
    flow_delay_days: Mapped[int | None] = mapped_column(Integer, nullable=True)    # flow: dage efter tilmelding
    from_account: Mapped[str] = mapped_column(String(80), default="")
    track_clicks: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)
    scheduled_at: Mapped[datetime | None] = mapped_column(TS, nullable=True)
    approval_ref: Mapped[str] = mapped_column(String(40), default="")
    agent: Mapped[str] = mapped_column(String(40), default="")


class MkSend(BusinessOwned, Base, TimestampMixin):
    """Én mail til én modtager. Unik → den samme mail sendes aldrig to gange til samme person."""
    __tablename__ = "mk_sends"
    __table_args__ = (UniqueConstraint("mailing_id", "subscriber_id", name="uq_mk_send"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    mailing_id: Mapped[int] = mapped_column(ForeignKey("mk_mailings.id", ondelete="CASCADE"), index=True)
    subscriber_id: Mapped[int] = mapped_column(ForeignKey("mk_subscribers.id", ondelete="CASCADE"), index=True)
    variant: Mapped[str] = mapped_column(String(1), default="a")
    status: Mapped[str] = mapped_column(String(20), default="sending")      # sending/sent/failed/uncertain
    error: Mapped[str] = mapped_column(Text, default="")
    token: Mapped[str] = mapped_column(String(64), unique=True)
    links: Mapped[list] = mapped_column(JSON, default=list)
    clicks: Mapped[int] = mapped_column(Integer, default=0)
    sent_at: Mapped[datetime | None] = mapped_column(TS, nullable=True)


class MkAd(BusinessOwned, Base, TimestampMixin):
    """En annoncekampagne hos Meta, Google eller LinkedIn – kladde, godkendt eller aktiv."""
    __tablename__ = "mk_ads"
    id: Mapped[int] = mapped_column(primary_key=True)
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mk_campaigns.id", ondelete="SET NULL"), nullable=True, index=True)
    platform: Mapped[str] = mapped_column(String(20))                       # meta/google/linkedin
    name: Mapped[str] = mapped_column(String(200))
    objective: Mapped[str] = mapped_column(String(40), default="leads")
    audience: Mapped[str] = mapped_column(Text, default="")
    variants: Mapped[list] = mapped_column(JSON, default=list)              # A/B: [{"headline","text","cta"}]
    landing_url: Mapped[str] = mapped_column(String(500), default="")
    daily_budget_dkk: Mapped[float] = mapped_column(Float, default=0.0)
    approved_budget_dkk: Mapped[float] = mapped_column(Float, default=0.0)  # det daglige beløb, brugeren har godkendt
    start_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)
    external_id: Mapped[str] = mapped_column(String(120), default="", index=True)
    external_status: Mapped[str] = mapped_column(String(40), default="")
    error: Mapped[str] = mapped_column(Text, default="")
    agent: Mapped[str] = mapped_column(String(40), default="")
    setup: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")   # søgeord, byer, billede, pixel og det, der er oprettet (se adbuild.py)


class MkComment(BusinessOwned, Base, TimestampMixin):
    """En kommentar på et af virksomhedens opslag. Forslag skrives af medarbejderne, svar sendes kun af brugeren."""
    __tablename__ = "mk_comments"
    __table_args__ = (UniqueConstraint("business_id", "platform", "external_id", name="uq_mk_comment"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    platform: Mapped[str] = mapped_column(String(20))
    external_id: Mapped[str] = mapped_column(String(120))
    post_text: Mapped[str] = mapped_column(String(300), default="")
    url: Mapped[str] = mapped_column(String(500), default="")
    author: Mapped[str] = mapped_column(String(160), default="")
    text: Mapped[str] = mapped_column(Text, default="")
    at: Mapped[datetime] = mapped_column(TS, index=True)
    status: Mapped[str] = mapped_column(String(20), default="new", index=True)
    suggestion: Mapped[str] = mapped_column(Text, default="")
    suggested_by: Mapped[str] = mapped_column(String(40), default="")
    reply: Mapped[str] = mapped_column(Text, default="")
    reply_id: Mapped[str] = mapped_column(String(120), default="")
    replied_at: Mapped[datetime | None] = mapped_column(TS, nullable=True)
    error: Mapped[str] = mapped_column(Text, default="")


class MkMetric(BusinessOwned, Base, TimestampMixin):
    """Ét målt tal pr. dag. Kun rigtige målinger – mangler tallet, findes rækken ikke."""
    __tablename__ = "mk_metrics"
    __table_args__ = (UniqueConstraint("business_id", "day", "channel", "key", "ref", name="uq_mk_metric"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    channel: Mapped[str] = mapped_column(String(30))
    key: Mapped[str] = mapped_column(String(40), index=True)
    ref: Mapped[str] = mapped_column(String(120), default="")               # fx annoncens eller opslagets id
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mk_campaigns.id", ondelete="SET NULL"), nullable=True, index=True)
    value: Mapped[float] = mapped_column(Float)
    source: Mapped[str] = mapped_column(String(40), default="")


class MkKeyword(BusinessOwned, Base, TimestampMixin):
    __tablename__ = "mk_keywords"
    __table_args__ = (UniqueConstraint("business_id", "phrase", name="uq_mk_keyword"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    phrase: Mapped[str] = mapped_column(String(200))
    intent: Mapped[str] = mapped_column(String(40), default="")
    page: Mapped[str] = mapped_column(String(500), default="")
    priority: Mapped[int] = mapped_column(Integer, default=2)
    positions: Mapped[list] = mapped_column(JSON, default=list)             # [{"day","position","clicks","impressions"}] fra Search Console


class MkSeoIssue(BusinessOwned, Base, TimestampMixin):
    """En SEO-forbedring: fund, prioritet, forslag til ændring og om den er godkendt og lavet."""
    __tablename__ = "mk_seo_issues"
    __table_args__ = (UniqueConstraint("business_id", "url", "key", name="uq_mk_seo_issue"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    url: Mapped[str] = mapped_column(String(500))
    key: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(300), default="")
    detail: Mapped[str] = mapped_column(Text, default="")
    severity: Mapped[str] = mapped_column(String(12), default="medium")
    priority: Mapped[int] = mapped_column(Integer, default=0)
    fix: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)    # open/approved/implemented/fixed/ignored


class MkCompetitor(BusinessOwned, Base, TimestampMixin):
    __tablename__ = "mk_competitors"
    __table_args__ = (UniqueConstraint("business_id", "name", name="uq_mk_competitor"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    website: Mapped[str] = mapped_column(String(300), default="")
    positioning: Mapped[str] = mapped_column(Text, default="")
    prices: Mapped[str] = mapped_column(Text, default="")
    strengths: Mapped[str] = mapped_column(Text, default="")
    weaknesses: Mapped[str] = mapped_column(Text, default="")
    sources: Mapped[list] = mapped_column(JSON, default=list)


class MkNote(BusinessOwned, Base, TimestampMixin):
    """Virksomhedens egen viden, beslutninger og rapporter (SM-5)."""
    __tablename__ = "mk_notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), default="fact", index=True)      # fact/decision/report/strategy
    title: Mapped[str] = mapped_column(String(200), default="")
    text: Mapped[str] = mapped_column(Text)
    by: Mapped[str] = mapped_column(String(40), default="user")
    from_web: Mapped[bool] = mapped_column(Boolean, default=False)


class MkRun(BusinessOwned, Base, TimestampMixin):
    """Ét punkt på dagsplanen for én dag. Unik → samme punkt køres aldrig to gange samme dag."""
    __tablename__ = "mk_runs"
    __table_args__ = (UniqueConstraint("business_id", "slot", "day", name="uq_mk_run"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    slot: Mapped[str] = mapped_column(String(20))
    day: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="running")      # running/ok/error/skipped
    attempts: Mapped[int] = mapped_column(Integer, default=1)
    output: Mapped[str] = mapped_column(Text, default="")
    job_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
