"""6.0: JARVIS Intelligence Engine – rapporter, vidensbase (dokumenter) og vidensgraf (entiteter + relationer).

Revision ID: 0015
Idempotent: tabeller oprettes kun, hvis de mangler.
"""
import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def _ts():
    return [sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)]


def _owner():
    return sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)


def upgrade() -> None:
    have = set(sa.inspect(op.get_bind()).get_table_names())
    if "intel_reports" not in have:
        op.create_table(
            "intel_reports",
            sa.Column("id", sa.Integer(), primary_key=True), _owner(),
            sa.Column("query", sa.Text(), nullable=False),
            sa.Column("depth", sa.String(20), nullable=False, server_default="standard"),
            sa.Column("categories", sa.JSON(), nullable=False, server_default="[]"),
            sa.Column("report", sa.Text(), nullable=False, server_default=""),
            sa.Column("claims", sa.JSON(), nullable=False, server_default="[]"),
            sa.Column("source_ids", sa.JSON(), nullable=False, server_default="[]"),
            sa.Column("stats", sa.JSON(), nullable=False, server_default="{}"),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True, index=True),
            *_ts())
    if "intel_documents" not in have:
        op.create_table(
            "intel_documents",
            sa.Column("id", sa.Integer(), primary_key=True), _owner(),
            sa.Column("key", sa.String(64), nullable=False),
            sa.Column("url", sa.Text(), nullable=False, server_default=""),
            sa.Column("title", sa.Text(), nullable=False, server_default=""),
            sa.Column("provider", sa.String(40), nullable=False, server_default=""),
            sa.Column("source_name", sa.String(300), nullable=False, server_default=""),
            sa.Column("category", sa.String(20), nullable=False, server_default="web", index=True),
            sa.Column("kind", sa.String(40), nullable=False, server_default="page"),
            sa.Column("published", sa.String(40), nullable=False, server_default=""),
            sa.Column("retrieved_at", sa.String(40), nullable=False, server_default=""),
            sa.Column("snippet", sa.Text(), nullable=False, server_default=""),
            sa.Column("content", sa.Text(), nullable=False, server_default=""),
            sa.Column("verification", sa.String(20), nullable=False, server_default="single"),
            sa.Column("confidence", sa.Float(), nullable=False, server_default="0"),
            sa.Column("meta", sa.JSON(), nullable=False, server_default="{}"),
            sa.Column("seen_count", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True, index=True),
            *_ts(),
            sa.UniqueConstraint("user_id", "key", name="uq_intel_doc_key"))
    if "intel_entities" not in have:
        op.create_table(
            "intel_entities",
            sa.Column("id", sa.Integer(), primary_key=True), _owner(),
            sa.Column("key", sa.String(260), nullable=False),
            sa.Column("name", sa.String(200), nullable=False),
            sa.Column("kind", sa.String(20), nullable=False, server_default="concept"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.UniqueConstraint("user_id", "key", name="uq_intel_entity_key"))
    if "intel_edges" not in have:
        op.create_table(
            "intel_edges",
            sa.Column("id", sa.Integer(), primary_key=True), _owner(),
            sa.Column("src_id", sa.Integer(), sa.ForeignKey("intel_entities.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("dst_id", sa.Integer(), sa.ForeignKey("intel_entities.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("relation", sa.String(60), nullable=False),
            sa.Column("confirmed", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("evidence", sa.JSON(), nullable=False, server_default="[]"),
            sa.Column("report_id", sa.Integer(), sa.ForeignKey("intel_reports.id", ondelete="SET NULL"), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.UniqueConstraint("user_id", "src_id", "dst_id", "relation", name="uq_intel_edge"))


def downgrade() -> None:
    for t in ("intel_edges", "intel_entities", "intel_documents", "intel_reports"):
        op.drop_table(t)
