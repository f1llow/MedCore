from datetime import date
from typing import Annotated, Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, StringConstraints, Field, model_validator


ClinicRole = Literal["manager", "receptionist", "doctor"]
EmployeeRole = Literal["receptionist", "doctor"]
VisitStatus = Literal["scheduled", "completed", "cancelled"]


class ClinicCreate(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class ClinicInfo(BaseModel):
    id: int
    name: str
    role: ClinicRole
    address: str | None = None


class InviteCreate(BaseModel):
    email: EmailStr
    role: EmployeeRole


class InviteResponse(BaseModel):
    token: str
    expires_at: AwareDatetime


class InviteAccept(BaseModel):
    token: Annotated[str, StringConstraints(strip_whitespace=True, min_length=32, max_length=100)]


class RegistryPatientCreate(BaseModel):
    full_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    birth_date: date | None = None


class RegistryPatient(RegistryPatientCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int


class ClinicDoctor(BaseModel):
    id: int
    name: str


class VisitFields(BaseModel):
    doctor_id: int = Field(gt=0)
    patient_id: int = Field(gt=0)
    starts_at: AwareDatetime
    ends_at: AwareDatetime

    @model_validator(mode="after")
    def check_time(self) -> Self:
        if self.ends_at <= self.starts_at:
            raise ValueError("Окончание приёма должно быть позже начала.")
        return self


class VisitUpdate(VisitFields):
    status: Literal["scheduled", "cancelled"]


class VisitComplete(BaseModel):
    patient_report: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)] | None = None
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class Visit(VisitFields):
    id: int
    patient_name: str
    doctor_name: str
    arrived_at: AwareDatetime | None
    started_at: AwareDatetime | None
    status: VisitStatus
    summary: str | None = None
    patient_report: str | None = None


class PatientVisitHistory(BaseModel):
    can_read_documents: bool
    patient: RegistryPatient
    visits: list[Visit]
    total: int


class DoctorWorkload(ClinicDoctor):
    scheduled: int
    completed: int
    cancelled: int
