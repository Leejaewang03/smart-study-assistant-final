"""SQLAlchemy DB 연결 설정.

실제 테이블 생성/변경은 Flyway 마이그레이션이 담당한다. 이 파일은 FastAPI 요청마다
MySQL 세션을 열고 닫는 공통 의존성(get_db)과 ORM 모델들이 공유하는 Base만 제공한다.
"""

import os
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

load_dotenv(dotenv_path=Path(__file__).resolve().parent / ".env")

DATABASE_URL = os.getenv("DATABASE_URL")

# DATABASE_URL이 없으면 SQLAlchemy 내부 오류가 모호하게 발생하므로 시작 단계에서 명확히 중단한다.
if not DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL is not set. Create backend/.env and add "
        "DATABASE_URL=mysql+pymysql://smart_user:smart_password@localhost:3307/smart_study"
    )

engine = create_engine(DATABASE_URL, echo=True)

# 요청 처리 중에는 같은 Session 객체를 사용하고, 요청이 끝나면 반드시 close한다.
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

Base = declarative_base()


def get_db():
    """FastAPI Depends에서 사용하는 DB 세션 generator."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
