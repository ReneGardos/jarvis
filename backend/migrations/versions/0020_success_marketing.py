"""SUCCESS MARKETING: mk_*-tabellerne og social_posts.mk_business_id.

Revision ID: 0020
Idempotent og kun tilføjende: tabeller, kolonner og indekser oprettes kun, hvis de mangler.
"""
import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None

# Rækkefølgen følger fremmednøglerne
TABLES = ("mk_businesses", "mk_accounts", "mk_campaigns", "mk_tasks", "mk_content", "mk_assets", "mk_companies", "mk_contacts",
          "mk_deals", "mk_activities", "mk_subscribers", "mk_mailings", "mk_sends", "mk_ads", "mk_metrics", "mk_keywords",
          "mk_seo_issues", "mk_competitors", "mk_notes", "mk_runs")


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    have = set(sa.inspect(bind).get_table_names())
    for name in TABLES:
        if name not in have:
            Base.metadata.tables[name].create(bind=bind)
    if "mk_business_id" not in {c["name"] for c in sa.inspect(bind).get_columns("social_posts")}:
        op.add_column("social_posts", sa.Column("mk_business_id", sa.Integer(), nullable=True))
        op.create_index("ix_social_posts_mk_business_id", "social_posts", ["mk_business_id"])


def downgrade() -> None:
    pass   # kun tilføjende – intet fjernes automatisk
