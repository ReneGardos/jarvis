"""3.0: synkronisering af appens data mellem enheder.

Revision ID: 0007
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    if "sync_docs" not in sa.inspect(bind).get_table_names():
        Base.metadata.tables["sync_docs"].create(bind=bind)


def downgrade() -> None:
    op.drop_table("sync_docs")
