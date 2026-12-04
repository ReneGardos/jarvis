"""3.3: personlig mail.

Revision ID: 0011
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    if "mail_accounts" not in sa.inspect(bind).get_table_names():
        Base.metadata.tables["mail_accounts"].create(bind=bind)


def downgrade() -> None:
    op.drop_table("mail_accounts")
