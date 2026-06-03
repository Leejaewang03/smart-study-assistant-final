"""FastAPI 애플리케이션 진입점.

이 파일은 백엔드의 라우터를 조립하고, 프론트엔드가 업로드된 PDF/페이지 이미지를
조회할 수 있도록 정적 파일 경로를 공개한다. DB 테이블 생성은 Flyway가 담당하므로
여기서는 SQLAlchemy create_all()을 호출하지 않는다.
"""

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from database import engine

from routers.document_router import router as document_router
from routers.chat_router import router as chat_router
from routers.auth_router import router as auth_router

app = FastAPI(title="Smart Study Assistant API")

# 개발 환경의 Vite/React 서버에서 FastAPI를 호출할 수 있게 CORS를 허용한다.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(document_router)
app.include_router(chat_router)

# PDF 원본과 렌더링된 페이지 이미지는 uploads/ 아래에 저장되고 URL로 제공된다.
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")


@app.get("/")
def root():
    return {"message": "Smart Study Assistant Backend is running"}


@app.get("/health/db")
def db_health_check():
    # 교수/팀원 시연 시 DB 연결 상태를 빠르게 확인하기 위한 헬스 체크 엔드포인트.
    with engine.connect():
        return {"database": "connected"}
