"""Store admin course decisions separately from question revisions."""

from alembic import op
import sqlalchemy as sa

revision = "20261127_0010"
down_revision = "20261122_0009"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "course_question_overrides",
        sa.Column("question_id", sa.String(255), primary_key=True),
        sa.Column("decision", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("course_question_overrides")
