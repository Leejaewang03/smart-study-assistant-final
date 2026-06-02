def chunk_pages(pages, chunk_size=800, overlap=150):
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