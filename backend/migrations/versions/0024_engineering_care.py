"""Teknik: ejeroplysninger på ting, vedligehold med intervaller og logbog.

Revision ID: 0024
Idempotent og kun tilføjende.
"""
import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    have = set(insp.get_table_names())
    if "owned" not in {c["name"] for c in insp.get_columns("eng_objects")}:
        op.add_column("eng_objects", sa.Column("owned", sa.JSON(), nullable=False, server_default="{}"))
    owner = lambda: sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)  # noqa: E731
    obj = lambda: sa.Column("object_id", sa.Integer(), sa.ForeignKey("eng_objects.id", ondelete="CASCADE"), nullable=False, index=True)  # noqa: E731
    now = lambda n: sa.Column(n, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)  # noqa: E731
    if "eng_service" not in have:
        op.create_table("eng_service", sa.Column("id", sa.Integer(), primary_key=True), owner(), obj(),
                        sa.Column("title", sa.String(120), nullable=False), sa.Column("interval_days", sa.Integer(), nullable=False),
                        sa.Column("last_done", sa.String(10), nullable=False, server_default=""), sa.Column("next_due", sa.String(10), nullable=False, index=True),
                        sa.Column("how", sa.Text(), nullable=False, server_default=""), sa.Column("status", sa.String(20), nullable=False, server_default="user"),
                        sa.Column("evidence", sa.JSON(), nullable=False, server_default="[]"), sa.Column("professional", sa.Boolean(), nullable=False, server_default=sa.false()),
                        now("created_at"), now("updated_at"))
    if "eng_log" not in have:
        op.create_table("eng_log", sa.Column("id", sa.Integer(), primary_key=True), owner(), obj(),
                        sa.Column("kind", sa.String(10), nullable=False, server_default="note"), sa.Column("day", sa.String(10), nullable=False),
                        sa.Column("text", sa.Text(), nullable=False, server_default=""), sa.Column("cost", sa.Float(), nullable=True),
                        sa.Column("data", sa.JSON(), nullable=False, server_default="{}"), now("created_at"))


def downgrade() -> None:
    op.drop_table("eng_log")
    op.drop_table("eng_service")
    op.drop_column("eng_objects", "owned")
