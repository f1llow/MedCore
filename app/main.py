
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.api.documents import router as documents_router
from app.api.billing import router as billing_router
from app.api.auth import router as auth_router
from app.api.patients import router as patients_router
from app.api.medical_records import router as records_router
from app.api.agent import router as agent_router
from app.api.statistics import router as statistics_router
from app.api.appointments import router as appointments_router
from app.api.timeline import router as timeline_router
from app.api.portal import router as portal_router
from app.api.branches import router as branches_router
from app.api.clinics import router as clinics_router
from app.api.schedule_updates import router as updates_router
from app.api.clinic_schedule import router as clinic_schedule_router

app = FastAPI(
    title=settings.APP_NAME,
    description="AI-powered medical assistant",
    version=settings.APP_VERSION,
    debug=settings.DEBUG
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(billing_router)
app.include_router(documents_router)
app.include_router(patients_router)
app.include_router(records_router)
app.include_router(agent_router)
app.include_router(statistics_router)
app.include_router(appointments_router)
app.include_router(timeline_router)
app.include_router(clinics_router)
app.include_router(branches_router)
app.include_router(portal_router)
app.include_router(clinic_schedule_router)
app.include_router(updates_router)


@app.get("/")
async def root():
    return {
        "message": "Welcome to MedCore",
        "status": "running",
        "version": settings.APP_VERSION
    }


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": settings.APP_NAME
    }
