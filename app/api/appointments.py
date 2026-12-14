from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import AwareDatetime
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.connection import get_db
from app.models import Appointment, User
from app.schemas.appointment import AppointmentFields, AppointmentResponse
from app.services.patient_service import get_patient


router = APIRouter(prefix="/appointments", tags=["Appointments"])


@router.get("/", response_model=list[AppointmentResponse])
def list_appointments(
    start: AwareDatetime,
    end: AwareDatetime,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if end <= start:
        raise HTTPException(422, "Конец периода должен быть позже начала.")
    return db.scalars(
        select(Appointment)
        .where(
            Appointment.user_id == user.id,
            Appointment.starts_at < end,
            Appointment.ends_at > start,
        )
        .order_by(Appointment.starts_at, Appointment.id)
    ).all()


def save_appointment(db: Session, user_id: int, data: AppointmentFields, appointment_id: int | None):
    # Serialize schedule changes for one account before checking time overlaps.
    db.execute(select(User.id).where(User.id == user_id).with_for_update()).scalar_one()
    if get_patient(db, data.patient_id, user_id) is None:
        raise HTTPException(404, "Пациент не найден.")

    slot = None
    if appointment_id is not None:
        slot = db.scalar(select(Appointment).where(Appointment.id == appointment_id, Appointment.user_id == user_id))
        if slot is None:
            raise HTTPException(404, "Приём не найден.")

    if data.status != "cancelled":
        overlaps = select(Appointment.id).where(
            Appointment.user_id == user_id,
            Appointment.status != "cancelled",
            Appointment.starts_at < data.ends_at,
            Appointment.ends_at > data.starts_at,
        )
        if slot is not None:
            overlaps = overlaps.where(Appointment.id != slot.id)
        if db.scalar(overlaps.limit(1)) is not None:
            raise HTTPException(409, "На это время уже назначен приём.")

    values = data.model_dump()
    if slot is None:
        slot = Appointment(user_id=user_id, **values)
        db.add(slot)
    else:
        for field, value in values.items():
            setattr(slot, field, value)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if getattr(error.orig, "sqlstate", None) == "23503":
            raise HTTPException(404, "Пациент не найден.") from error
        raise
    db.refresh(slot)
    return slot


@router.post("/", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
def create_appointment(
    data: AppointmentFields,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return save_appointment(db, user.id, data, None)


@router.put("/{appointment_id}", response_model=AppointmentResponse)
def update_appointment(
    appointment_id: int,
    data: AppointmentFields,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return save_appointment(db, user.id, data, appointment_id)
