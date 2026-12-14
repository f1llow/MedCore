
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError
import requests

from app.core.dependencies import get_current_user
from app.core.config import settings
from app.database.connection import get_db
from app.models.user import User
from app.models.ai_consultation import AIConsultation
from app.services.patient_service import get_patient
from app.schemas.agent import (
    SymptomRequest,
    SymptomResponse,
    AIConsultationListResponse,
    AIConsultationDeleteResponse
)
from app.agents.medical_agent import analyze_symptoms
from app.agents.response_validator import AnalysisValidationError


router = APIRouter(
    prefix="/agent",
    tags=["AI Medical Agent"]
)


@router.post("/analyze", response_model=SymptomResponse)
def analyze(
    request: SymptomRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        patient = None

        if request.patient_id is not None:
            patient = get_patient(
                db=db,
                patient_id=request.patient_id,
                user_id=current_user.id
            )

            if patient is None:
                raise HTTPException(
                    status_code=404,
                    detail="Пациент не найден."
                )

        result = analyze_symptoms(request.symptoms)

        consultation = AIConsultation(
            user_id=current_user.id,
            patient_id=patient.id if patient else None,
            symptoms=request.symptoms,
            analysis=result
        )

        db.add(consultation)
        db.commit()
        db.refresh(consultation)

        if settings.N8N_WEBHOOK_URL and settings.N8N_WEBHOOK_SECRET:
            try:
                requests.post(
                    settings.N8N_WEBHOOK_URL,
                    headers={"X-MedCore-Webhook-Secret": settings.N8N_WEBHOOK_SECRET},
                    json={"consultation_id": consultation.id},
                    timeout=5,
                ).raise_for_status()
            except requests.RequestException as exc:
                print(f"n8n notification error: {type(exc).__name__}")

        return SymptomResponse(
            analysis=result
        )

    except HTTPException:
        raise

    except AnalysisValidationError as exc:
        db.rollback()
        print(f"Analysis validation error: {exc}")

        raise HTTPException(
            status_code=502,
            detail="Ответ ИИ не прошёл проверку качества. Повторите запрос."
        )

    except requests.RequestException as exc:
        db.rollback()
        print(f"Ollama connection error: {type(exc).__name__}")

        raise HTTPException(
            status_code=502,
            detail="Не удалось получить ответ от Ollama."
        )

    except (KeyError, ValueError) as exc:
        db.rollback()
        print(f"Ollama response error: {type(exc).__name__}: {exc}")

        raise HTTPException(
            status_code=502,
            detail="Локальная модель вернула ответ в неожиданном формате."
        )

    except SQLAlchemyError as exc:
        db.rollback()
        print(f"Database error: {type(exc).__name__}")

        raise HTTPException(
            status_code=500,
            detail="Не удалось сохранить историю обращения."
        )


@router.get(
    "/history",
    response_model=AIConsultationListResponse,
    summary="История консультаций"
)
def get_consultation_history(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0)
):
    query = db.query(AIConsultation).filter(
        AIConsultation.user_id == current_user.id
    )

    total = query.count()

    consultations = (
        query
        .order_by(AIConsultation.created_at.desc(), AIConsultation.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    return AIConsultationListResponse(
        consultations=consultations,
        total=total
    )


@router.get(
    "/patients/{patient_id}/history",
    response_model=AIConsultationListResponse,
    summary="История консультаций пациента"
)
def get_patient_consultation_history(
    patient_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0)
):
    patient = get_patient(
        db=db,
        patient_id=patient_id,
        user_id=current_user.id
    )

    if patient is None:
        raise HTTPException(
            status_code=404,
            detail="Пациент не найден."
        )

    query = db.query(AIConsultation).filter(
        AIConsultation.user_id == current_user.id,
        AIConsultation.patient_id == patient_id
    )

    total = query.count()

    consultations = (
        query
        .order_by(AIConsultation.created_at.desc(), AIConsultation.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    return AIConsultationListResponse(
        consultations=consultations,
        total=total
    )


@router.delete(
    "/history/{consultation_id}",
    response_model=AIConsultationDeleteResponse,
    summary="Удаление консультации"
)
def delete_consultation(
    consultation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    consultation = db.query(AIConsultation).filter(
        AIConsultation.id == consultation_id,
        AIConsultation.user_id == current_user.id
    ).first()

    if consultation is None:
        raise HTTPException(
            status_code=404,
            detail="Консультация не найдена."
        )

    try:
        db.delete(consultation)
        db.commit()

        return AIConsultationDeleteResponse(
            message="Консультация успешно удалена.",
            consultation_id=consultation_id
        )

    except SQLAlchemyError as exc:
        db.rollback()
        print(f"Database error: {type(exc).__name__}")

        raise HTTPException(
            status_code=500,
            detail="Не удалось удалить консультацию."
        )
