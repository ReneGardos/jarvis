"""Fælles projekter: deltagere, indhold og originale filer.

Revision ID: 0025
Idempotent og kun tilføjende.
"""
import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    have = set(sa.inspect(op.get_bind()).get_table_names())
    now = lambda n: sa.Column(n, sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)  # noqa: E731
    user = lambda n, rule, null=False: sa.Column(n, sa.Integer(), sa.ForeignKey("users.id", ondelete=rule), nullable=null)  # noqa: E731
    project = lambda rule="CASCADE", null=False: sa.Column(  # noqa: E731
        "project_id", sa.String(32), sa.ForeignKey("shared_projects.id", ondelete=rule), nullable=null, index=True)
    if "shared_projects" not in have:
        op.create_table("shared_projects", sa.Column("id", sa.String(32), primary_key=True), user("owner_id", "CASCADE"),
                        sa.Column("name", sa.String(80), nullable=False), sa.Column("seq", sa.Integer(), nullable=False, server_default="0"), now("created_at"))
        op.create_index("ix_shared_projects_owner_id", "shared_projects", ["owner_id"])
    if "shared_members" not in have:
        op.create_table("shared_members", sa.Column("id", sa.Integer(), primary_key=True), project(), user("user_id", "CASCADE", True),
                        sa.Column("email", sa.String(255), nullable=False, index=True), sa.Column("role", sa.String(10), nullable=False, server_default="editor"),
                        sa.Column("status", sa.String(10), nullable=False, server_default="invited"), now("created_at"),
                        sa.UniqueConstraint("project_id", "email", name="uq_shared_member"))
        op.create_index("ix_shared_members_user_id", "shared_members", ["user_id"])
    if "shared_items" not in have:
        op.create_table("shared_items", sa.Column("id", sa.Integer(), primary_key=True), project(),
                        sa.Column("kind", sa.String(20), nullable=False), sa.Column("item_id", sa.String(80), nullable=False),
                        sa.Column("title", sa.String(200), nullable=False, server_default=""), sa.Column("data", sa.JSON(), nullable=True),
                        sa.Column("size", sa.Integer(), nullable=False, server_default="0"), sa.Column("rev", sa.Integer(), nullable=False, server_default="0"),
                        sa.Column("deleted", sa.Boolean(), nullable=False, server_default=sa.false()),
                        user("created_by", "SET NULL", True), user("updated_by", "SET NULL", True), now("updated_at"),
                        sa.UniqueConstraint("project_id", "kind", "item_id", name="uq_shared_item"))
    if "project_files" not in have:
        op.create_table("project_files", sa.Column("id", sa.String(32), primary_key=True), user("user_id", "CASCADE"), project("SET NULL", True),
                        sa.Column("name", sa.String(200), nullable=False), sa.Column("size", sa.Integer(), nullable=False),
                        sa.Column("parts", sa.Integer(), nullable=False), now("created_at"))
        op.create_index("ix_project_files_user_id", "project_files", ["user_id"])
    if "project_file_parts" not in have:
        op.create_table("project_file_parts", sa.Column("file_id", sa.String(32), sa.ForeignKey("project_files.id", ondelete="CASCADE"), primary_key=True),
                        sa.Column("n", sa.Integer(), primary_key=True), sa.Column("data", sa.LargeBinary(), nullable=False))


def downgrade() -> None:
    for t in ("project_file_parts", "project_files", "shared_items", "shared_members", "shared_projects"):
        op.drop_table(t)
