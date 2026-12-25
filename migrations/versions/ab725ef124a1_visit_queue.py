"""Время прихода пациента и начала приёма."""

from alembic import op
import sqlalchemy as sa

revision = "ab725ef124a1"
down_revision = "d313ffb139ad"
branch_labels = None
depends_on = None


def upgrade():
    for field in ("arrived_at", "started_at"):
        op.add_column("clinic_visits", sa.Column(field, sa.DateTime(timezone=True)))


def downgrade():
    op.drop_column("clinic_visits", "started_at")
    op.drop_column("clinic_visits", "arrived_at")
