import json
import re
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from urllib.parse import quote

import requests
from fastapi import APIRouter, HTTPException, Response, UploadFile
from sqlalchemy import delete, func, select, text
from pydantic import BaseModel, Field
from sqlalchemy.dialects.postgresql import insert

from app.agents.document_chat import answer_question
from app.api.clinic_schedule import assigned_patient
from app.core.clinic_access import CurrentUser, Db
from app.models import ClinicMember, ClinicPatient, Document, DocumentPage, User
from app.models.document import DocumentTurn
from app.models.clinic import PatientAccess


router = APIRouter(prefix="/cards/{patient_id}/documents", tags=["Documents"])
MAX_SIZE = 10 * 1024 * 1024


def check_access(db: Db, user_id: int, patient_id: int):
    owner = db.scalar(select(PatientAccess.user_id).where(PatientAccess.patient_id == patient_id))
    if owner == user_id:
        return
    member = db.scalar(select(ClinicMember).join(
        ClinicPatient, ClinicPatient.clinic_id == ClinicMember.clinic_id,
    ).where(
        ClinicPatient.id == patient_id, ClinicMember.user_id == user_id, ClinicMember.role == "doctor",
    ))
    if not member:
        raise HTTPException(404, "Карта не найдена.")
    assigned_patient(db, member, patient_id)


def extract_pages(raw: bytes, extension: str) -> list[str]:
    try:
        result = subprocess.run(
            [sys.executable, "-m", "app.services.extract_document", extension],
            input=raw, capture_output=True, timeout=150,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(422, "Распознавание заняло слишком много времени. Разделите файл.")
    if result.returncode == 2:
        raise HTTPException(503, "Проверьте установку Tesseract и языков rus и eng.")
    if result.returncode:
        raise HTTPException(422, "Проверьте формат, читаемость и размер документа. Допустимо до 10 страниц.")
    return json.loads(result.stdout)


@router.post("", status_code=201)
def upload(patient_id: int, file: UploadFile, db: Db, user: CurrentUser):
    user_id = user.id
    check_access(db, user_id, patient_id)
    name = Path((file.filename or "").replace("\\", "/")).name.strip()
    extension = Path(name).suffix.lower().lstrip(".")
    if extension not in {"txt", "pdf", "png", "jpg", "jpeg"} or len(name) > 180 or not name.isprintable():
        raise HTTPException(422, "Выберите PDF, PNG, JPEG или TXT с именем до 180 символов.")
    raw = file.file.read(MAX_SIZE + 1)
    if len(raw) > MAX_SIZE:
        raise HTTPException(413, "Максимальный размер файла — 10 МБ.")
    db.rollback()
    pages = extract_pages(raw, extension)
    check_access(db, user_id, patient_id)
    document_id = db.scalar(insert(Document).values(
        patient_id=patient_id, author_id=user_id, name=name,
        original=raw, digest=sha256(raw).hexdigest(),
    ).on_conflict_do_nothing(constraint="unique_patient_file").returning(Document.id))
    if document_id is None:
        raise HTTPException(409, "Этот файл уже есть в карте.")
    db.add_all(DocumentPage(document_id=document_id, number=i, content=text)
               for i, text in enumerate(pages, start=1))
    db.commit()
    return {"id": document_id}


@router.get("")
def documents(patient_id: int, db: Db, user: CurrentUser):
    check_access(db, user.id, patient_id)
    return db.execute(select(
        Document.id, Document.name, Document.created_at, func.count(DocumentPage.number).label("pages"),
    ).join(DocumentPage).where(Document.patient_id == patient_id)
        .group_by(Document.id).order_by(Document.id.desc())).mappings().all()


@router.get("/{document_id}/download")
def download(patient_id: int, document_id: int, db: Db, user: CurrentUser):
    check_access(db, user.id, patient_id)
    row = db.execute(select(Document.name, Document.original).where(
        Document.patient_id == patient_id, Document.id == document_id,
    )).one_or_none()
    if row is None:
        raise HTTPException(404, "Документ не найден.")
    return Response(row.original, media_type="application/octet-stream", headers={
        "Content-Disposition": "attachment; filename*=UTF-8''"+quote(row.name),
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    })


@router.get("/{document_id}/pages/{number}")
def page(patient_id: int, document_id: int, number: int, db: Db, user: CurrentUser):
    check_access(db, user.id, patient_id)
    content = db.scalar(select(DocumentPage.content).join(Document).where(
        Document.patient_id == patient_id, Document.id == document_id, DocumentPage.number == number,
    ))
    if content is None:
        raise HTTPException(404, "Страница не найдена.")
    return {"text": content}


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)


