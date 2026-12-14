from sqlalchemy.orm import Session

from app.models.patient import Patient
from app.schemas.patient import PatientCreate


def create_patient(
    db: Session,
    patient_data: PatientCreate,
    user_id: int
) -> Patient:
    patient = Patient(
        user_id=user_id,
        full_name=patient_data.full_name,
        birth_date=patient_data.birth_date,
        gender=patient_data.gender
    )

    db.add(patient)
    db.commit()
    db.refresh(patient)

    return patient


def get_patients(db: Session, user_id: int) -> list[Patient]:
    return db.query(Patient).filter(
        Patient.user_id == user_id
    ).all()


def get_patient(
    db: Session,
    patient_id: int,
    user_id: int
) -> Patient | None:
    return db.query(Patient).filter(
        Patient.id == patient_id,
        Patient.user_id == user_id
    ).first()


def update_patient(
    db: Session,
    patient: Patient,
    patient_data: PatientCreate
) -> Patient:
    for field, value in patient_data.model_dump().items():
        setattr(patient, field, value)

    db.commit()
    db.refresh(patient)

    return patient


def delete_patient(db: Session, patient: Patient) -> None:
    db.delete(patient)
    db.commit()
