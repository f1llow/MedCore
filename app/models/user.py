
from sqlalchemy import BigInteger, Boolean, Column, DateTime, Integer, String
from sqlalchemy.sql import func

from app.database.connection import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    session_version = Column(Integer, nullable=False, server_default="0")
    otp_secret = Column(String(256))
    otp_recovery = Column(String(64))
    otp_step = Column(BigInteger)
    otp_failures = Column(Integer, nullable=False, server_default="0")
    otp_blocked_until = Column(DateTime(timezone=True))

    @property
    def two_factor(self):
        return self.otp_secret is not None
