"""Semantisk hukommelse i Postgres: memories.embedding (JSON-vektor) + memories.embed_model.

Revision ID: 0017
Idempotent og kun tilføjende: kolonnerne oprettes kun, hvis de mangler. Ingen udvidelse (pgvector) kræves –
vektoren gemmes som JSON og sammenlignes i serveren, så det virker på enhver Postgres.
"""
import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("memories")}
    if "embedding" not in cols:
        op.add_column("memories", sa.Column("embedding", sa.JSON(), nullable=True))
    if "embed_model" not in cols:
        op.add_column("memories", sa.Column("embed_model", sa.String(60), nullable=False, server_default=""))


def downgrade() -> None:
    pass   # kun tilføjende
