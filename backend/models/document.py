from sqlalchemy import Column, Integer, String, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class Document(Base):
    """업로드된 PDF 문서 메타데이터.

    원본 파일은 로컬 uploads/에 저장하고, 이 테이블은 소유자와 파일 경로,
    페이지/청크 수 같은 조회용 정보를 관리한다.
    """

    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    # 문서 소유자. 계정별로 문서를 분리한다.
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    filepath = Column(String(500), nullable=False)
    total_pages = Column(Integer, nullable=False)
    total_chunks = Column(Integer, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    owner = relationship("User", back_populates="documents")

    # 문서에 딸린 청크/페이지이미지. 문서 삭제 시 함께 정리된다.
    chunks = relationship(
        "DocumentChunk", back_populates="document", cascade="all, delete-orphan"
    )
    page_visuals = relationship(
        "PageVisual", back_populates="document", cascade="all, delete-orphan"
    )
