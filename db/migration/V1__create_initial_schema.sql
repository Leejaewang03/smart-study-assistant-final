-- Smart Study Assistant 초기 MySQL 스키마.
-- Flyway가 이 파일을 한 번만 실행해 팀원/교수 시연 환경의 DB 구조를 동일하게 맞춘다.

-- 사용자 계정과 JWT 인증에 필요한 비밀번호 해시를 저장한다.
CREATE TABLE users (
    id INT NOT NULL AUTO_INCREMENT,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NULL,
    display_name VARCHAR(100) NULL,
    created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY ix_users_email (email),
    KEY ix_users_id (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 업로드된 PDF의 원본 파일 경로와 처리 결과 요약을 저장한다.
-- 실제 PDF 파일은 uploads/ 디렉터리에, 검색 벡터는 ChromaDB에 저장된다.
CREATE TABLE documents (
    id INT NOT NULL AUTO_INCREMENT,
    user_id INT NOT NULL,
    filename VARCHAR(255) NOT NULL,
    filepath VARCHAR(500) NOT NULL,
    total_pages INT NOT NULL,
    total_chunks INT NOT NULL,
    created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY ix_documents_id (id),
    KEY ix_documents_user_id (user_id),
    CONSTRAINT fk_documents_user_id
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- RAG 출처 추적용 청크 메타데이터.
-- content는 사람이 확인할 수 있는 원문 조각이고, vector_id는 ChromaDB의 벡터 id와 매칭된다.
CREATE TABLE document_chunks (
    id INT NOT NULL AUTO_INCREMENT,
    document_id INT NOT NULL,
    filename VARCHAR(255) NOT NULL,
    page INT NOT NULL,
    chunk_index INT NOT NULL,
    content TEXT NOT NULL,
    vector_id VARCHAR(500) NULL,
    created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY ix_document_chunks_id (id),
    KEY ix_document_chunks_document_id (document_id),
    KEY ix_document_chunks_vector_id (vector_id),
    CONSTRAINT fk_document_chunks_document_id
        FOREIGN KEY (document_id) REFERENCES documents (id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Lazy Vision 캐시 테이블.
-- 페이지 이미지는 업로드 때 렌더링하지만, vision_summary는 이미지 질문이 들어온 뒤 최초 1회만 채운다.
CREATE TABLE page_visuals (
    id INT NOT NULL AUTO_INCREMENT,
    document_id INT NOT NULL,
    filename VARCHAR(255) NOT NULL,
    page INT NOT NULL,
    image_path VARCHAR(500) NOT NULL,
    nearby_text VARCHAR(3000) NULL,
    vision_summary VARCHAR(3000) NULL,
    created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY ix_page_visuals_id (id),
    KEY ix_page_visuals_document_id (document_id),
    CONSTRAINT fk_page_visuals_document_id
        FOREIGN KEY (document_id) REFERENCES documents (id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 문서별 대화 세션.
-- document_id에는 FK를 걸지 않는다. 문서가 삭제되어도 과거 대화 기록은 남길 수 있게 하기 위함이다.
CREATE TABLE chat_sessions (
    id INT NOT NULL AUTO_INCREMENT,
    user_id INT NULL,
    document_id INT NULL,
    title VARCHAR(255) NULL,
    created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY ix_chat_sessions_id (id),
    KEY ix_chat_sessions_user_id (user_id),
    KEY ix_chat_sessions_document_id (document_id),
    CONSTRAINT fk_chat_sessions_user_id
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 세션 안의 사용자/AI 메시지 기록.
-- 화면 복원에는 전체 메시지를 사용하고, LLM 프롬프트에는 최근 일부만 넣어 비용을 제한한다.
CREATE TABLE chat_messages (
    id INT NOT NULL AUTO_INCREMENT,
    session_id INT NOT NULL,
    role VARCHAR(20) NOT NULL,
    content TEXT NOT NULL,
    sources TEXT NULL,
    used_vision BOOLEAN NULL DEFAULT FALSE,
    created_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY ix_chat_messages_id (id),
    KEY ix_chat_messages_session_id (session_id),
    CONSTRAINT fk_chat_messages_session_id
        FOREIGN KEY (session_id) REFERENCES chat_sessions (id)
        ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
