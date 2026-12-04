"""3.0 trin 5: status (aktiv/afventer) og kilde på minder.

Revision ID: 0004
Idempotent: på en ny database findes kolonnerne allerede (0001 bygger fra de nuværende modeller).
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    have = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("memories")}
    if "status" not in have:
        op.add_column("memories", sa.Column("status", sa.String(12), nullable=False, server_default="active"))
        op.create_index("ix_memories_status", "memories", ["status"])
    if "source" not in have:
        op.add_column("memories", sa.Column("source", sa.String(10), nullable=False, server_default="user"))


def downgrade() -> None:
    op.drop_index("ix_memories_status", "memories")
    op.drop_column("memories", "source")
    op.drop_column("memories", "status")
