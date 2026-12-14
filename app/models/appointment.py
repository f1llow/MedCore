from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String

from app.database.connection import Base


class Appointment(Base):
    __tablename__ = "appointments"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="appointment_positive_duration"),
        CheckConstraint("status IN ('scheduled', 'completed', 'cancelled')", name="appointment_valid_status"),
        Index("ix_appointments_user_start", "user_id", "starts_at"),
        Index("ix_appointments_patient_start", "patient_id", "starts_at"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    patient_id = Column(Integer, ForeignKey("patients.id"), nullable=False)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(16), nullable=False, default="scheduled")
    note = Column(String(400), nullable=True)
