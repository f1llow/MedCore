from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints
from sqlalchemy import func, select

from app.api.schedule_updates import commit_visit
from app.api.clinic_schedule import check_range, find_visit, lock_schedule
from app.core.clinic_access import Db, Membership, log_event, require_role
from app.models import ClinicPatient, ClinicVisit
from app.models.clinic import ClinicService, Invoice


router = APIRouter(prefix="/clinics/{clinic_id}/billing", tags=["Billing"])
Kopecks = Annotated[int, Field(strict=True, gt=0, le=1_000_000_000)]


class ServicePrice(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    price: Kopecks


class Charge(BaseModel):
    service_id: int
    price: Kopecks


@router.get("")
def billing(db: Db, member: Membership, start: AwareDatetime, end: AwareDatetime):
    require_role(member, "manager", "receptionist")
    check_range(start, end)
    services = db.execute(
        select(ClinicService.id, ClinicService.name, ClinicService.price)
        .where(ClinicService.clinic_id == member.clinic_id).order_by(ClinicService.name)
    ).mappings().all()
    visits = db.execute(
        select(
            ClinicVisit.id, ClinicVisit.starts_at, ClinicPatient.full_name,
            Invoice.id.label("invoice_id"), Invoice.amount, Invoice.service_name,
            Invoice.issued_at, Invoice.paid_at,
        ).select_from(ClinicVisit)
        .join(ClinicPatient, ClinicPatient.id == ClinicVisit.patient_id)
        .outerjoin(Invoice, Invoice.visit_id == ClinicVisit.id)
        .where(
            ClinicVisit.clinic_id == member.clinic_id, ClinicVisit.status == "completed",
            ClinicVisit.starts_at >= start, ClinicVisit.starts_at < end,
        ).order_by(ClinicVisit.starts_at.desc(), ClinicVisit.id.desc())
    ).mappings().all()
    revenue = None
    if member.role == "manager":
        revenue = db.scalar(
            select(func.coalesce(func.sum(Invoice.amount), 0)).join(ClinicVisit)
            .where(ClinicVisit.clinic_id == member.clinic_id, Invoice.paid_at >= start, Invoice.paid_at < end)
        )
    return {"services": services, "visits": visits, "revenue": revenue}


@router.put("/services", status_code=204)
def set_price(data: ServicePrice, db: Db, member: Membership):
    require_role(member, "manager")
    lock_schedule(db, member.clinic_id)
    service = db.scalar(select(ClinicService).where(
        ClinicService.clinic_id == member.clinic_id, ClinicService.name == data.name,
    ))
    if service is None:
        service = ClinicService(clinic_id=member.clinic_id, name=data.name)
        db.add(service)
    elif service.price == data.price:
        return
    service.price = data.price
    db.flush()
    log_event(db, member, "Сохранение цены услуги", service.id)
    db.commit()


@router.post("/visits/{visit_id}", status_code=204)
def issue(visit_id: int, data: Charge, db: Db, member: Membership):
    require_role(member, "manager", "receptionist")
    lock_schedule(db, member.clinic_id)
    visit = find_visit(db, member, visit_id)
    if visit.status != "completed":
        raise HTTPException(409, "Счёт доступен после завершения приёма.")
    if db.scalar(select(Invoice.id).where(Invoice.visit_id == visit.id)):
        raise HTTPException(409, "Счёт уже выставлен. Обновите данные.")
    service = db.scalar(select(ClinicService).where(
        ClinicService.clinic_id == member.clinic_id, ClinicService.id == data.service_id,
    ))
    if not service or service.price != data.price:
        raise HTTPException(409, "Прайс-лист изменился. Обновите данные и проверьте сумму.")
    invoice = Invoice(visit_id=visit.id, service_name=service.name, amount=service.price)
    db.add(invoice)
    db.flush()
    log_event(db, member, "Выставление счёта", invoice.id)
    commit_visit(db, visit)


@router.post("/invoices/{invoice_id}/pay", status_code=204)
def mark_paid(invoice_id: int, db: Db, member: Membership):
    require_role(member, "manager", "receptionist")
    invoice = db.scalar(select(Invoice).join(ClinicVisit).where(
        Invoice.id == invoice_id, ClinicVisit.clinic_id == member.clinic_id,
    ).with_for_update())
    if invoice is None:
        raise HTTPException(404, "Счёт не найден.")
    if invoice.paid_at is None:
        invoice.paid_at = datetime.now(UTC)
        log_event(db, member, "Регистрация оплаты счёта", invoice.id)
        commit_visit(db, find_visit(db, member, invoice.visit_id))
