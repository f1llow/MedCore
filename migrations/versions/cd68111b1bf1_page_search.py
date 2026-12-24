"""Полнотекстовый поиск по страницам документов."""

from alembic import op
import sqlalchemy as sa

revision = "cd68111b1bf1"
down_revision = "b835c48ef803"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index("ix_document_search", "document_pages",
                    [sa.text("to_tsvector('russian', content)")], postgresql_using="gin")


def downgrade():
    op.drop_index("ix_document_search", table_name="document_pages")
