from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.connection import get_db
from app.models import AIConsultation, MedicalRecord, Patient, User


router = APIRouter(prefix="/statistics", tags=["Statistics"])


class StatisticsResponse(BaseModel):
    patients: int
    ai_consultations: int
    medical_records: int


@router.get("/summary", response_model=StatisticsResponse)
def get_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> StatisticsResponse:
    patient_count = (
        select(func.count(Patient.id))
        .where(Patient.user_id == current_user.id)
        .scalar_subquery()
    )
    consultation_count = (
        select(func.count(AIConsultation.id))
        .where(AIConsultation.user_id == current_user.id)
        .scalar_subquery()
    )
    record_count = (
        select(func.count(MedicalRecord.id))
        .join(Patient, MedicalRecord.patient_id == Patient.id)
        .where(Patient.user_id == current_user.id)
        .scalar_subquery()
    )
    patients, consultations, records = db.execute(
        select(patient_count, consultation_count, record_count)
    ).one()
    return StatisticsResponse(
        patients=patients, ai_consultations=consultations, medical_records=records
    )
