"""Universal Engineering Intelligence: produkter, komponenter, viden med versioner, undersøgelser, filer og diagnoser.

Revision ID: 0023
Idempotent: tabeller oprettes kun, hvis de mangler. Rører ingen eksisterende tabeller.
"""
import sqlalchemy as sa
from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def _ts():
    return [sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)]


def _owner():
    return sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)


def _fk(name, table, ondelete="CASCADE", nullable=False):
    return sa.Column(name, sa.Integer(), sa.ForeignKey(f"{table}.id", ondelete=ondelete), nullable=nullable, index=True)


def _str(name, n, default="", **kw):
    return sa.Column(name, sa.String(n), nullable=False, server_default=default, **kw)


def upgrade() -> None:
    have = set(sa.inspect(op.get_bind()).get_table_names())

    def table(name, *cols):
        if name not in have:
            op.create_table(name, sa.Column("id", sa.Integer(), primary_key=True), _owner(), *cols)

    table("eng_objects",
          sa.Column("key", sa.String(200), nullable=False), sa.Column("name", sa.String(250), nullable=False),
          _str("object_type", 120), _str("manufacturer", 80, index=True), _str("model", 80), _str("domain", 20, "general", index=True), _str("id_status", 20, "uncertain"),
          sa.Column("confidence", sa.Float(), nullable=False, server_default="0"), sa.Column("summary", sa.Text(), nullable=False, server_default=""),
          sa.Column("system", sa.JSON(), nullable=False, server_default="{}"), sa.Column("doc_ids", sa.JSON(), nullable=False, server_default="[]"),
          sa.Column("researched_at", sa.DateTime(timezone=True), nullable=True), *_ts(),
          sa.UniqueConstraint("user_id", "key", name="uq_eng_object_key"))
    table("eng_components",
          _fk("object_id", "eng_objects"), sa.Column("key", sa.String(100), nullable=False, index=True), sa.Column("name", sa.String(100), nullable=False),
          _str("category", 40), sa.Column("seen", sa.Boolean(), nullable=False, server_default=sa.false()), *_ts(),
          sa.UniqueConstraint("object_id", "key", name="uq_eng_component_key"))
    table("eng_knowledge",
          _fk("object_id", "eng_objects"), _fk("component_id", "eng_components", nullable=True), sa.Column("kind", sa.String(20), nullable=False, index=True),
          _str("name", 100), sa.Column("text", sa.Text(), nullable=False), _str("status", 20, "hypothesis", index=True),
          sa.Column("confidence", sa.Float(), nullable=False, server_default="0.25"), sa.Column("evidence", sa.JSON(), nullable=False, server_default="[]"),
          sa.Column("version", sa.Integer(), nullable=False, server_default="1"), sa.Column("superseded_by", sa.Integer(), nullable=True),
          sa.Column("conflicts_with", sa.Integer(), nullable=True), sa.Column("embedding", sa.JSON(), nullable=True), _str("embed_model", 60), *_ts())
    table("eng_investigations",
          _fk("object_id", "eng_objects", "SET NULL", True), _str("title", 250, "Ny undersøgelse"), sa.Column("question", sa.Text(), nullable=False, server_default=""),
          _str("status", 20, "queued", index=True), sa.Column("state", sa.JSON(), nullable=False, server_default="{}"),
          sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True), sa.Column("runs", sa.Integer(), nullable=False, server_default="0"), *_ts())
    table("eng_files",
          _fk("investigation_id", "eng_investigations"), sa.Column("kind", sa.String(10), nullable=False), _str("name", 160),
          sa.Column("size", sa.Integer(), nullable=False, server_default="0"), sa.Column("data", sa.LargeBinary(), nullable=False),
          sa.Column("thumb", sa.LargeBinary(), nullable=True), sa.Column("info", sa.JSON(), nullable=False, server_default="{}"),
          sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    table("eng_diagnoses",
          _fk("object_id", "eng_objects"), _fk("investigation_id", "eng_investigations", "SET NULL", True), sa.Column("symptom", sa.Text(), nullable=False),
          sa.Column("result", sa.JSON(), nullable=False, server_default="{}"), sa.Column("plan", sa.JSON(), nullable=True), _str("outcome", 20, "open"),
          _str("cause", 160), sa.Column("note", sa.Text(), nullable=False, server_default=""), *_ts())


def downgrade() -> None:
    for t in ("eng_diagnoses", "eng_files", "eng_investigations", "eng_knowledge", "eng_components", "eng_objects"):
        op.drop_table(t)
