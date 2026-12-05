"""Add durable KG administration records."""
import sqlalchemy as sa
from alembic import op

revision = "20261122_0009"
down_revision = "20261120_0008"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "kg_admin_records",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("state", sa.String(24), nullable=False),
        sa.Column("actor", sa.String(36), nullable=False),
        sa.Column("key", sa.String(128), unique=True),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_kg_admin_records_kind", "kg_admin_records", ["kind"])
    op.create_index("ix_kg_admin_records_state", "kg_admin_records", ["state"])


def downgrade():
    op.drop_table("kg_admin_records")
