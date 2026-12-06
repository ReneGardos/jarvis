"""Adgang pr. bruger: hvilke funktioner ejeren har givet brugeren (NULL = alle).

Revision ID: 0014
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    have = {c["name"] for c in sa.inspect(bind).get_columns("users")}
    if "features" not in have:
        op.add_column("users", sa.Column("features", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "features")
