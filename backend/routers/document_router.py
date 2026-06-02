import os
import shutil
from datetime import datetime

from fastapi import APIRouter, UploadFile, File, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models.document import Document
from models.document_chunk import DocumentChunk
from models.user import User
from services.chunk_service import chunk_pages
from services.vector_service import save_chunks_to_chroma, search_similar_chunks
from models.page_visual import PageVisual
from services.pdf_service import extract_text_from_pdf, render_pdf_pages_to_images
from services.vector_service import delete_document_from_chroma
from routers.auth_router import get_current_user
router = APIRouter(
    prefix="/documents",
    tags=["documents"]
)

UPLOAD_DIR = "uploads"

os.makedirs(UPLOAD_DIR, exist_ok=True)


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # 계정별로 같은 파일명을 올릴 수 있으므로 디스크 경로에 user_id 를 붙여 충돌을 막는다.
    stored_name = f"u{current_user.id}_{file.filename}"
    file_path = f"{UPLOAD_DIR}/{stored_name}"

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    pages = extract_text_from_pdf(file_path)
    chunks = chunk_pages(pages)

    saved_chunk_count = save_chunks_to_chroma(
        filename=stored_name,
        chunks=chunks,
        user_id=current_user.id,
    )

    document = Document(
        user_id=current_user.id,
        filename=stored_name,
        filepath=file_path,
        total_pages=len(pages),
        total_chunks=len(chunks)
    )

    db.add(document)
    db.commit()
    db.refresh(document)

    # 청크 메타데이터를 RDB 에도 저장한다. (벡터=Chroma, 메타=document_chunks)
    for chunk in chunks:
        db.add(DocumentChunk(
            document_id=document.id,
            filename=stored_name,
            page=chunk["page"],
            chunk_index=chunk["chunk_index"],
            content=chunk["text"],
            vector_id=f"{stored_name}_page_{chunk['page']}_chunk_{chunk['chunk_index']}",
        ))

    page_visuals = render_pdf_pages_to_images(

        pdf_path=file_path,

        filename=stored_name,

        pages_text=pages

    )

    saved_page_visual_count = 0

    for visual in page_visuals:

        page_visual = PageVisual(

            document_id=document.id,

            filename=visual["filename"],

            page=visual["page"],

            image_path=visual["image_path"],

            nearby_text=visual["nearby_text"],

            vision_summary=None

        )

        db.add(page_visual)

        saved_page_visual_count += 1

    db.commit()
    return {
        "id": document.id,
        "filename": document.filename,
        "filepath": document.filepath,
        "file_url": f"/uploads/{stored_name}",
        "total_pages": document.total_pages,
        "total_chunks": document.total_chunks,
        "page_visuals": saved_page_visual_count,
        "saved_chunks": saved_chunk_count,
        
        "preview_pages": pages[:3]
    }


def _file_size_bytes(filepath: str | None) -> int | None:
    if filepath and os.path.exists(filepath):
        return os.path.getsize(filepath)
    return None


def _thumbnail_url(db: Session, document_id: int) -> str | None:
    # 1페이지 렌더 이미지를 썸네일로 재사용한다.
    thumb = (
        db.query(PageVisual)
        .filter(PageVisual.document_id == document_id)
        .order_by(PageVisual.page.asc())
        .first()
    )
    if not thumb or not thumb.image_path:
        return None
    # 저장 경로(uploads\page_images\...)를 정적 URL(/uploads/...)로 변환
    return "/" + thumb.image_path.replace("\\", "/")


@router.get("")
def get_documents(
    q: str | None = None,                # 파일명 검색어
    sort: str = "recent",                # recent | name | size
    order: str = "desc",                 # asc | desc
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # 본인 소유 문서만 조회한다.
    query = db.query(Document).filter(Document.user_id == current_user.id)

    if q:
        query = query.filter(Document.filename.ilike(f"%{q}%"))

    documents = query.all()

    result = [
        {
            "id": doc.id,
            "filename": doc.filename,
            "file_url": f"/uploads/{doc.filename}",
            "thumbnail_url": _thumbnail_url(db, doc.id),
            "total_pages": doc.total_pages,
            "total_chunks": doc.total_chunks,
            "file_size": _file_size_bytes(doc.filepath),
            "created_at": doc.created_at,
        }
        for doc in documents
    ]

    reverse = order != "asc"
    if sort == "name":
        result.sort(key=lambda d: (d["filename"] or "").lower(), reverse=reverse)
    elif sort == "size":
        result.sort(key=lambda d: d["file_size"] or 0, reverse=reverse)
    else:  # recent (created_at 기준)
        result.sort(
            key=lambda d: d["created_at"] or datetime.min, reverse=reverse
        )

    return result


@router.get("/search")
def search_documents(
    query: str,
    current_user: User = Depends(get_current_user),
):
    results = search_similar_chunks(query, user_id=current_user.id)

    # LangChain Document → JSON 직렬화 가능한 형태로 변환
    return [
        {"content": doc.page_content, "metadata": doc.metadata}
        for doc in results
    ]

@router.get("/{document_id}/page-visuals")
def get_document_page_visuals(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # 본인 소유 문서인지 먼저 확인한다.
    document = (
        db.query(Document)
        .filter(Document.id == document_id, Document.user_id == current_user.id)
        .first()
    )
    if not document:
        raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")

    visuals = (
        db.query(PageVisual)
        .filter(PageVisual.document_id == document_id)
        .order_by(PageVisual.page.asc())
        .all()
    )
    return visuals

@router.delete("/{document_id}")
def delete_document(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    document = (
        db.query(Document)
        .filter(Document.id == document_id, Document.user_id == current_user.id)
        .first()
    )

    if not document:
        raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")

    # 이미지 파일은 ORM cascade 가 지우지 못하므로 직접 삭제한다.
    for visual in document.page_visuals:
        if visual.image_path and os.path.exists(visual.image_path):
            os.remove(visual.image_path)

    if document.filepath and os.path.exists(document.filepath):
        os.remove(document.filepath)

    deleted_chunks = delete_document_from_chroma(document.filename, document.user_id)

    # page_visuals / document_chunks 행은 cascade 로 함께 삭제된다.
    db.delete(document)
    db.commit()

    return {
        "message": "문서가 삭제되었습니다.",
        "document_id": document_id,
        "deleted_chunks": deleted_chunks
    }