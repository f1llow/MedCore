from datetime import date, datetime

from pydantic import BaseModel, ConfigDict


class PatientCreate(BaseModel):
    full_name: str
    birth_date: date | None = None
    gender: str | None = None


class PatientResponse(BaseModel):
    id: int
    full_name: str
    birth_date: date | None
    gender: str | None
    created_at: datetime | None

    model_config = ConfigDict(from_attributes=True)
