"""Журнал действий в клинике."""

from alembic import op
import sqlalchemy as sa

revision = "42e67ac38813"
down_revision = "3e7a23c18b90"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "clinic_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("clinic_id", sa.Integer(), sa.ForeignKey("clinics.id"), nullable=False),
        sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("action", sa.String(100), nullable=False),
        sa.Column("object_id", sa.Integer()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_clinic_events_recent", "clinic_events", ["clinic_id", "id"])


def downgrade():
    op.drop_table("clinic_events")
