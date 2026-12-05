"""3.10: agent-firma (inspireret af paperclip): roller, mål, leder, budget og fast tjek-ind på egne agenter.

Revision ID: 0012
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

COLS = [
    ("role", sa.String(80), {"nullable": False, "server_default": ""}),
    ("goal", sa.Text(), {"nullable": False, "server_default": ""}),
    ("reports_to", sa.Integer(), {"nullable": True}),
    ("budget_dkk", sa.Float(), {"nullable": False, "server_default": "0"}),
    ("heartbeat", sa.String(60), {"nullable": False, "server_default": ""}),
]


def upgrade() -> None:
    bind = op.get_bind()
    have = {c["name"] for c in sa.inspect(bind).get_columns("custom_agents")}
    for name, typ, kw in COLS:
        if name not in have:
            op.add_column("custom_agents", sa.Column(name, typ, **kw))


def downgrade() -> None:
    for name, _, _ in COLS:
        op.drop_column("custom_agents", name)
