from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class DocumentChunk(Base):
    """청크 메타데이터. 실제 임베딩 벡터는 Chroma 에 저장되고,
    이 테이블은 청크의 원문/페이지/순서/벡터 id 를 RDB 에서 추적한다."""

    __tablename__ = "document_chunks"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(
        Integer, ForeignKey("documents.id"), nullable=False, index=True
    )
    filename = Column(String(255), nullable=False)
    page = Column(Integer, nullable=False)
    chunk_index = Column(Integer, nullable=False)
    content = Column(Text, nullable=False)
    # Chroma 벡터 id 와 매칭 ("{filename}_page_{page}_chunk_{chunk_index}")
    vector_id = Column(String(500), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    document = relationship("Document", back_populates="chunks")
