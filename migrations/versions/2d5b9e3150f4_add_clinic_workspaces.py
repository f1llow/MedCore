"""Add clinic workspaces, members, invitations, patients and visits."""

from alembic import op
import sqlalchemy as sa


revision = "2d5b9e3150f4"
down_revision = "1a2c3d4e5f61"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "clinics",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
    )
    op.create_table(
        "clinic_members",
        sa.Column("clinic_id", sa.Integer(), sa.ForeignKey("clinics.id"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("role", sa.String(16), nullable=False),
        sa.CheckConstraint("role IN ('manager', 'receptionist', 'doctor')", name="clinic_member_valid_role"),
    )
    op.create_index("ix_clinic_members_user", "clinic_members", ["user_id"])
    op.create_table(
        "clinic_invitations",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("clinic_id", sa.Integer(), sa.ForeignKey("clinics.id"), nullable=False),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("role IN ('receptionist', 'doctor')", name="clinic_invitation_valid_role"),
    )
    op.create_table(
        "clinic_patients",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("clinic_id", sa.Integer(), sa.ForeignKey("clinics.id"), nullable=False),
        sa.Column("full_name", sa.String(255), nullable=False),
        sa.Column("birth_date", sa.Date(), nullable=True),
        sa.UniqueConstraint("clinic_id", "id", name="clinic_patient_scope"),
    )
    op.create_table(
        "clinic_visits",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("clinic_id", sa.Integer(), nullable=False),
        sa.Column("doctor_id", sa.Integer(), nullable=False),
        sa.Column("patient_id", sa.Integer(), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("summary", sa.String(1000), nullable=True),
        sa.ForeignKeyConstraint(["clinic_id", "patient_id"], ["clinic_patients.clinic_id", "clinic_patients.id"]),
        sa.ForeignKeyConstraint(["clinic_id", "doctor_id"], ["clinic_members.clinic_id", "clinic_members.user_id"]),
        sa.CheckConstraint("ends_at > starts_at", name="clinic_visit_positive_duration"),
        sa.CheckConstraint("status IN ('scheduled', 'completed', 'cancelled')", name="clinic_visit_valid_status"),
    )
    op.create_index("ix_clinic_visits_schedule", "clinic_visits", ["clinic_id", "doctor_id", "starts_at"])


def downgrade() -> None:
    op.drop_table("clinic_visits")
    op.drop_table("clinic_patients")
    op.drop_table("clinic_invitations")
    op.drop_table("clinic_members")
    op.drop_table("clinics")
