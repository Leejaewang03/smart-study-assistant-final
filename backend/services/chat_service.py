"""PDF RAG 답변 생성 서비스.

핵심 흐름:
1. 질문을 검색용 쿼리로 정리하고 ChromaDB에서 관련 청크를 찾는다.
2. 질문이 이미지/표/도식 관련이면 필요한 페이지만 Vision API로 분석한다.
3. Vision 분석 결과는 page_visuals.vision_summary에 캐싱해 같은 페이지 중복 비용을 줄인다.
4. 텍스트 근거 + 이미지 분석 + 최근 대화 문맥을 합쳐 GPT 답변을 생성한다.
"""

import os
import re
import base64

from dotenv import load_dotenv
from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AuthenticationError,
    OpenAI,
    OpenAIError,
    RateLimitError,
)

from langchain_openai import ChatOpenAI
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser

from services.vector_service import search_similar_chunks
from models.page_visual import PageVisual
from models.document import Document

load_dotenv()

# Vision(이미지 분석)은 멀티모달 입력이라 OpenAI 클라이언트를 직접 사용한다. (Lazy Vision)
client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))

# 답변 생성(RAG)은 LangChain ChatOpenAI 로 처리한다.
llm = ChatOpenAI(
    model="gpt-4o-mini",
    temperature=0.2,
    api_key=os.getenv("OPENAI_API_KEY"),
)

# 시스템 메시지 + 사용자 프롬프트. ({prompt} 자리에 들어가는 값의 중괄호는 재파싱되지 않아 안전)
answer_prompt = ChatPromptTemplate.from_messages([
    ("system", "너는 신뢰도 높은 PDF 기반 학습 보조 AI다."),
    ("human", "{prompt}"),
])

answer_chain = answer_prompt | llm | StrOutputParser()


def public_ai_error_message(exc: Exception) -> str:
    """OpenAI/LangChain errors often include sensitive request details.

    Return a short message that can be safely shown to the frontend.
    """
    error_text = str(exc).lower()

    if isinstance(exc, AuthenticationError) or "invalid_api_key" in error_text:
        return (
            "OpenAI API 키가 올바르지 않습니다. "
            "backend/.env의 OPENAI_API_KEY를 새 키로 교체한 뒤 서버를 재시작하세요."
        )

    if isinstance(exc, RateLimitError):
        return "OpenAI 사용 한도 또는 요청 제한에 걸렸습니다. 잠시 후 다시 시도하세요."

    if isinstance(exc, (APIConnectionError, APITimeoutError)):
        return "OpenAI 서버에 연결하지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요."

    if isinstance(exc, (APIStatusError, OpenAIError)):
        return "OpenAI 응답 처리 중 오류가 발생했습니다. API 키와 사용 가능 모델을 확인하세요."

    return "AI 답변 생성 중 오류가 발생했습니다."


def is_ai_service_error(exc: Exception) -> bool:
    error_text = str(exc).lower()
    return isinstance(exc, OpenAIError) or "openai" in error_text or "api key" in error_text


def needs_vision(question: str) -> bool:
    """질문 문구만 보고 Vision API가 필요한지 간단히 판별한다."""
    keywords = [
        "그림", "이미지", "도식", "표", "차트", "그래프",
        "화면", "페이지", "슬라이드", "흐름도", "구조도",
        "설명해줘", "보여줘", "분석해줘"
    ]

    return any(keyword in question for keyword in keywords)


def extract_page_number_from_question(question: str):
    match = re.search(r"(\d+)\s*페이지", question)

    if match:
        return int(match.group(1))

    match = re.search(r"p\.?\s*(\d+)", question.lower())

    if match:
        return int(match.group(1))

    return None


def encode_image_to_base64(image_path: str):
    with open(image_path, "rb") as image_file:
        return base64.b64encode(image_file.read()).decode("utf-8")


