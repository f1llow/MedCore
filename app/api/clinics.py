from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, select

from app.core.clinic_access import CurrentUser, Db, Membership, log_event, require_role
from app.models import Clinic, ClinicInvitation, ClinicMember, ClinicPatient, User
from app.models.clinic import ClinicEvent
from app.schemas.clinic import (
    ClinicCreate, ClinicDoctor, ClinicInfo, InviteAccept, InviteCreate, InviteResponse,
    RegistryPatient, RegistryPatientCreate,
)


router = APIRouter(prefix="/clinics", tags=["Clinics"])


@router.get("/", response_model=list[ClinicInfo])
def list_clinics(db: Db, user: CurrentUser):
    rows = db.execute(
        select(Clinic.id, Clinic.name, Clinic.address, ClinicMember.role)
        .join(ClinicMember, ClinicMember.clinic_id == Clinic.id)
        .where(ClinicMember.user_id == user.id)
        .order_by(Clinic.name, Clinic.id)
    ).mappings()
    return [ClinicInfo.model_validate(row) for row in rows]


@router.post("/", response_model=ClinicInfo, status_code=status.HTTP_201_CREATED)
def create_clinic(data: ClinicCreate, db: Db, user: CurrentUser):
    clinic = Clinic(name=data.name)
    db.add(clinic)
    db.flush()
    result = ClinicInfo(id=clinic.id, name=clinic.name, role="manager")
    member = ClinicMember(clinic_id=clinic.id, user_id=user.id, role=result.role)
    db.add(member)
    log_event(db, member, "Создание клиники")
    db.commit()
    return result


@router.post("/{clinic_id}/invitations", response_model=InviteResponse, status_code=status.HTTP_201_CREATED)
def invite_employee(data: InviteCreate, db: Db, member: Membership):
    require_role(member, "manager")
    token = token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=3)
    db.add(ClinicInvitation(
        token_hash=sha256(token.encode()).hexdigest(),
        clinic_id=member.clinic_id,
        email=str(data.email).casefold(),
        role=data.role,
        expires_at=expires,
    ))
    log_event(db, member, "Приглашение сотрудника")
    db.commit()
    return InviteResponse(token=token, expires_at=expires)


@router.post("/join", response_model=ClinicInfo)
def accept_invitation(data: InviteAccept, db: Db, user: CurrentUser):
    db.execute(select(User.id).where(User.id == user.id).with_for_update()).scalar_one()
    invite = db.get(ClinicInvitation, sha256(data.token.encode()).hexdigest(), with_for_update=True)
    now = datetime.now(UTC)
    if not invite or invite.accepted_at is not None or invite.expires_at <= now or user.email.casefold() != invite.email:
        raise HTTPException(404, "Приглашение недействительно для этого аккаунта.")

    clinic = db.get(Clinic, invite.clinic_id)
    member = db.get(ClinicMember, (clinic.id, user.id))
    if member is None:
        member = ClinicMember(clinic_id=clinic.id, user_id=user.id, role=invite.role)
        db.add(member)
    log_event(db, member, "Вход по приглашению")
    invite.accepted_at = now
    result = ClinicInfo(id=clinic.id, name=clinic.name, role=member.role)
    db.commit()
    return result


@router.get("/{clinic_id}/doctors", response_model=list[ClinicDoctor])
def list_doctors(db: Db, member: Membership):
    require_role(member, "manager", "receptionist")
    return active_doctors(db, member.clinic_id)


def active_doctors(db: Db, clinic_id: int):
    rows = db.execute(
        select(User.id, func.coalesce(User.full_name, User.email).label("name"))
        .join(ClinicMember, ClinicMember.user_id == User.id)
        .where(ClinicMember.clinic_id == clinic_id, ClinicMember.role == "doctor", User.is_active)
        .order_by("name", User.id)
    ).mappings()
    return [ClinicDoctor.model_validate(row) for row in rows]


@router.get("/{clinic_id}/patients", response_model=list[RegistryPatient])
def list_registry(db: Db, member: Membership):
    require_role(member, "manager", "receptionist")
    return db.scalars(
        select(ClinicPatient).where(ClinicPatient.clinic_id == member.clinic_id)
        .order_by(ClinicPatient.full_name, ClinicPatient.id)
    ).all()


@router.post("/{clinic_id}/patients", response_model=RegistryPatient, status_code=status.HTTP_201_CREATED)
def register_patient(data: RegistryPatientCreate, db: Db, member: Membership):
    require_role(member, "manager", "receptionist")
    patient = ClinicPatient(clinic_id=member.clinic_id, **data.model_dump())
    db.add(patient)
    db.flush()
    log_event(db, member, "Создание карты пациента", patient.id)
    db.commit()
    db.refresh(patient)
    return patient


@router.get("/{clinic_id}/events")
def clinic_events(db: Db, member: Membership, before: int | None = Query(None, gt=0)):
    require_role(member, "manager")
    query = select(
        ClinicEvent.id, ClinicEvent.action, ClinicEvent.object_id, ClinicEvent.created_at,
        ClinicEvent.actor_id, func.coalesce(User.full_name, User.email).label("actor"),
    ).join(User, User.id == ClinicEvent.actor_id).where(ClinicEvent.clinic_id == member.clinic_id)
    if before is not None:
        query = query.where(ClinicEvent.id < before)
    rows = db.execute(query.order_by(ClinicEvent.id.desc()).limit(26)).mappings().all()
    return {"events": rows[:25], "more": len(rows) > 25}
