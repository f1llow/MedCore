from sqlalchemy import JSON, Column, DateTime, ForeignKey, Index, Integer, LargeBinary, String, Text, UniqueConstraint, func, text

from app.database.connection import Base


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (UniqueConstraint("patient_id", "digest", name="unique_patient_file"),)

    id = Column(Integer, primary_key=True)
    patient_id = Column(Integer, ForeignKey("clinic_patients.id"), nullable=False)
    author_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    name = Column(String(180), nullable=False)
    digest = Column(String(64), nullable=False)
    original = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class DocumentPage(Base):
    __tablename__ = "document_pages"
    __table_args__ = (
        Index("ix_document_search", text("to_tsvector('russian', content)"), postgresql_using="gin"),
    )

    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True)
    number = Column(Integer, primary_key=True)
    content = Column(Text, nullable=False)


class DocumentTurn(Base):
    __tablename__ = "document_turns"
    __table_args__ = (Index("ix_document_turns_chat", "patient_id", "user_id", "id"),)

    id = Column(Integer, primary_key=True)
    patient_id = Column(Integer, ForeignKey("clinic_patients.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    question = Column(String(500), nullable=False)
    answer = Column(Text, nullable=False)
    sources = Column(JSON, nullable=False)