def build_context_from_results(results):
    # results 는 LangChain Document 리스트.
    context_blocks = []
    sources = []
    seen_pages = set()

    for doc in results:
        meta = doc.metadata or {}
        filename = meta.get("filename")
        page = meta.get("page")

        context_blocks.append(
            f"[출처: {filename} p.{page}]\n{doc.page_content}"
        )

        # 출처는 페이지 단위로 중복 제거한다. (같은 페이지 청크가 여러 개여도 한 번만 표시)
        key = (filename, page)
        if key in seen_pages:
            continue
        seen_pages.add(key)

        sources.append({
            "filename": filename,
            "page": page,
            "chunk_index": meta.get("chunk_index"),
            "file_url": f"/uploads/{filename}",
            "page_url": f"/uploads/{filename}#page={page}"
        })

    return "\n\n".join(context_blocks), sources


def get_target_pages_from_sources(question: str, sources):
    """Vision을 호출할 대상 페이지를 고른다.

    사용자가 "1페이지"처럼 명시하면 해당 페이지만 분석하고, 명시하지 않으면
    텍스트 검색 결과 상위 페이지 중 최대 3개만 분석해 비용을 제한한다.
    """
    explicit_page = extract_page_number_from_question(question)

    if explicit_page:
        return [explicit_page]

    pages = []

    for source in sources:
        page = source.get("page")

        if page and page not in pages:
            pages.append(page)

    return pages[:3]


def analyze_page_visual_if_needed(db, document_id: int, page: int):
    """페이지 이미지 분석을 필요할 때만 수행한다.

    이미 vision_summary가 있으면 OpenAI Vision을 다시 호출하지 않고 DB 캐시를 반환한다.
    비어 있을 때만 페이지 PNG를 base64로 인코딩해 Vision API에 보낸 뒤 결과를 저장한다.
    """
    page_visual = (
        db.query(PageVisual)
        .filter(PageVisual.document_id == document_id)
        .filter(PageVisual.page == page)
        .first()
    )

    if not page_visual:
        return None

    if page_visual.vision_summary:
        return {
            "page": page,
            "vision_summary": page_visual.vision_summary,
            "cached": True
        }

    base64_image = encode_image_to_base64(page_visual.image_path)

    # 이 지점이 실제 Vision API 비용이 발생하는 부분이다.
    # 아래에서 summary를 저장하므로 같은 document_id/page 조합은 다음 질문부터 캐시를 쓴다.
    response = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {
                "role": "system",
                "content": "너는 PDF 페이지 이미지를 분석하는 교육용 AI다."
            },
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": """
이 PDF 페이지 이미지를 학습자가 이해하기 쉽게 분석해줘.

다음 내용을 중심으로 정리해:
1. 페이지의 핵심 주제
2. 표, 그림, 도식, 흐름도가 있다면 그 의미
3. 텍스트만으로는 놓칠 수 있는 시각적 정보
4. 학습자가 이해해야 할 핵심 개념

