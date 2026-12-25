from sqlalchemy import (
    CheckConstraint, Column, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    Integer, String, UniqueConstraint, func,
)

from app.database.connection import Base


class Clinic(Base):
    __tablename__ = "clinics"

    id = Column(Integer, primary_key=True)
    name = Column(String(120), nullable=False)
    parent_id = Column(Integer, ForeignKey("clinics.id"), index=True)
    address = Column(String(240))


class ClinicMember(Base):
    __tablename__ = "clinic_members"
    __table_args__ = (
        CheckConstraint("role IN ('manager', 'receptionist', 'doctor')", name="clinic_member_valid_role"),
        Index("ix_clinic_members_user", "user_id"),
    )

    clinic_id = Column(Integer, ForeignKey("clinics.id"), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    role = Column(String(16), nullable=False)


class ClinicEvent(Base):
    __tablename__ = "clinic_events"
    __table_args__ = (Index("ix_clinic_events_recent", "clinic_id", "id"),)

    id = Column(Integer, primary_key=True)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    action = Column(String(100), nullable=False)
    object_id = Column(Integer)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class ClinicInvitation(Base):
    __tablename__ = "clinic_invitations"
    __table_args__ = (
        CheckConstraint("role IN ('receptionist', 'doctor')", name="clinic_invitation_valid_role"),
    )

    token_hash = Column(String(64), primary_key=True)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False)
    email = Column(String(255), nullable=False)
    role = Column(String(16), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    accepted_at = Column(DateTime(timezone=True), nullable=True)


class ClinicPatient(Base):
    __tablename__ = "clinic_patients"
    __table_args__ = (UniqueConstraint("clinic_id", "id", name="clinic_patient_scope"),)

    id = Column(Integer, primary_key=True)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False)
    full_name = Column(String(255), nullable=False)
    birth_date = Column(Date, nullable=True)


class PatientAccess(Base):
    __tablename__ = "patient_access"

    patient_id = Column(Integer, ForeignKey("clinic_patients.id"), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    email = Column(String(255), nullable=False)
    token_hash = Column(String(64), unique=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)


class ClinicVisit(Base):
    __tablename__ = "clinic_visits"
    __table_args__ = (
        ForeignKeyConstraint(["clinic_id", "patient_id"], ["clinic_patients.clinic_id", "clinic_patients.id"]),
        ForeignKeyConstraint(["clinic_id", "doctor_id"], ["clinic_members.clinic_id", "clinic_members.user_id"]),
        CheckConstraint("ends_at > starts_at", name="clinic_visit_positive_duration"),
        CheckConstraint("status IN ('scheduled', 'completed', 'cancelled')", name="clinic_visit_valid_status"),
        Index("ix_clinic_visits_schedule", "clinic_id", "doctor_id", "starts_at"),
    )

    id = Column(Integer, primary_key=True)
    clinic_id = Column(Integer, nullable=False)
    doctor_id = Column(Integer, nullable=False)
    patient_id = Column(Integer, nullable=False)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True), nullable=False)
    arrived_at = Column(DateTime(timezone=True))
    started_at = Column(DateTime(timezone=True))
    status = Column(String(16), nullable=False)
    patient_report = Column(String(2000), nullable=True)
    summary = Column(String(1000), nullable=True)


class ClinicService(Base):
    __tablename__ = "clinic_services"
    __table_args__ = (
        UniqueConstraint("clinic_id", "name", name="clinic_service_name"),
        CheckConstraint("price > 0", name="service_positive_price"),
    )

    id = Column(Integer, primary_key=True)
    clinic_id = Column(Integer, ForeignKey("clinics.id"), nullable=False)
    name = Column(String(120), nullable=False)
    price = Column(Integer, nullable=False)


class Invoice(Base):
    __tablename__ = "invoices"
    __table_args__ = (CheckConstraint("amount > 0", name="invoice_positive_amount"),)

    id = Column(Integer, primary_key=True)
    visit_id = Column(Integer, ForeignKey("clinic_visits.id"), nullable=False, unique=True)
    service_name = Column(String(120), nullable=False)
    amount = Column(Integer, nullable=False)
    issued_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    paid_at = Column(DateTime(timezone=True), index=True)
