from datetime import UTC, datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_urlsafe

from fastapi import APIRouter, HTTPException
from pydantic import AwareDatetime, BaseModel, EmailStr
from sqlalchemy import func, or_, select

from app.api.clinic_schedule import lock_schedule, network_ids
from app.api.clinics import active_doctors
from app.api.schedule_updates import commit_visit
from app.core.clinic_access import CurrentUser, Db, Membership, log_event, require_role
from app.models import Clinic, ClinicPatient, ClinicVisit, User
from app.models.clinic import Invoice, PatientAccess
from app.schemas.clinic import InviteAccept, InviteResponse


router = APIRouter(tags=["Patient portal"])
MOSCOW = timezone(timedelta(hours=3))
DURATION = timedelta(minutes=30)


class PatientInvite(BaseModel):
    email: EmailStr


class Reservation(BaseModel):
    doctor_id: int
    starts_at: AwareDatetime


@router.post("/clinics/{clinic_id}/patients/{patient_id}/invite", response_model=InviteResponse)
def invite_patient(patient_id: int, data: PatientInvite, db: Db, member: Membership):
    require_role(member, "manager", "receptionist")
    patient = db.scalar(select(ClinicPatient).where(
        ClinicPatient.id == patient_id, ClinicPatient.clinic_id == member.clinic_id,
    ).with_for_update())
    if patient is None:
        raise HTTPException(404, "Пациент не найден.")
    access = db.get(PatientAccess, patient_id, with_for_update=True)
    if access is None:
        access = PatientAccess(patient_id=patient_id)
        db.add(access)
    if access.user_id is not None:
        raise HTTPException(409, "Карта уже подключена к аккаунту.")
    token = token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=1)
    access.email = str(data.email).casefold()
    access.token_hash = sha256(token.encode()).hexdigest()
    access.expires_at = expires
    log_event(db, member, "Выдача кода для карты", patient.id)
    db.commit()
    return InviteResponse(token=token, expires_at=expires)


@router.post("/portal/join", status_code=204)
def join(data: InviteAccept, db: Db, user: CurrentUser):
    access = db.scalar(select(PatientAccess).where(
        PatientAccess.token_hash == sha256(data.token.encode()).hexdigest(),
        PatientAccess.user_id.is_(None), PatientAccess.email == user.email.casefold(),
    ).with_for_update())
    if access is None or access.expires_at <= datetime.now(UTC):
        raise HTTPException(404, "Проверьте код и email аккаунта. Код действует сутки.")
    access.user_id = user.id
    access.token_hash = None
    db.commit()


def linked_cards(user_id: int):
    return select(ClinicPatient).join(PatientAccess).where(PatientAccess.user_id == user_id)


@router.get("/portal/cards")
def cards(db: Db, user: CurrentUser):
    return db.execute(
        linked_cards(user.id).join(Clinic).with_only_columns(
            ClinicPatient.id, ClinicPatient.full_name, Clinic.name.label("clinic"), Clinic.address,
            maintain_column_froms=True,
        ).order_by(ClinicPatient.id.desc())
    ).mappings().all()


def own_card(db: Db, user: CurrentUser, patient_id: int):
    patient = db.scalar(linked_cards(user.id).where(ClinicPatient.id == patient_id))
    if patient is None:
        raise HTTPException(404, "Карта не найдена.")
    return patient


def available_times(db: Db, patient: ClinicPatient, doctor_id: int):
    now = datetime.now(MOSCOW)
    first = now.replace(hour=9, minute=0, second=0, microsecond=0)
    end = first + timedelta(days=14)
    busy = db.execute(select(ClinicVisit.starts_at, ClinicVisit.ends_at).where(
        ClinicVisit.clinic_id.in_(network_ids(db, patient.clinic_id)), ClinicVisit.status != "cancelled",
        or_(ClinicVisit.doctor_id == doctor_id, ClinicVisit.patient_id == patient.id),
        ClinicVisit.starts_at < end, ClinicVisit.ends_at > now,
    )).all()
    slots = []
    for day in range(14):
        morning = first + timedelta(days=day)
        if morning.weekday() >= 5:
            continue
        for index in range(18):
            start = morning + index * DURATION
            if start > now and not any(a < start + DURATION and b > start for a, b in busy):
                slots.append(start)
    return slots


