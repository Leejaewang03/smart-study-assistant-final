from sqlalchemy import Column, Integer, String, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class PageVisual(Base):
    """PDF 페이지 단위 이미지와 Lazy Vision 캐시.

    image_path는 업로드 시 생성된 페이지 PNG 경로이고, vision_summary는 이미지 질문이
    처음 들어왔을 때만 채워진다. 이후 같은 페이지 질문은 이 캐시를 재사용한다.
    """

    __tablename__ = "page_visuals"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(
        Integer, ForeignKey("documents.id"), nullable=False, index=True
    )

    filename = Column(String(255), nullable=False)
    page = Column(Integer, nullable=False)

    image_path = Column(String(500), nullable=False)
    nearby_text = Column(String(3000), nullable=True)

    vision_summary = Column(String(3000), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)

    document = relationship("Document", back_populates="page_visuals")
