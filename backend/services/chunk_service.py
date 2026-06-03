"""페이지 텍스트를 RAG 검색 단위로 나누는 서비스."""


def chunk_pages(pages, chunk_size=800, overlap=150):
    """페이지별 텍스트를 일정 길이 청크로 분할한다.

    overlap을 두면 문장이 청크 경계에서 잘려도 앞뒤 문맥이 일부 보존되어
    벡터 검색 시 관련 내용을 더 안정적으로 찾을 수 있다.
    """
    chunks = []

    for page in pages:
        page_number = page["page"]
        text = page["text"]

        if not text or not text.strip():
            continue

        start = 0
        chunk_index = 0

        while start < len(text):
            end = start + chunk_size
            chunk_text = text[start:end]

            chunks.append({
                "text": chunk_text,
                "page": page_number,
                "chunk_index": chunk_index
            })

            chunk_index += 1
            start += chunk_size - overlap

    return chunks
