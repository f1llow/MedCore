from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field

from app.core import two_factor
from app.core.security import verify_password, create_access_token

from app.database.connection import get_db
from app.core.dependencies import get_current_user
from app.schemas.user import UserCreate, UserResponse
from app.schemas.auth import TokenResponse, LoginRequest
from app.services.user_service import create_user, authenticate_user
from app.models.user import User

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(user_data: UserCreate, db: Session = Depends(get_db)):
    user = create_user(db, user_data)

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким email уже зарегистрирован"
        )

    return user


@router.post("/login", response_model=TokenResponse)
def login(login_data: LoginRequest, db: Session = Depends(get_db)):
    user = authenticate_user(
        db,
        login_data.email,
        login_data.password
    )

    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль",
            headers={"WWW-Authenticate": "Bearer"}
        )

    db.refresh(user, with_for_update=True)
    if not user.is_active:
        raise HTTPException(401, "Аккаунт заблокирован.")
    if user.two_factor:
        two_factor.check_code(db, user, login_data.code)
    token = create_access_token(str(user.id), version=user.session_version)
    db.commit()

    return {
        "access_token": token,
        "token_type": "bearer"
    }


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


class PasswordCheck(BaseModel):
    password: str


class FactorChange(PasswordCheck):
    code: str = Field(min_length=1, max_length=64)
    ticket: str | None = Field(None, max_length=512)


def confirm_password(user: User, password: str, db: Session):
    version = user.session_version
    db.refresh(user, with_for_update=True)
    if user.session_version != version or not verify_password(password, user.hashed_password):
        raise HTTPException(403, "Проверьте пароль и повторите вход.")


@router.post("/two-factor/setup")
def setup(data: PasswordCheck, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    confirm_password(user, data.password, db)
    if user.two_factor:
        raise HTTPException(409, "Двухфакторный вход уже включён.")
    return two_factor.enrollment(user)


@router.post("/two-factor/change")
def change(data: FactorChange, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    confirm_password(user, data.password, db)
    if data.ticket:
        two_factor.enable(user, data.ticket, data.code)
    elif user.two_factor:
        two_factor.check_code(db, user, data.code)
        if user.two_factor:
            two_factor.disable(user)
    else:
        raise HTTPException(409, "Сначала запросите QR-код.")
    token = create_access_token(str(user.id), version=user.session_version)
    db.commit()
    return {"access_token": token}
