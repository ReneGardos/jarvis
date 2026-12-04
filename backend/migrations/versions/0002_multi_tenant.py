"""3.0: multi-bruger – organisationer, roller, assistenter, engangstokens og ejer (user_id) på alle brugerdata.

Revision ID: 0002

Idempotent (se docs/TECHNOLOGY-DECISIONS.md TD-3): 0001 opretter skemaet fra de NUVÆRENDE modeller, så på en ny
database findes alt allerede, og denne migrering gør intet. På en database fra 1.0 tilføjes de manglende tabeller og
kolonner, eksisterende data tilskrives den første bruger, og den bruger bliver super-admin.
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

OWNED = ["approvals", "conversations", "messages", "memories", "projects", "tasks", "calendar_events", "documents",
         "research_items", "usage", "automations", "automation_runs", "notifications"]
NEW_TABLES = ["organizations", "auth_tokens", "assistants"]
USER_COLUMNS = {
    "role": sa.Column("role", sa.String(20), nullable=False, server_default="user"),
    "status": sa.Column("status", sa.String(20), nullable=False, server_default="active"),
    "org_id": sa.Column("org_id", sa.Integer, nullable=True),
    "email_verified_at": sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True),
    "timezone": sa.Column("timezone", sa.String(64), nullable=False, server_default="Europe/Copenhagen"),
    "avatar_url": sa.Column("avatar_url", sa.String(500), nullable=False, server_default=""),
    "preferences": sa.Column("preferences", sa.JSON, nullable=True),
}


def upgrade() -> None:
    from app.db.models import Base  # nye tabeller oprettes fra modellerne (samme kilde som 0001)

    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    # 1) Nye tabeller (organizations før users.org_id-FK)
    for name in NEW_TABLES:
        if name not in tables:
            Base.metadata.tables[name].create(bind=bind)

    # 2) Nye kolonner på users
    have = {c["name"] for c in insp.get_columns("users")}
    for name, col in USER_COLUMNS.items():
        if name not in have:
            op.add_column("users", col)
    if "org_id" not in have:
        op.create_foreign_key("fk_users_org", "users", "organizations", ["org_id"], ["id"], ondelete="SET NULL")
        op.create_index("ix_users_org_id", "users", ["org_id"])
        op.create_index("ix_users_status", "users", ["status"])

    first_user = bind.execute(sa.text("SELECT min(id) FROM users")).scalar()
    if first_user is not None and "role" not in have:
        # 1.0 havde én bruger: ejeren af installationen
        bind.execute(sa.text("UPDATE users SET role = 'super_admin', email_verified_at = now() WHERE id = :u"), {"u": first_user})

    # 3) audit_log.user_id
    if "user_id" not in {c["name"] for c in insp.get_columns("audit_log")}:
        op.add_column("audit_log", sa.Column("user_id", sa.Integer, nullable=True))
        op.create_foreign_key("fk_audit_user", "audit_log", "users", ["user_id"], ["id"], ondelete="SET NULL")
        op.create_index("ix_audit_log_user_id", "audit_log", ["user_id"])

    # 4) Ejer på alle brugerdata – eksisterende rækker tilskrives den første bruger
    for t in OWNED:
        if t not in tables or "user_id" in {c["name"] for c in insp.get_columns(t)}:
            continue
        op.add_column(t, sa.Column("user_id", sa.Integer, nullable=True))
        if first_user is not None:
            bind.execute(sa.text(f"UPDATE {t} SET user_id = :u WHERE user_id IS NULL"), {"u": first_user})
        n_orphans = bind.execute(sa.text(f"SELECT count(*) FROM {t} WHERE user_id IS NULL")).scalar()
        if n_orphans:
            raise RuntimeError(f"{t} har {n_orphans} rækker uden ejer og ingen bruger at tilskrive dem")
        op.alter_column(t, "user_id", nullable=False)
        op.create_foreign_key(f"fk_{t}_user", t, "users", ["user_id"], ["id"], ondelete="CASCADE")
        op.create_index(f"ix_{t}_user_id", t, ["user_id"])

    # 5) Kalender-UID er unik pr. bruger (ikke globalt)
    uqs = {u["name"] for u in insp.get_unique_constraints("calendar_events")} if "calendar_events" in tables else set()
    if "uq_event_uid" in uqs:
        op.drop_constraint("uq_event_uid", "calendar_events", type_="unique")
    if "calendar_events" in tables and "uq_event_user_uid" not in uqs:
        op.create_unique_constraint("uq_event_user_uid", "calendar_events", ["user_id", "uid"])

    # 6) Ejeren får en assistent, hvis den mangler
    if first_user is not None:
        has_assistant = bind.execute(sa.text("SELECT count(*) FROM assistants WHERE user_id = :u"), {"u": first_user}).scalar()
        if not has_assistant:
            bind.execute(sa.text(
                "INSERT INTO assistants (user_id, name, personality, style, language, voice, instructions, enabled_agents, "
                "model_prefs, monthly_budget_dkk, local_only) VALUES (:u, 'Jarvis', 'professionel', 'kortfattet', 'da', '', '', "
                "'[]', '{}', 0, false)"), {"u": first_user})


def downgrade() -> None:
    raise NotImplementedError("Nedgradering fra multi-bruger understøttes ikke – gendan fra backup")
