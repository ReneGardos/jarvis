"""Universel styring: fjernsessioner, seere, seneste billede, input-kø og pause/stop + fremdrift på computerhandlinger.

Revision ID: 0021
Idempotent og kun tilføjende.
"""
import sqlalchemy as sa
from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None

TABLES = ("remote_sessions", "remote_viewers", "remote_frames", "remote_inputs")


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    insp = sa.inspect(bind)
    have = set(insp.get_table_names())
    cols = {c["name"] for c in insp.get_columns("device_actions")}
    if "control" not in cols:
        op.add_column("device_actions", sa.Column("control", sa.String(10), nullable=False, server_default=""))
    if "progress" not in cols:
        op.add_column("device_actions", sa.Column("progress", sa.JSON(), nullable=False, server_default="[]"))
    for name in TABLES:
        if name not in have:
            Base.metadata.tables[name].create(bind=bind)


def downgrade() -> None:
    pass   # kun tilføjende – intet fjernes automatisk