답변은 한국어로 간결하게 작성해.
"""
                    },
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:image/png;base64,{base64_image}"
                        }
                    }
                ]
            }
        ],
        temperature=0.2
    )

    summary = response.choices[0].message.content

    page_visual.vision_summary = summary
    db.commit()
    db.refresh(page_visual)

    return {
        "page": page,
        "vision_summary": summary,
        "cached": False
    }


def build_vision_context(db, document_id: int, question: str, sources):
    """선택된 페이지들의 Vision 요약을 프롬프트에 넣을 텍스트 블록으로 만든다."""
    target_pages = get_target_pages_from_sources(question, sources)

    vision_results = []

    for page in target_pages:
        result = analyze_page_visual_if_needed(
            db=db,
            document_id=document_id,
            page=page
        )

        if result:
            vision_results.append(result)

    if not vision_results:
        return "", []

    vision_blocks = []

    for result in vision_results:
        vision_blocks.append(
            f"[페이지 이미지 분석: p.{result['page']}]\n{result['vision_summary']}"
        )

    return "\n\n".join(vision_blocks), vision_results


def build_history_text(history):
    if not history:
        return ""

    lines = []
    for message in history:
        role = message.get("role")
        content = message.get("content", "")
        speaker = "사용자" if role == "user" else "AI"
        lines.append(f"{speaker}: {content}")

    return "\n".join(lines)


# 검색 임베딩을 흐리는 군더더기 표현. 
# 핵심어 위주로 남겨 검색 정확도를 높인다. (needs_vision 은 원문으로 판단하므로 영향 없음)
SEARCH_STOPWORDS = [
    "에 대해서", "에 대해", "에 관해서", "에 관해", "에 관하여",
    "설명해줘", "설명해 줘", "설명해주세요", "알려줘", "알려 줘",
    "말해줘", "정리해줘", "보여줘", "분석해줘", "뭐야", "무엇이야",
]


def normalize_search_query(text: str) -> str:
    cleaned = text
    for word in SEARCH_STOPWORDS:
        cleaned = cleaned.replace(word, " ")
    cleaned = " ".join(cleaned.split())
    # 군더더기만 빼서 비면 원문을 그대로 쓴다.
    return cleaned if cleaned else text


# 동적 top_k 설정. 문서 페이지 수에 비례해 검색 개수를 정한다.
# (5페이지면 적게, 100페이지면 많이 — 단 비용/문맥 보호를 위해 상·하한을 둠)
DEFAULT_TOP_K = 6   # 문서 정보를 모를 때(단발 질문 등) 기본값
MIN_TOP_K = 4       # 너무 적어 핵심 청크가 누락되는 것 방지
MAX_TOP_K = 20      # 분류형 질문(여러 하위 종류)이 흩어져 있어도 함께 회수되도록


def compute_top_k(document) -> int:
    if document is None:
        return DEFAULT_TOP_K

    # 페이지 1장당 청크 1개 정도를 기준으로 검색량을 잡는다.
    pages = document.total_pages or 0
    top_k = max(MIN_TOP_K, pages)
    top_k = min(top_k, MAX_TOP_K)

    # 실제 보유 청크 수보다 많이 요청할 필요는 없다.
    if document.total_chunks:
        top_k = min(top_k, document.total_chunks)

    return top_k


def extract_cited_pages(answer: str) -> list[int]:
    """답변 본문에서 GPT가 인용한 페이지 번호를 등장 순서대로 추출한다.
    ("p.81", "p. 83", "81페이지" 등)"""
    pages: list[int] = []

    for match in re.finditer(r"p\.?\s*(\d+)", answer, flags=re.IGNORECASE):
        page = int(match.group(1))
        if page not in pages:
            pages.append(page)

    for match in re.finditer(r"(\d+)\s*페이지", answer):
        page = int(match.group(1))
        if page not in pages:
            pages.append(page)

    return pages


def filter_sources_to_cited(answer: str, sources, filename: str | None):
    """검색 후보 전체 대신, 답변이 실제로 인용한 페이지만 출처로 남긴다.
    인용했지만 검색 결과에 없던 페이지도 링크로 만들어 추가한다."""
    cited_pages = extract_cited_pages(answer)
    if not cited_pages:
        return sources

    by_page = {s.get("page"): s for s in sources}
    fallback_filename = filename or (sources[0]["filename"] if sources else None)

    result = []
    for page in cited_pages:
        if page in by_page:
            result.append(by_page[page])
        elif fallback_filename:
            result.append({
                "filename": fallback_filename,
                "page": page,
                "chunk_index": None,
                "file_url": f"/uploads/{fallback_filename}",
                "page_url": f"/uploads/{fallback_filename}#page={page}",
            })

    return result


def prepare_answer(question: str, db=None, document_id: int | None = None, history=None):
    """검색 + Vision + 프롬프트 조립까지 수행한다. (생성 직전 단계)
    answer_question(일반)과 스트리밍이 공통으로 사용한다."""
    # 후속 질문("그럼 그 구조의 문제점은?")은 단독으로는 검색이 약하므로
    # 직전 사용자 질문을 검색 쿼리에 함께 포함해 관련 chunk 회수율을 높인다.
    search_query = normalize_search_query(question)

    if history:
        prev_user_questions = [
            m.get("content", "") for m in history if m.get("role") == "user"
        ]
        if prev_user_questions:
            prev = normalize_search_query(prev_user_questions[-1])
            search_query = f"{prev} {search_query}"

    # 현재 문서 정보로 검색 범위(top_k)와 대상(filename)을 정한다.
    document = None
    if db is not None and document_id is not None:
        document = (
            db.query(Document)
            .filter(Document.id == document_id)
            .first()
        )

    top_k = compute_top_k(document)
    filename = document.filename if document else None
    # 검색을 문서 소유자(계정)로 한정해 다른 사용자의 청크가 섞이지 않게 한다.
    user_id = document.user_id if document else None

    search_results = search_similar_chunks(
        search_query,
        top_k=top_k,
        filename=filename,
        user_id=user_id,
    )

    text_context, sources = build_context_from_results(search_results)

    # 이미지 관련 질문이 아닐 때는 Vision API를 호출하지 않고 텍스트 RAG만 사용한다.
    use_vision = needs_vision(question)

    vision_context = ""
    vision_sources = []

    if use_vision and db is not None and document_id is not None:
        # Lazy Vision: 필요한 질문이 들어온 순간에만 페이지 이미지를 분석한다.
        vision_context, vision_sources = build_vision_context(
            db=db,
            document_id=document_id,
            question=question,
            sources=sources
        )

    history_text = build_history_text(history)

    prompt = f"""
