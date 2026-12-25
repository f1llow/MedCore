"""Филиалы клиники и адреса."""

from alembic import op
import sqlalchemy as sa

revision = "ff683c7b282e"
down_revision = "ab725ef124a1"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("clinics", sa.Column("parent_id", sa.Integer(), sa.ForeignKey("clinics.id")))
    op.add_column("clinics", sa.Column("address", sa.String(240)))
    op.create_index("ix_clinics_parent_id", "clinics", ["parent_id"])


def downgrade():
    op.drop_index("ix_clinics_parent_id", table_name="clinics")
    op.drop_column("clinics", "address")
    op.drop_column("clinics", "parent_id")
