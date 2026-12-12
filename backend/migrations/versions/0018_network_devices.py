"""Universal Device Manager 2.0: enhedsregister (network_devices), broindstillinger og kommando-felter.

Revision ID: 0018
Idempotent og kun tilføjende: tabeller og kolonner oprettes kun, hvis de mangler.
"""
import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def _add(table: str, have: set, col: sa.Column) -> None:
    if col.name not in have:
        op.add_column(table, col)


def upgrade() -> None:
    from app.db.models import Base
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())
    if "devices" in tables:
        have = {c["name"] for c in insp.get_columns("devices")}
        _add("devices", have, sa.Column("settings", sa.JSON(), nullable=True, server_default="{}"))
        _add("devices", have, sa.Column("network", sa.JSON(), nullable=True, server_default="{}"))
        _add("devices", have, sa.Column("last_scan_at", sa.DateTime(timezone=True), nullable=True))
        _add("devices", have, sa.Column("last_scan_error", sa.String(300), nullable=False, server_default=""))
    if "network_devices" not in tables:
        Base.metadata.tables["network_devices"].create(bind=bind)
    if "device_actions" in tables:
        have = {c["name"] for c in insp.get_columns("device_actions")}
        _add("device_actions", have, sa.Column("network_device_id", sa.Integer(),
                                               sa.ForeignKey("network_devices.id", ondelete="SET NULL"), nullable=True))
        _add("device_actions", have, sa.Column("level", sa.Integer(), nullable=False, server_default="0"))
        _add("device_actions", have, sa.Column("approval", sa.String(12), nullable=False, server_default=""))
        _add("device_actions", have, sa.Column("idempotency_key", sa.String(64), nullable=False, server_default=""))
        _add("device_actions", have, sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))
        idx = {i["name"] for i in insp.get_indexes("device_actions")}
        if "ix_device_actions_network_device_id" not in idx:
            op.create_index("ix_device_actions_network_device_id", "device_actions", ["network_device_id"])
        if "ix_device_actions_idempotency_key" not in idx:
            op.create_index("ix_device_actions_idempotency_key", "device_actions", ["idempotency_key"])


def downgrade() -> None:
    pass   # kun tilføjende – intet fjernes automatisk
