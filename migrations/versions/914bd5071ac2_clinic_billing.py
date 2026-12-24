"""Прайс-лист клиники и счета за приёмы."""

from alembic import op
import sqlalchemy as sa

revision = "914bd5071ac2"
down_revision = "8e47c11cfa3a"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "clinic_services",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("clinic_id", sa.Integer(), sa.ForeignKey("clinics.id"), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("price", sa.Integer(), nullable=False),
        sa.UniqueConstraint("clinic_id", "name", name="clinic_service_name"),
        sa.CheckConstraint("price > 0", name="service_positive_price"),
    )
    op.create_table(
        "invoices",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("visit_id", sa.Integer(), sa.ForeignKey("clinic_visits.id"), nullable=False, unique=True),
        sa.Column("service_name", sa.String(120), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("paid_at", sa.DateTime(timezone=True), index=True),
        sa.CheckConstraint("amount > 0", name="invoice_positive_amount"),
    )


def downgrade():
    op.drop_table("invoices")
    op.drop_table("clinic_services")
