"""채팅 세션과 PDF 기반 질의응답 API.

세션은 특정 문서와 연결되어 대화 기록을 저장한다. AI 프롬프트에는 전체 기록을 넣지 않고
최근 HISTORY_LIMIT개 메시지만 넣어 토큰 비용을 제한한다. 문서를 다시 열면 기존 최신 세션을
재사용해 이전 대화를 화면에 복원한다.
"""

import json
from datetime import datetime

from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from database import get_db
from models.document import Document
from models.chat import ChatSession, ChatMessage
from models.user import User
from routers.auth_router import get_current_user
from services.chat_service import (
    answer_question,
    prepare_answer,
    stream_answer_tokens,
    filter_sources_to_cited,
    is_ai_service_error,
    public_ai_error_message,
)

router = APIRouter(
    prefix="/chat",
    tags=["chat"]
)

# 답변 시 프롬프트에 포함할 직전 대화 개수
# 화면에는 전체 메시지를 보여주지만, LLM 비용 절감을 위해 프롬프트에는 최근 일부만 넣는다.
HISTORY_LIMIT = 6


class CreateSessionRequest(BaseModel):
    document_id: int | None = None
    title: str | None = None


@router.post("/sessions")
def create_session(
    request: CreateSessionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    title = request.title

    # 세션에 연결할 문서는 반드시 본인 소유여야 한다.
    if request.document_id is not None:
        document = (
            db.query(Document)
            .filter(
                Document.id == request.document_id,
                Document.user_id == current_user.id,
            )
            .first()
        )
        if not document:
            raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")
        # 제목 미지정 시 문서 파일명을 기본 제목으로 사용
        if not title:
            title = document.filename

        # 같은 문서로 다시 들어오면 새 세션을 만들지 않고 최신 세션을 재사용한다.
        # 이 덕분에 "문서 목록 → 채팅 → 문서 목록 → 다시 채팅" 흐름에서 대화가 이어진다.
        existing_session = (
            db.query(ChatSession)
            .filter(
                ChatSession.document_id == request.document_id,
                ChatSession.user_id == current_user.id,
            )
            .order_by(ChatSession.updated_at.desc(), ChatSession.id.desc())
            .first()
        )
        if existing_session:
            return {
                "id": existing_session.id,
                "document_id": existing_session.document_id,
                "title": existing_session.title,
            }

    session = ChatSession(
        user_id=current_user.id,
        document_id=request.document_id,
        title=title,
    )

    db.add(session)
    db.commit()
    db.refresh(session)

    return {
        "id": session.id,
        "document_id": session.document_id,
        "title": session.title,
    }


@router.get("/sessions/{session_id}/messages")
def get_session_messages(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # 본인 세션인지 확인한다.
    session = (
        db.query(ChatSession)
        .filter(
            ChatSession.id == session_id,
            ChatSession.user_id == current_user.id,
        )
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="세션을 찾을 수 없습니다.")

    messages = (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.id.asc())
        .all()
    )

    return [
        # 프론트는 이 응답을 그대로 말풍선 목록으로 복원한다.
        {
            "id": message.id,
            "role": message.role,
            "content": message.content,
            "sources": json.loads(message.sources) if message.sources else [],
            "used_vision": message.used_vision,
            "created_at": message.created_at,
        }
        for message in messages
    ]


class AskRequest(BaseModel):
    question: str
    conversation_id: int | None = None
    document_id: int | None = None  # 하위호환: 세션 없이 단발 질문도 허용


@router.post("/ask")
def ask_question(
    request: AskRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session, document_id, history = _load_session_and_history(
        request, db, current_user
    )

    try:
        result = answer_question(
            question=request.question,
            db=db,
            document_id=document_id,
            history=history,
        )
    except Exception as exc:  # noqa: BLE001
        if is_ai_service_error(exc):
            raise HTTPException(
                status_code=502, detail=public_ai_error_message(exc)
            ) from exc
        raise

    # 대화 세션이면 질문/답변을 모두 저장해 다음 질문의 문맥으로 사용한다.
    if session is not None:
        db.add(ChatMessage(
            session_id=session.id,
            role="user",
            content=request.question,
        ))
        db.add(ChatMessage(
            session_id=session.id,
            role="assistant",
            content=result.get("answer", ""),
            sources=json.dumps(result.get("sources", []), ensure_ascii=False),
            used_vision=result.get("used_vision", False),
        ))
        session.updated_at = datetime.utcnow()
        db.commit()

        result["session_id"] = session.id

    return result


def _load_session_and_history(request: "AskRequest", db: Session, current_user: User):
    """conversation_id 로 세션과 직전 대화 history 를 불러온다. (ask/stream 공용)
    세션·문서 모두 본인 소유인지 확인한다."""
    session = None
    document_id = request.document_id

    if request.conversation_id is not None:
        session = (
            db.query(ChatSession)
            .filter(
                ChatSession.id == request.conversation_id,
                ChatSession.user_id == current_user.id,
            )
            .first()
        )
        if not session:
            raise HTTPException(status_code=404, detail="세션을 찾을 수 없습니다.")
        document_id = session.document_id

    # 세션 없이 document_id 만 넘어온 경우에도 본인 문서인지 확인한다.
    if document_id is not None:
        document = (
            db.query(Document)
            .filter(Document.id == document_id, Document.user_id == current_user.id)
            .first()
        )
        if not document:
            raise HTTPException(status_code=404, detail="문서를 찾을 수 없습니다.")

    history = []
    if session is not None:
        previous = (
            db.query(ChatMessage)
            .filter(ChatMessage.session_id == session.id)
            .order_by(ChatMessage.id.asc())
            .all()
        )
        # DB에는 전체 기록을 보존하지만, LLM 입력에는 최근 메시지만 사용한다.
        # 오래된 대화까지 매번 보내면 토큰 비용과 응답 지연이 커진다.
        recent = previous[-HISTORY_LIMIT:]
        history = [
            {"role": message.role, "content": message.content}
            for message in recent
        ]

    return session, document_id, history


@router.post("/ask/stream")
def ask_question_stream(
    request: AskRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session, document_id, history = _load_session_and_history(
        request, db, current_user
    )

    # 검색 + Vision + 프롬프트 조립 (스트리밍 시작 전에 완료)
    try:
        prep = prepare_answer(
            question=request.question,
            db=db,
            document_id=document_id,
            history=history,
        )
    except Exception as exc:  # noqa: BLE001
        if is_ai_service_error(exc):
            raise HTTPException(
                status_code=502, detail=public_ai_error_message(exc)
            ) from exc
        raise

    def sse(obj) -> str:
        return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n"

    def event_stream():
        # SSE는 HTTP 연결을 유지하면서 meta/token/done 이벤트를 순서대로 보낸다.
        # 프론트는 token 이벤트를 받을 때마다 말풍선을 이어 붙여 실시간 출력처럼 보여준다.
        # 먼저 Vision 사용 여부를 알린다.
        yield sse({"type": "meta", "used_vision": prep["use_vision"]})

        full = ""
        try:
            for token in stream_answer_tokens(prep["prompt"]):
                full += token
                yield sse({"type": "token", "text": token})
        except Exception as exc:  # noqa: BLE001
            yield sse({"type": "error", "message": public_ai_error_message(exc)})
            return

        # 답변이 실제 인용한 페이지만 출처로 남긴다.
        cited = filter_sources_to_cited(full, prep["sources"], prep["filename"])

        session_id = None
        if session is not None:
            db.add(ChatMessage(
                session_id=session.id,
                role="user",
                content=request.question,
            ))
            db.add(ChatMessage(
                session_id=session.id,
                role="assistant",
                content=full,
                sources=json.dumps(cited, ensure_ascii=False),
                used_vision=prep["use_vision"],
            ))
            session.updated_at = datetime.utcnow()
            db.commit()
            session_id = session.id

        yield sse({
            "type": "done",
            "sources": cited,
            "used_vision": prep["use_vision"],
            "session_id": session_id,
        })

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
