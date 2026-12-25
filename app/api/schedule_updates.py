"""Schedule invalidations for the single API process used by MedCore."""

import asyncio
from threading import Lock

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials

from app.core.clinic_access import Db, get_membership
from app.core.dependencies import get_current_user
from app.models import ClinicVisit
from app.models.clinic import PatientAccess


router = APIRouter()
Topic = tuple[str, int] | tuple[str, int, int]
_listeners: dict[asyncio.Event, tuple[Topic, asyncio.AbstractEventLoop]] = {}
_lock = Lock()


def commit_visit(db: Db, visit: ClinicVisit, previous: tuple[int, int] | None = None):
    topics = {("clinic", visit.clinic_id), ("doctor", visit.clinic_id, visit.doctor_id), ("card", visit.patient_id)}
    if previous:
        topics.update({("doctor", visit.clinic_id, previous[0]), ("card", previous[1])})
    db.commit()
    # Sync handlers run on worker threads. Coalesce bursts until the socket catches up.
    with _lock:
        for event, (topic, loop) in _listeners.items():
            if topic in topics:
                loop.call_soon_threadsafe(event.set)


def authorize(db: Db, token: str, scope: str, resource_id: int) -> Topic:
    try:
        user = get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db)
        if scope == "clinics":
            member = get_membership(resource_id, db, user)
            if member.role == "doctor":
                return ("doctor", resource_id, user.id)
            return ("clinic", resource_id)
        if scope == "cards":
            access = db.get(PatientAccess, resource_id)
            if access and access.user_id == user.id:
                return ("card", resource_id)
        raise HTTPException(403)
    finally:
        db.rollback()


@router.websocket("/updates/{scope}/{resource_id}")
async def updates(socket: WebSocket, scope: str, resource_id: int, db: Db):
    await socket.accept()
    event = asyncio.Event()
    disconnected = None
    try:
        token = await asyncio.wait_for(socket.receive_text(), timeout=5)
        topic = await run_in_threadpool(authorize, db, token, scope, resource_id)
        with _lock:
            _listeners[event] = (topic, asyncio.get_running_loop())
        await socket.send_text("ready")
        disconnected = asyncio.create_task(socket.receive())
        while True:
            changed = asyncio.create_task(event.wait())
            try:
                await asyncio.wait((changed, disconnected), timeout=30, return_when=asyncio.FIRST_COMPLETED)
            finally:
                changed.cancel()
            if disconnected.done():
                return
            if await run_in_threadpool(authorize, db, token, scope, resource_id) != topic:
                raise HTTPException(403)
            if event.is_set():
                event.clear()
                await socket.send_text("refresh")
    except (HTTPException, TimeoutError):
        await socket.close(code=4403)
    except WebSocketDisconnect:
        pass
    finally:
        with _lock:
            _listeners.pop(event, None)
        if disconnected:
            disconnected.cancel()
