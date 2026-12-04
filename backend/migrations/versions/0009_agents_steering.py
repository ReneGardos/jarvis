"""3.1: navngivne agenter, styring af kørende opgaver.

Revision ID: 0009
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if "custom_agents" not in insp.get_table_names():
        Base.metadata.tables["custom_agents"].create(bind=bind)
    cols = {c["name"] for c in insp.get_columns("jobs")}
    if "custom_agent_id" not in cols:
        op.add_column("jobs", sa.Column("custom_agent_id", sa.Integer(), nullable=True))
        op.create_index("ix_jobs_custom_agent_id", "jobs", ["custom_agent_id"])
    if "guidance" not in cols:
        op.add_column("jobs", sa.Column("guidance", sa.JSON(), nullable=True))
    if "guidance_applied" not in cols:
        op.add_column("jobs", sa.Column("guidance_applied", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("jobs", "guidance_applied")
    op.drop_column("jobs", "guidance")
    op.drop_index("ix_jobs_custom_agent_id", "jobs")
    op.drop_column("jobs", "custom_agent_id")
    op.drop_table("custom_agents")
