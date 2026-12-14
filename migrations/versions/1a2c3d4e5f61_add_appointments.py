"""Add an account-scoped appointment calendar."""

from alembic import op
import sqlalchemy as sa


revision = "1a2c3d4e5f61"
down_revision = "aa5b824fcdbc"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "appointments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("note", sa.String(400), nullable=True),
        sa.CheckConstraint("ends_at > starts_at", name="appointment_positive_duration"),
        sa.CheckConstraint("status IN ('scheduled', 'completed', 'cancelled')", name="appointment_valid_status"),
    )
    op.create_index("ix_appointments_user_start", "appointments", ["user_id", "starts_at"])
    op.create_index("ix_appointments_patient_start", "appointments", ["patient_id", "starts_at"])


def downgrade() -> None:
    op.drop_table("appointments")
