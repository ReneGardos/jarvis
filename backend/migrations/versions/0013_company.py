"""4.2: agent-virksomhed – afdeling, autonomi og proaktiv på egne agenter.

Revision ID: 0013
Idempotent.
"""
import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

COLS = [
    ("department", sa.String(40), {"nullable": False, "server_default": ""}),
    ("autonomy", sa.String(12), {"nullable": False, "server_default": "assist"}),
    ("proactive", sa.Boolean(), {"nullable": False, "server_default": sa.true()}),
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
