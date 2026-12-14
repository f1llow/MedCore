from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import DateTime, cast, func, literal, null, select, union_all
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.connection import get_db
from app.models import AIConsultation, Appointment, MedicalRecord, User
from app.schemas.appointment import AppointmentStatus
from app.services.patient_service import get_patient


router = APIRouter(prefix="/patients", tags=["Patient timeline"])
EventType = Literal["record", "consultation", "appointment"]


class TimelineEvent(BaseModel):
    id: int
    kind: EventType
    occurred_at: datetime | None
    title: str
    description: str | None
    detail: str | None
    appointment_status: AppointmentStatus | None
    ends_at: datetime | None


class PatientTimeline(BaseModel):
    events: list[TimelineEvent]
    total: int


@router.get("/{patient_id}/timeline", response_model=PatientTimeline)
def get_timeline(
    patient_id: int,
    kind: EventType | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if get_patient(db, patient_id, user.id) is None:
        raise HTTPException(404, "Пациент не найден.")

    no_end = cast(null(), DateTime(timezone=True))
    events = union_all(
        select(
            MedicalRecord.id.label("id"), literal("record").label("kind"),
            MedicalRecord.created_at.label("occurred_at"), MedicalRecord.title.label("title"),
            MedicalRecord.description.label("description"), MedicalRecord.record_type.label("detail"),
            null().label("appointment_status"), no_end.label("ends_at"),
        ).where(MedicalRecord.patient_id == patient_id),
        select(
            AIConsultation.id, literal("consultation"), AIConsultation.created_at,
            literal("ИИ-консультация"), AIConsultation.symptoms, AIConsultation.analysis, null(), no_end,
        ).where(AIConsultation.patient_id == patient_id, AIConsultation.user_id == user.id),
        select(
            Appointment.id, literal("appointment"), Appointment.starts_at,
            literal("Приём"), Appointment.note, null(), Appointment.status, Appointment.ends_at,
        ).where(Appointment.patient_id == patient_id, Appointment.user_id == user.id),
    ).subquery()
    selection = select(events)
    if kind is not None:
        selection = selection.where(events.c.kind == kind)
    total = db.scalar(select(func.count()).select_from(selection.subquery())) or 0
    rows = db.execute(
        selection.order_by(events.c.occurred_at.desc().nulls_last(), events.c.kind, events.c.id.desc())
        .offset(offset).limit(limit)
    ).mappings()
    return PatientTimeline(events=[TimelineEvent.model_validate(row) for row in rows], total=total)
