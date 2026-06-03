from sqlalchemy import Column, Integer, String, Text, DateTime, Boolean, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class ChatSession(Base):
    """하나의 문서에 대한 대화 묶음.

    document_id는 일부러 ForeignKey를 걸지 않는다. 문서를 삭제해도 과거 대화 기록은
    남겨둘 수 있게 하기 위한 설계다.
    """

    __tablename__ = "chat_sessions"

    id = Column(Integer, primary_key=True, index=True)
    # 인증 도입 전까지는 nullable. users.id 연결.
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    # document_id 는 문서 삭제와 독립적으로 세션을 남길 수 있게 FK 를 걸지 않는다.
    document_id = Column(Integer, nullable=True, index=True)
    title = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = relationship("User", back_populates="sessions")
    messages = relationship(
        "ChatMessage",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="ChatMessage.id",
    )


class ChatMessage(Base):
    """사용자/AI가 주고받은 실제 메시지.

    sources에는 답변이 참고한 PDF 페이지 목록을 JSON 문자열로 저장해
    나중에 대화 기록을 다시 열어도 출처 버튼을 복원할 수 있다.
    """

    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer, ForeignKey("chat_sessions.id"), nullable=False, index=True
    )
    role = Column(String(20), nullable=False)        # 'user' | 'assistant'
    content = Column(Text, nullable=False)
    sources = Column(Text, nullable=True)            # JSON 직렬화된 출처 목록
    used_vision = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    session = relationship("ChatSession", back_populates="messages")
