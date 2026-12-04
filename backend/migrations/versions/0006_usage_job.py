"""3.0: forbrug (tokens/pris) knyttet til agent-opgaver.

Revision ID: 0006
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    have = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("usage")}
    if "job_id" not in have:
        op.add_column("usage", sa.Column("job_id", sa.Integer(), nullable=True))
        op.create_index("ix_usage_job_id", "usage", ["job_id"])


def downgrade() -> None:
    op.drop_index("ix_usage_job_id", "usage")
    op.drop_column("usage", "job_id")
