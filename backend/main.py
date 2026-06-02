from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from database import engine, Base

from models.document import Document
from routers.document_router import router as document_router
from routers.chat_router import router as chat_router
from routers.auth_router import router as auth_router
#from models.image_block import ImageBlock
from models.page_visual import PageVisual
from models.chat import ChatSession, ChatMessage
from models.user import User
from models.document_chunk import DocumentChunk

app = FastAPI(title="Smart Study Assistant API")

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

Base.metadata.create_all(bind=engine)

app.include_router(auth_router)
app.include_router(document_router)
app.include_router(chat_router)

app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")


@app.get("/")
def root():
    return {"message": "Smart Study Assistant Backend is running"}


@app.get("/health/db")
def db_health_check():
    with engine.connect():
        return {"database": "connected"}