
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints


class MedicalRecordCreate(BaseModel):
    record_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    description: str | None = None


class MedicalRecordUpdate(MedicalRecordCreate):
    pass


class MedicalRecordResponse(BaseModel):
    id: int
    patient_id: int
    record_type: str
    title: str
    description: str | None
    created_at: datetime | None

    model_config = ConfigDict(from_attributes=True)
