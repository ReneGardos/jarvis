"""Zero-cost infrastructure: infra_tasks (shared runtime), google_properties, social_posts, social_publications, media_projects.

Revision ID: 0019
Idempotent og kun tilføjende: tabeller oprettes kun, hvis de mangler. Telefoner genbruger devices (platform ios/android).
"""
import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

TABLES = ("infra_tasks", "google_properties", "social_posts", "social_publications", "media_projects")


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    have = set(sa.inspect(bind).get_table_names())
    for name in TABLES:
        if name not in have:
            Base.metadata.tables[name].create(bind=bind)


def downgrade() -> None:
    pass   # kun tilføjende – intet fjernes automatisk
