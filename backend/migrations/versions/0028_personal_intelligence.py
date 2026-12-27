"""JARVIS 4.0: anbefalinger og færdigheder.

Revision ID: 0028
Idempotent og kun tilføjende.
"""
import sqlalchemy as sa
from alembic import op

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None

ts = lambda name, **kw: sa.Column(name, sa.DateTime(timezone=True), **kw)  # noqa: E731
now = lambda name: ts(name, server_default=sa.func.now(), nullable=False)  # noqa: E731


def owner() -> sa.Column:
    return sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)


def skill() -> sa.Column:
    return sa.Column("skill_id", sa.Integer(), sa.ForeignKey("assistant_skills.id", ondelete="CASCADE"), nullable=False, index=True)


def job() -> sa.Column:
    return sa.Column("job_id", sa.Integer(), sa.ForeignKey("jobs.id", ondelete="SET NULL"), nullable=True)


def upgrade() -> None:
    have = set(sa.inspect(op.get_bind()).get_table_names())
    if "recommendations" not in have:
        op.create_table("recommendations", sa.Column("id", sa.Integer(), primary_key=True), owner(), sa.Column("key", sa.String(180), nullable=False),
                        sa.Column("kind", sa.String(40), nullable=False), sa.Column("source", sa.String(20), nullable=False),
                        sa.Column("priority", sa.String(10), nullable=False, server_default="low"), sa.Column("status", sa.String(12), nullable=False, server_default="open", index=True),
                        sa.Column("fingerprint", sa.String(24), nullable=False, server_default=""), sa.Column("data", sa.JSON(), nullable=False),
                        ts("snooze_until"), ts("last_seen"), ts("notified_at"), ts("decided_at"), job(), now("created_at"), now("updated_at"),
                        sa.UniqueConstraint("user_id", "key", name="uq_recommendation_user_key"))
    if "assistant_skills" not in have:
        op.create_table("assistant_skills", sa.Column("id", sa.Integer(), primary_key=True), owner(), sa.Column("name", sa.String(80), nullable=False),
                        sa.Column("description", sa.String(300), nullable=False, server_default=""), sa.Column("status", sa.String(12), nullable=False, server_default="draft", index=True),
                        sa.Column("version", sa.Integer(), nullable=False, server_default="1"), sa.Column("auto", sa.Boolean(), nullable=False, server_default=sa.false()),
                        ts("activated_at"), now("created_at"), now("updated_at"))
    if "assistant_skill_versions" not in have:
        op.create_table("assistant_skill_versions", sa.Column("id", sa.Integer(), primary_key=True), owner(), skill(), sa.Column("version", sa.Integer(), nullable=False),
                        sa.Column("definition", sa.JSON(), nullable=False), sa.Column("note", sa.String(300), nullable=False, server_default=""), now("created_at"),
                        sa.UniqueConstraint("skill_id", "version", name="uq_skill_version"))
    if "skill_executions" not in have:
        op.create_table("skill_executions", sa.Column("id", sa.Integer(), primary_key=True), owner(), skill(), sa.Column("version", sa.Integer(), nullable=False), job(),
                        sa.Column("event_key", sa.String(200), nullable=True), sa.Column("event", sa.JSON(), nullable=True), sa.Column("test", sa.Boolean(), nullable=False, server_default=sa.false()),
                        sa.Column("status", sa.String(12), nullable=False, server_default="running", index=True), sa.Column("reasons", sa.JSON(), nullable=False),
                        now("created_at"), ts("finished_at"), sa.UniqueConstraint("skill_id", "event_key", name="uq_skill_event"))


def downgrade() -> None:
    for t in ("skill_executions", "assistant_skill_versions", "assistant_skills", "recommendations"):
        op.drop_table(t)