너는 PDF 기반 학습 보조 AI야.

아래 제공된 PDF 검색 결과만 근거로 답변해.
이미지 분석 결과가 제공된 경우에는 텍스트 근거와 이미지 분석 결과를 함께 참고해.
이전 대화가 있으면, 사용자의 후속 질문("그럼 그건?", "그 구조의 문제점은?" 등)이
직전 대화의 무엇을 가리키는지 파악해서 문맥을 이어서 답변해.
모르는 내용이면 추측하지 말고 "PDF에서 확인할 수 없습니다."라고 말해.

[이전 대화]
{history_text if history_text else "이전 대화 없음"}

[PDF 텍스트 검색 결과]
{text_context}

[PDF 페이지 이미지 분석 결과]
{vision_context if vision_context else "이미지 분석 결과 없음"}

[사용자 질문]
{question}

답변 규칙:
1. 한국어로 답변해.
2. 문서 내용에 근거해서 설명해.
3. 이미지/표/도식 질문이면 시각 자료의 의미를 함께 설명해.
4. "~종류/분류/구분" 처럼 분류를 묻는 질문이면, 검색 결과에 등장하는 하위 종류를
   하나도 빠뜨리지 말고 모두 정리해. 한 종류만 설명하고 끝내지 마.
   (큰 분류가 여러 개면 전부 다뤄.)
5. 마지막에 참고한 페이지를 정리해.
"""

    return {
        "prompt": prompt,
        "sources": sources,
        "vision_sources": vision_sources,
        "use_vision": use_vision,
        "filename": filename,
    }


def answer_question(question: str, db=None, document_id: int | None = None, history=None):
    prep = prepare_answer(question, db, document_id, history)

    answer = answer_chain.invoke({"prompt": prep["prompt"]})

    # 검색 후보 전체가 아니라, 답변이 실제 인용한 페이지만 출처로 남긴다.
    cited_sources = filter_sources_to_cited(answer, prep["sources"], prep["filename"])

    return {
        "question": question,
        "used_vision": prep["use_vision"],
        "answer": answer,
        "sources": cited_sources,
        "vision_sources": prep["vision_sources"],
    }


def stream_answer_tokens(prompt: str):
    """LangChain LCEL 체인으로 답변을 토큰 단위로 스트리밍한다."""
    for chunk in answer_chain.stream({"prompt": prompt}):
        if chunk:
            yield chunk
