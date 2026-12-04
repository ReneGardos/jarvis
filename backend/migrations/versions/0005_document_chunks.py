"""3.0: dokumenttekst i databasen (søgning i skyen uden vektordatabase).

Revision ID: 0005
Idempotent: på en ny database findes tabellen allerede (0001 bygger fra de nuværende modeller).
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    if "document_chunks" not in sa.inspect(bind).get_table_names():
        Base.metadata.tables["document_chunks"].create(bind=bind)


def downgrade() -> None:
    op.drop_table("document_chunks")
