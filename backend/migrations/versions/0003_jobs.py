"""3.0 trin 4: persistente jobs og agent-registret.

Revision ID: 0003

Idempotent: 0001 opretter skemaet fra de nuværende modeller, så på en ny database findes tabellerne allerede.
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    have = set(sa.inspect(bind).get_table_names())
    for name in ("jobs", "agent_settings"):
        if name not in have:
            Base.metadata.tables[name].create(bind=bind)


def downgrade() -> None:
    op.drop_table("agent_settings")
    op.drop_table("jobs")