@router.get("/portal/cards/{patient_id}")
def card(patient_id: int, db: Db, user: CurrentUser):
    patient = own_card(db, user, patient_id)
    visits = db.execute(select(
        ClinicVisit.id, ClinicVisit.starts_at, ClinicVisit.ends_at, ClinicVisit.status,
        ClinicVisit.arrived_at, ClinicVisit.started_at, ClinicVisit.patient_report, func.coalesce(User.full_name, User.email).label("doctor"),
        Invoice.id.label("invoice_id"), Invoice.amount, Invoice.service_name, Invoice.paid_at,
    ).select_from(ClinicVisit).join(User, User.id == ClinicVisit.doctor_id).outerjoin(
        Invoice, Invoice.visit_id == ClinicVisit.id,
    ).where(
        ClinicVisit.patient_id == patient.id, ClinicVisit.clinic_id == patient.clinic_id,
    ).order_by(ClinicVisit.starts_at.desc(), ClinicVisit.id.desc())).mappings().all()
    return {"visits": visits, "doctors": active_doctors(db, patient.clinic_id)}


@router.get("/portal/cards/{patient_id}/slots")
def slots(patient_id: int, doctor_id: int, db: Db, user: CurrentUser):
    patient = own_card(db, user, patient_id)
    if not any(d.id == doctor_id for d in active_doctors(db, patient.clinic_id)):
        raise HTTPException(404, "Врач не найден.")
    return available_times(db, patient, doctor_id)


def editable_visit(db: Db, patient: ClinicPatient, visit_id: int):
    visit = db.scalar(select(ClinicVisit).where(
        ClinicVisit.id == visit_id, ClinicVisit.patient_id == patient.id,
        ClinicVisit.clinic_id == patient.clinic_id,
    ))
    if visit is None:
        raise HTTPException(404, "Приём не найден.")
    if visit.status != "scheduled" or visit.arrived_at or visit.starts_at <= datetime.now(UTC):
        raise HTTPException(409, "Изменить можно только предстоящий приём.")
    return visit


def reserve(db: Db, patient: ClinicPatient, data: Reservation, visit_id: int | None):
    lock_schedule(db, patient.clinic_id)
    visit = editable_visit(db, patient, visit_id) if visit_id is not None else None
    if visit is not None and visit.ends_at - visit.starts_at != DURATION:
        raise HTTPException(409, "Для переноса приёма другой длительности обратитесь в регистратуру.")
    if not any(d.id == data.doctor_id for d in active_doctors(db, patient.clinic_id)):
        raise HTTPException(404, "Врач не найден.")
    if data.starts_at not in available_times(db, patient, data.doctor_id):
        raise HTTPException(409, "Время недоступно. Обновите список свободных мест.")
    if visit is None:
        visit = ClinicVisit(patient_id=patient.id, clinic_id=patient.clinic_id, status="scheduled")
        db.add(visit)
    visit.starts_at = data.starts_at
    visit.ends_at = data.starts_at + DURATION
    previous = (visit.doctor_id, visit.patient_id) if visit_id is not None else None
    visit.doctor_id = data.doctor_id
    commit_visit(db, visit, previous)


@router.post("/portal/cards/{patient_id}/visits", status_code=204)
def book(patient_id: int, data: Reservation, db: Db, user: CurrentUser):
    reserve(db, own_card(db, user, patient_id), data, None)


@router.put("/portal/cards/{patient_id}/visits/{visit_id}", status_code=204)
def move(patient_id: int, visit_id: int, data: Reservation, db: Db, user: CurrentUser):
    reserve(db, own_card(db, user, patient_id), data, visit_id)


@router.delete("/portal/cards/{patient_id}/visits/{visit_id}", status_code=204)
def cancel(patient_id: int, visit_id: int, db: Db, user: CurrentUser):
    patient = own_card(db, user, patient_id)
    lock_schedule(db, patient.clinic_id)
    visit = editable_visit(db, patient, visit_id)
    visit.status = "cancelled"
    commit_visit(db, visit)
