from sqlalchemy import Column, Integer, String, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class PageVisual(Base):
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