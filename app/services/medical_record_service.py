
from sqlalchemy.orm import Session

from app.models.patient import Patient
from app.models.medical_record import MedicalRecord
from app.schemas.medical_record import (
    MedicalRecordCreate,
    MedicalRecordUpdate
)


def create_medical_record(
    db: Session,
    patient_id: int,
    user_id: int,
    record_data: MedicalRecordCreate
) -> MedicalRecord | None:
    patient = db.query(Patient).filter(
        Patient.id == patient_id,
        Patient.user_id == user_id
    ).first()

    if patient is None:
        return None

    record = MedicalRecord(
        patient_id=patient_id,
        record_type=record_data.record_type,
        title=record_data.title,
        description=record_data.description
    )

    db.add(record)
    db.commit()
    db.refresh(record)

    return record


def get_medical_records(
    db: Session,
    patient_id: int,
    user_id: int
) -> list[MedicalRecord]:
    return (
        db.query(MedicalRecord)
        .join(Patient)
        .filter(
            Patient.id == patient_id,
            Patient.user_id == user_id
        )
        .order_by(MedicalRecord.created_at.desc().nulls_last(), MedicalRecord.id.desc())
        .all()
    )


def get_medical_record(
    db: Session,
    record_id: int,
    user_id: int
) -> MedicalRecord | None:
    return (
        db.query(MedicalRecord)
        .join(Patient)
        .filter(
            MedicalRecord.id == record_id,
            Patient.user_id == user_id
        )
        .first()
    )


def update_medical_record(
    db: Session,
    record: MedicalRecord,
    record_data: MedicalRecordUpdate
) -> MedicalRecord:
    record.record_type = record_data.record_type
    record.title = record_data.title
    record.description = record_data.description

    db.commit()
    db.refresh(record)

    return record


def delete_medical_record(
    db: Session,
    record: MedicalRecord
) -> None:
    db.delete(record)
    db.commit()
