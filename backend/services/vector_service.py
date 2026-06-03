"""벡터 검색 레이어 (LangChain 기반).

- 임베딩: sentence-transformers 의 multilingual-e5-small 을 LangChain Embeddings 로 래핑
  (e5 는 문서에 "passage: ", 질의에 "query: " 접두어 필요)
- 벡터스토어: LangChain 의 Chroma 래퍼 (영속 디렉터리 chroma_db)
"""

from langchain_chroma import Chroma
from langchain_core.embeddings import Embeddings
from langchain_core.documents import Document as LCDocument
from sentence_transformers import SentenceTransformer

CHROMA_PATH = "chroma_db"
COLLECTION_NAME = "documents"

_model: SentenceTransformer | None = None


def get_model() -> SentenceTransformer:
    """임베딩 모델을 최초 사용 시점에 로드한다.

    서버 시작 시 바로 모델을 내려받으면 네트워크 문제로 API 전체가 뜨지 않을 수 있다.
    지연 로딩을 사용하면 문서 업로드/검색 시점에만 모델 초기화 비용을 낸다.
    """
    global _model
    if _model is None:
        _model = SentenceTransformer("intfloat/multilingual-e5-small")
    return _model


class E5Embeddings(Embeddings):
    """e5 모델용 LangChain Embeddings. 문서/질의에 각각 접두어를 붙인다."""

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return get_model().encode([f"passage: {text}" for text in texts]).tolist()

    def embed_query(self, text: str) -> list[float]:
        return get_model().encode([f"query: {text}"]).tolist()[0]


embeddings = E5Embeddings()

vectorstore = Chroma(
    collection_name=COLLECTION_NAME,
    embedding_function=embeddings,
    persist_directory=CHROMA_PATH,
)


def _build_where(filename: str | None, user_id: int | None):
    """filename / user_id 조건을 Chroma where 필터로 조립한다.
    조건이 둘 이상이면 $and 로 묶는다. (계정 간 동일 파일명 격리)"""
    conditions = []
    if filename is not None:
        conditions.append({"filename": filename})
    if user_id is not None:
        conditions.append({"user_id": user_id})

    if not conditions:
        return None
    if len(conditions) == 1:
        return conditions[0]
    return {"$and": conditions}


def save_chunks_to_chroma(
    filename: str, chunks: list, user_id: int | None = None
) -> int:
    """PDF 청크를 ChromaDB에 저장하고 저장된 청크 수를 반환한다."""
    if not chunks:
        return 0

    documents = [
        LCDocument(
            page_content=chunk["text"],
            metadata={
                "filename": filename,
                "user_id": user_id,
                "page": chunk["page"],
                "chunk_index": chunk["chunk_index"],
            },
        )
        for chunk in chunks
    ]

    # filename 은 호출부에서 계정별로 고유한 값(u{id}_원본명)을 넘겨준다.
    ids = [
        f"{filename}_page_{chunk['page']}_chunk_{chunk['chunk_index']}"
        for chunk in chunks
    ]

    vectorstore.add_documents(documents=documents, ids=ids)
    return len(documents)


def search_similar_chunks(
    query: str,
    top_k: int = 3,
    filename: str | None = None,
    user_id: int | None = None,
):
    """유사 청크 검색. LangChain Document 리스트를 반환한다.
    filename / user_id 가 주어지면 해당 범위로 한정한다."""
    where = _build_where(filename, user_id)
    return vectorstore.similarity_search(query, k=top_k, filter=where)


def delete_document_from_chroma(filename: str, user_id: int | None = None) -> int:
    """문서 삭제 시 MySQL 메타데이터와 함께 ChromaDB 벡터도 정리한다."""
    found = vectorstore.get(where=_build_where(filename, user_id))
    ids = found.get("ids", [])
    if ids:
        vectorstore.delete(ids=ids)
    return len(ids)
