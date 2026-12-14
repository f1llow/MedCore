from typing import Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator


AppointmentStatus = Literal["scheduled", "completed", "cancelled"]


class AppointmentFields(BaseModel):
    patient_id: int = Field(gt=0)
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    status: AppointmentStatus = "scheduled"
    note: str | None = Field(default=None, max_length=400)

    @model_validator(mode="after")
    def check_duration(self) -> Self:
        if self.ends_at <= self.starts_at:
            raise ValueError("Окончание приёма должно быть позже начала.")
        return self


class AppointmentResponse(AppointmentFields):
    id: int
    model_config = ConfigDict(from_attributes=True)
