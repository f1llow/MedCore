"""Доступ пациента к записям клиники и заключениям."""

from alembic import op
import sqlalchemy as sa


revision = "3e7a23c18b90"
down_revision = "2d5b9e3150f4"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "patient_access",
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("clinic_patients.id"), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), index=True),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("token_hash", sa.String(64), unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.add_column("clinic_visits", sa.Column("patient_report", sa.String(2000)))


def downgrade():
    op.drop_column("clinic_visits", "patient_report")
    op.drop_table("patient_access")
