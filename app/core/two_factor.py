import base64
import hashlib
import hmac
import io
import secrets
from datetime import UTC, datetime, timedelta

import pyotp
import qrcode
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException
from qrcode.image.svg import SvgPathFillImage
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.user import User


def cipher(purpose: str) -> Fernet:
    key = hmac.digest(settings.SECRET_KEY.encode(), purpose.encode(), "sha256")
    return Fernet(base64.urlsafe_b64encode(key))


def enrollment(user: User):
    secret = pyotp.random_base32()
    uri = pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name="MedCore")
    image = io.BytesIO()
    qrcode.make(uri, image_factory=SvgPathFillImage).save(image)
    recovery = secrets.token_hex(16)
    payload = f"{user.id}:{user.session_version}:{secret}:{recovery}".encode()
    return {
        "ticket": cipher("enrollment").encrypt(payload).decode(),
        "secret": secret,
        "recovery": recovery,
        "qr": base64.b64encode(image.getvalue()).decode(),
    }


def enable(user: User, ticket: str, code: str):
    try:
        raw = cipher("enrollment").decrypt(ticket.encode(), ttl=600)
    except InvalidToken:
        raise HTTPException(400, "Запросите новый QR-код.")
    owner, version, secret, recovery = raw.decode().split(":")
    if user.two_factor or owner != str(user.id) or version != str(user.session_version):
        raise HTTPException(409, "Настройки изменились. Обновите страницу.")
    now = datetime.now(UTC)
    otp = pyotp.TOTP(secret)
    if not code.isascii() or not otp.verify(code, for_time=now):
        raise HTTPException(400, "Проверьте код приложения.")
    user.otp_recovery = hashlib.sha256(recovery.encode()).hexdigest()
    user.otp_secret = cipher("totp").encrypt(secret.encode()).decode()
    user.otp_step = otp.timecode(now)
    user.session_version += 1


def disable(user: User):
    user.otp_secret = user.otp_recovery = user.otp_step = None
    user.session_version += 1


def check_code(db: Session, user: User, code: str | None):
    if not code:
        raise HTTPException(403, "Введите код из приложения или резервный код.")
    now = datetime.now(UTC)
    if user.otp_blocked_until and user.otp_blocked_until > now:
        raise HTTPException(429, "Слишком много попыток. Подождите минуту.")
    digest = hashlib.sha256(code.encode()).hexdigest()
    if hmac.compare_digest(digest, user.otp_recovery):
        disable(user)
    else:
        try:
            secret = cipher("totp").decrypt(user.otp_secret.encode()).decode()
        except InvalidToken:
            raise HTTPException(409, "Используйте резервный код.")
        otp = pyotp.TOTP(secret)
        step = otp.timecode(now)
        if step <= user.otp_step or not code.isascii() or not otp.verify(code, for_time=now):
            user.otp_failures += 1
            if user.otp_failures >= 5:
                user.otp_blocked_until = now + timedelta(minutes=1)
                user.otp_failures = 0
            db.commit()
            raise HTTPException(403, "Введите новый код из приложения или резервный код.")
        user.otp_step = step
    user.otp_failures = 0
    user.otp_blocked_until = None
