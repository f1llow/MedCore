from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import AwareDatetime, StringConstraints
from sqlalchemy import func, select

from app.api.clinic_schedule import check_range, lock_schedule
from app.core.clinic_access import Db, Membership, log_event, require_role
from app.models import Clinic, ClinicMember, ClinicVisit, User
from app.models.clinic import Invoice
from app.schemas.clinic import ClinicCreate


router = APIRouter(prefix="/clinics/{clinic_id}/branches", tags=["Branches"])


class Branch(ClinicCreate):
    address: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]


def network_manager(db, member):
    require_role(member, "manager")
    root_id = db.get(Clinic, member.clinic_id).parent_id or member.clinic_id
    root_member = db.get(ClinicMember, (root_id, member.user_id))
    if not root_member or root_member.role != "manager":
        raise HTTPException(403, "Управление сетью доступно руководителю основной клиники.")
    return root_member


def locations(root_id):
    return (Clinic.id == root_id) | (Clinic.parent_id == root_id)


def save_branch(db, member, data, target_id=None):
    root = network_manager(db, member)
    lock_schedule(db, root.clinic_id)
    rows = db.scalars(select(Clinic).where(locations(root.clinic_id))).all()
    if any(row.id != target_id and row.name.casefold() == data.name.casefold() for row in rows):
        raise HTTPException(409, "Такое название уже есть в сети.")
    if target_id is None:
        branch = Clinic(parent_id=root.clinic_id, **data.model_dump())
        db.add(branch)
        db.flush()
        manager = ClinicMember(clinic_id=branch.id, user_id=root.user_id, role="manager")
        db.add(manager)
        log_event(db, manager, "Открытие филиала", branch.id)
        log_event(db, root, "Создание филиала", branch.id)
    else:
        branch = next((row for row in rows if row.id == target_id), None)
        manager = db.get(ClinicMember, (target_id, root.user_id))
        if not branch or not manager or manager.role != "manager":
            raise HTTPException(404, "Филиал не найден.")
        branch.name, branch.address = data.name, data.address
        log_event(db, manager, "Изменение названия и адреса", branch.id)
    result = {"id": branch.id, "name": branch.name, "address": branch.address}
    db.commit()
    return result


@router.post("", status_code=201)
def create_branch(data: Branch, db: Db, member: Membership):
    return save_branch(db, member, data)


@router.put("/{target_id}")
def update_branch(target_id: int, data: Branch, db: Db, member: Membership):
    return save_branch(db, member, data, target_id)


@router.get("")
def dashboard(db: Db, member: Membership, start: AwareDatetime, end: AwareDatetime):
    root = network_manager(db, member)
    check_range(start, end)
    clinics = db.scalars(
        select(Clinic).join(ClinicMember, ClinicMember.clinic_id == Clinic.id)
        .where(locations(root.clinic_id), ClinicMember.user_id == root.user_id, ClinicMember.role == "manager")
        .order_by(Clinic.parent_id.is_not(None), Clinic.name, Clinic.id)
    ).all()
    branches = {c.id: dict(id=c.id, name=c.name, address=c.address, staff=[],
                           scheduled=0, completed=0, cancelled=0, revenue=0, unpaid=0) for c in clinics}
    staff = db.execute(
        select(ClinicMember.clinic_id, User.id, func.coalesce(User.full_name, User.email), ClinicMember.role)
        .join(User, User.id == ClinicMember.user_id)
        .where(ClinicMember.clinic_id.in_(branches.keys()), User.is_active)
        .order_by(ClinicMember.role, User.full_name, User.id)
    )
    for clinic_id, user_id, name, role in staff:
        branches[clinic_id]["staff"].append(dict(id=user_id, name=name, role=role))

    # Visit counts and outstanding invoices follow the visit date. Payments follow the receipt date.
    visit = ClinicVisit
    period = (visit.starts_at >= start) & (visit.starts_at < end)
    paid = (Invoice.paid_at >= start) & (Invoice.paid_at < end)
    metrics = db.execute(
        select(visit.clinic_id,
               *(func.count().filter(period & (visit.status == status)).label(status)
                 for status in ("scheduled", "completed", "cancelled")),
               func.coalesce(func.sum(Invoice.amount).filter(paid), 0).label("revenue"),
               func.coalesce(func.sum(Invoice.amount).filter(period & Invoice.paid_at.is_(None)), 0).label("unpaid"))
        .outerjoin(Invoice, Invoice.visit_id == visit.id)
        .where(visit.clinic_id.in_(branches.keys()), period | paid).group_by(visit.clinic_id)
    ).mappings()
    for row in metrics:
        branches[row["clinic_id"]].update({k: v for k, v in row.items() if k != "clinic_id"})
    return {"root_id": root.clinic_id, "branches": list(branches.values())}
