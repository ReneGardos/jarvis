"""Forbindelser mellem brugere.

Revision ID: 0027
Idempotent og kun tilføjende.
"""
import sqlalchemy as sa
from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if "user_contacts" in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table("user_contacts", sa.Column("id", sa.Integer(), primary_key=True),
                    sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
                    sa.Column("other_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True),
                    sa.Column("email", sa.String(255), nullable=False, index=True), sa.Column("status", sa.String(10), nullable=False, server_default="invited"),
                    sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
                    sa.UniqueConstraint("user_id", "email", name="uq_user_contact"))


def downgrade() -> None:
    op.drop_table("user_contacts")
