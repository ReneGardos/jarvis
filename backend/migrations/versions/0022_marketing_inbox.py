"""SUCCESS MARKETING: indbakken (mk_comments) og opsætningen af hele annoncer (mk_ads.setup).

Revision ID: 0022
Idempotent og kun tilføjende.
"""
import sqlalchemy as sa
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if "mk_comments" not in set(insp.get_table_names()):
        Base.metadata.tables["mk_comments"].create(bind=bind)
    if "setup" not in {c["name"] for c in insp.get_columns("mk_ads")}:
        op.add_column("mk_ads", sa.Column("setup", sa.JSON(), nullable=False, server_default="{}"))


def downgrade() -> None:
    pass   # kun tilføjende – intet fjernes automatisk
