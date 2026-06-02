from sqlalchemy import Column, Integer, String, DateTime
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    # 인증 도입 시 해시된 비밀번호 저장. (소셜 로그인만 쓸 경우 nullable)
    password_hash = Column(String(255), nullable=True)
    display_name = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    # 한 사용자가 여러 채팅 세션을 가진다.
    sessions = relationship("ChatSession", back_populates="user")
    # 한 사용자가 여러 문서를 소유한다.
    documents = relationship("Document", back_populates="owner")
