"""Настройки двухфакторного входа."""

from alembic import op
import sqlalchemy as sa

revision = "8e47c11cfa3a"
down_revision = "42e67ac38813"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("session_version", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("otp_secret", sa.String(256)))
    op.add_column("users", sa.Column("otp_recovery", sa.String(64)))
    op.add_column("users", sa.Column("otp_step", sa.BigInteger()))
    op.add_column("users", sa.Column("otp_failures", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("otp_blocked_until", sa.DateTime(timezone=True)))


def downgrade():
    for column in ("otp_blocked_until", "otp_failures", "otp_step", "otp_recovery", "otp_secret", "session_version"):
        op.drop_column("users", column)