def context_window(marked: str) -> str:
    # PostgreSQL's word-based excerpt can drop trailing numbers such as a room or date.
    clean = marked.replace("__MC_HIT__", "").replace("__MC_END__", "")
    if len(clean) <= 1400:
        return clean
    positions = []
    removed = 0
    for marker in re.finditer("__MC_HIT__|__MC_END__", marked):
        if marker.group() == "__MC_HIT__":
            positions.append(marker.start() - removed)
        removed += len(marker.group())
    if not positions:
        return clean[:1400] + "…"

    def around(position: int, size: int) -> str:
        left = min(max(0, position - size // 3), len(clean) - size)
        right = left + size
        return ("…" if left else "") + clean[left:right] + ("…" if right < len(clean) else "")

    if positions[-1] - positions[0] > 900:
        return around(positions[0], 700) + "\n" + around(positions[-1], 700)
    return around((positions[0] + positions[-1]) // 2, 1400)


def retrieve(db: Db, patient_id: int, query: str, limit: int):
    # Build an OR query only from normalized lexemes, never raw tsquery syntax.
    statement = text("""
        WITH terms AS (
            SELECT to_tsquery('simple', string_agg(quote_literal(term), ' | ')) AS query
            FROM unnest(tsvector_to_array(to_tsvector('russian', :phrase))) AS term
        )
        SELECT d.id AS document_id, d.name, p.number,
               ts_headline('russian', p.content, terms.query,
                   'HighlightAll=true, StartSel=__MC_HIT__, StopSel=__MC_END__') AS excerpt
        FROM document_pages p
        JOIN documents d ON d.id = p.document_id
        CROSS JOIN terms
        WHERE d.patient_id = :patient_id AND to_tsvector('russian', p.content) @@ terms.query
        ORDER BY ts_rank(to_tsvector('russian', p.content), terms.query) DESC, d.id DESC, p.number
        LIMIT :count
    """)
    rows = db.execute(statement, {"phrase": query, "patient_id": patient_id, "count": limit}).mappings()
    return [dict(row, excerpt=context_window(row["excerpt"])) for row in rows]


@router.post("/search")
def search(patient_id: int, data: SearchRequest, db: Db, user: CurrentUser):
    check_access(db, user.id, patient_id)
    return retrieve(db, patient_id, data.query, 20)


def conversation(db: Db, user_id: int, patient_id: int, limit: int):
    rows = db.execute(select(
        DocumentTurn.id, DocumentTurn.question, DocumentTurn.answer, DocumentTurn.sources,
    ).where(
        DocumentTurn.user_id == user_id, DocumentTurn.patient_id == patient_id,
    ).order_by(DocumentTurn.id.desc()).limit(limit)).mappings().all()
    return [dict(row) for row in reversed(rows)]


@router.get("/chat")
def messages(patient_id: int, db: Db, user: CurrentUser):
    check_access(db, user.id, patient_id)
    return conversation(db, user.id, patient_id, 20)


@router.delete("/chat", status_code=204)
def clear_chat(patient_id: int, db: Db, user: CurrentUser):
    check_access(db, user.id, patient_id)
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
    db.execute(delete(DocumentTurn).where(
        DocumentTurn.user_id == user.id, DocumentTurn.patient_id == patient_id,
    ))
    db.commit()


@router.post("/chat")
def ask(patient_id: int, data: SearchRequest, db: Db, user: CurrentUser):
    user_id = user.id
    check_access(db, user_id, patient_id)
    question = data.query.strip()
    if not question:
        raise HTTPException(422, "Введите вопрос.")
    history = conversation(db, user_id, patient_id, 3)
    sources = retrieve(db, patient_id, question, 4)
    followup = question.casefold().startswith(("а ", "и ", "там ", "когда", "где", "уточни", "повтори", "что ещё"))
    if not sources and history and followup:
        sources = history[-1]["sources"]
    if not sources:
        raise HTTPException(422, "Совпадений нет. Уточните вопрос словами из документа.")
    db.rollback()
    try:
        answer = answer_question(question, history, sources)
    except (requests.RequestException, ValueError):
        raise HTTPException(502, "Ollama не ответила. Повторите вопрос или воспользуйтесь поиском.")

    # Reject a stale response if a concurrent request changed or cleared this user's chat.
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    check_access(db, user_id, patient_id)
    if conversation(db, user_id, patient_id, 1) != history[-1:]:
        raise HTTPException(409, "Переписка изменилась. Обновите историю и повторите вопрос.")
    turn = DocumentTurn(patient_id=patient_id, user_id=user_id, question=question, answer=answer, sources=sources)
    db.add(turn)
    db.flush()
    result = {"id": turn.id, "question": question, "answer": answer, "sources": sources}
    db.commit()
    return result
