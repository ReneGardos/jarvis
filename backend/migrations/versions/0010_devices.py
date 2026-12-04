"""3.2: computerstyring – enheder og handlinger.

Revision ID: 0010
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    have = sa.inspect(bind).get_table_names()
    for t in ("devices", "device_actions"):
        if t not in have:
            Base.metadata.tables[t].create(bind=bind)


def downgrade() -> None:
    op.drop_table("device_actions")
    op.drop_table("devices")
