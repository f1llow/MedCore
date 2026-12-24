from typing import Annotated

from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database.connection import get_db
from app.models import ClinicMember, User
from app.models.clinic import ClinicEvent
from app.schemas.clinic import ClinicRole


Db = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def get_membership(clinic_id: int, db: Db, user: CurrentUser) -> ClinicMember:
    member = db.get(ClinicMember, (clinic_id, user.id))
    if member is None:
        raise HTTPException(404, "Клиника не найдена.")
    return member


Membership = Annotated[ClinicMember, Depends(get_membership)]


def require_role(member: ClinicMember, *roles: ClinicRole) -> None:
    if member.role not in roles:
        raise HTTPException(403, "У вашей роли нет доступа к этому действию.")


def log_event(db: Session, member: ClinicMember, action: str, object_id: int | None = None):
    db.add(ClinicEvent(
        clinic_id=member.clinic_id, actor_id=member.user_id, action=action, object_id=object_id,
    ))
