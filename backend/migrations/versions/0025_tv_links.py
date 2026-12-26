"""Fjernsyn som skærm: parring med kode (tv_links) og postkasse mellem fjernsyn og telefon (tv_msgs, UNLOGGED).

Revision ID: 0025
Idempotent og kun tilføjende.
"""
import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None

TABLES = ("tv_links", "tv_msgs")


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    have = set(sa.inspect(bind).get_table_names())
    for name in TABLES:
        if name not in have:
            Base.metadata.tables[name].create(bind=bind)


def downgrade() -> None:
    pass   # kun tilføjende – intet fjernes automatisk
