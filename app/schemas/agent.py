
from datetime import datetime

from pydantic import BaseModel, Field, ConfigDict


class SymptomRequest(BaseModel):
    symptoms: str = Field(
        min_length=5,
        max_length=5000,
        description="Описание симптомов пользователя"
    )

    patient_id: int | None = Field(
        default=None,
        description="ID пациента"
    )


class SymptomResponse(BaseModel):
    analysis: str


class AIConsultationResponse(BaseModel):
    id: int
    patient_id: int | None
    symptoms: str
    analysis: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AIConsultationListResponse(BaseModel):
    consultations: list[AIConsultationResponse]
    total: int


class AIConsultationDeleteResponse(BaseModel):
    message: str
    consultation_id: int
