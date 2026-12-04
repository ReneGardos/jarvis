"""3.0: notifikationer til enheder (Web Push).

Revision ID: 0008
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    if "push_subscriptions" not in sa.inspect(bind).get_table_names():
        Base.metadata.tables["push_subscriptions"].create(bind=bind)


def downgrade() -> None:
    op.drop_table("push_subscriptions")
