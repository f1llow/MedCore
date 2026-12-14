
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.core.dependencies import get_current_user
from app.models.user import User
from app.models.patient import Patient

from app.schemas.medical_record import (
    MedicalRecordCreate,
    MedicalRecordUpdate,
    MedicalRecordResponse
)

from app.services.medical_record_service import (
    create_medical_record,
    get_medical_records,
    get_medical_record,
    update_medical_record,
    delete_medical_record
)


router = APIRouter(
    prefix="/patients/{patient_id}/records",
    tags=["Medical Records"]
)


@router.post(
    "/",
    response_model=MedicalRecordResponse,
    status_code=status.HTTP_201_CREATED
)
def create_record(
    patient_id: int,
    record_data: MedicalRecordCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    record = create_medical_record(
        db=db,
        patient_id=patient_id,
        user_id=current_user.id,
        record_data=record_data
    )

    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пациент не найден"
        )

    return record


@router.get(
    "/",
    response_model=list[MedicalRecordResponse]
)
def list_records(
    patient_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    patient = db.query(Patient).filter(
        Patient.id == patient_id,
        Patient.user_id == current_user.id
    ).first()

    if patient is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пациент не найден"
        )

    return get_medical_records(
        db=db,
        patient_id=patient_id,
        user_id=current_user.id
    )


@router.get(
    "/{record_id}",
    response_model=MedicalRecordResponse
)
def read_record(
    patient_id: int,
    record_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    record = get_medical_record(
        db=db,
        record_id=record_id,
        user_id=current_user.id
    )

    if record is None or record.patient_id != patient_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Запись не найдена"
        )

    return record


@router.put(
    "/{record_id}",
    response_model=MedicalRecordResponse
)
def edit_record(
    patient_id: int,
    record_id: int,
    record_data: MedicalRecordUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    record = get_medical_record(
        db=db,
        record_id=record_id,
        user_id=current_user.id
    )

    if record is None or record.patient_id != patient_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Запись не найдена"
        )

    updated_record = update_medical_record(
        db=db,
        record=record,
        record_data=record_data
    )

    return updated_record


@router.delete(
    "/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT
)
def remove_record(
    patient_id: int,
    record_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    record = get_medical_record(
        db=db,
        record_id=record_id,
        user_id=current_user.id
    )

    if record is None or record.patient_id != patient_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Запись не найдена"
        )

    delete_medical_record(db, record)
