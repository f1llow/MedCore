
import re


REQUIRED_SECTIONS = [
    "ОСНОВНЫЕ ЖАЛОБЫ",
    "ВОЗМОЖНЫЕ ПРИЧИНЫ",
    "УТОЧНЯЮЩИЕ ВОПРОСЫ",
    "РЕКОМЕНДУЕМЫЙ СПЕЦИАЛИСТ",
    "ТРЕВОЖНЫЕ ПРИЗНАКИ",
    "ОБЩИЕ РЕКОМЕНДАЦИИ",
]

FORBIDDEN_PHRASES = [
    "ослабленный иммунитет",
    "невзгоды в работе",
    "ослабление организма из-за простуды",
]


class AnalysisValidationError(Exception):
    """Ошибка проверки качества ответа медицинской модели."""
    pass


def normalize_text(text: str) -> str:
    text = text.upper().replace("Ё", "Е")
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def validate_analysis(analysis: str) -> tuple[bool, list[str]]:
    errors = []

    if not isinstance(analysis, str) or not analysis.strip():
        return False, ["Ответ модели пустой"]

    normalized = normalize_text(analysis)

    # Проверяем наличие всех шести заголовков.
    for section in REQUIRED_SECTIONS:
        if normalize_text(section) not in normalized:
            errors.append(f"Отсутствует раздел: {section}")

    # Проверяем запрещённые формулировки.
    lower_analysis = normalize_text(analysis)

    for phrase in FORBIDDEN_PHRASES:
        if normalize_text(phrase) in lower_analysis:
            errors.append(
                f"Обнаружена нежелательная формулировка: {phrase}"
            )

    # Проверяем минимальную длину ответа.
    if len(analysis.strip()) < 200:
        errors.append("Ответ слишком короткий")

    # Проверяем завершённость последней строки.
    last_line = analysis.strip().splitlines()[-1].strip()

    if last_line.endswith(("-", ":", ",")):
        errors.append("Последняя строка выглядит незавершённой")

    return len(errors) == 0, errors
