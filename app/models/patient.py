
from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, String
from sqlalchemy.sql import func

from app.database.connection import Base


class Patient(Base):
    __tablename__ = "patients"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)

    full_name = Column(String(255), nullable=False)
    birth_date = Column(Date, nullable=True)
    gender = Column(String(20), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
