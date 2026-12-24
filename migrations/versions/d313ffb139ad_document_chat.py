"""Личная история вопросов по документам карты."""

from alembic import op
import sqlalchemy as sa

revision = "d313ffb139ad"
down_revision = "cd68111b1bf1"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "document_turns",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("clinic_patients.id"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("question", sa.String(500), nullable=False),
        sa.Column("answer", sa.Text(), nullable=False),
        sa.Column("sources", sa.JSON(), nullable=False),
    )
    op.create_index("ix_document_turns_chat", "document_turns", ["patient_id", "user_id", "id"])


def downgrade():
    op.drop_table("document_turns")
