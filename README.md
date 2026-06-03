# Smart Study Assistant

PDF 기반 RAG 학습 보조 서비스.

사용자가 PDF 교재를 업로드하면 RAG(Retrieval-Augmented Generation)로 문서 내용을 검색하고, GPT가 **문서 근거에만 기반해** 질문에 답합니다. 이미지·표·도식 질문에는 필요한 페이지에만 Vision API를 호출하는 **Lazy Vision** 구조로 비용을 절감합니다.

> 이 저장소는 팀 베이스 [Leejaewang03/smart-study-assistant](https://github.com/Leejaewang03/smart-study-assistant) 위에서 데이터 전처리·기능 고도화를 진행한 버전입니다. (프론트엔드는 Next.js 틀 대신 React + Vite 구현 사용)

---

## 주요 기능

- **JWT 로그인 / 회원가입** — bcrypt 비밀번호 해시 + JWT 토큰 인증
- **계정별 데이터 분리** — 문서·채팅이 사용자별로 격리되어 본인 것만 보임
- **PDF 업로드 → 텍스트 추출 → Chunking → 임베딩 → ChromaDB 저장**
- **RAG 질의응답** — 문서 근거 기반 답변, 모르는 내용은 추측하지 않음
- **대화 기억** — 세션 단위로 직전 대화 문맥을 이어서 답변
- **스트리밍 응답** — 토큰 단위 실시간 출력 (SSE)
- **출처 페이지 제공 + 원문 바로 이동** — 답변이 인용한 페이지로 PDF 뷰어 점프
- **Lazy Vision** — 이미지/표/도식 질문 시에만 Vision API 호출, 결과 캐싱
- **문서 라이브러리** — 검색·정렬·썸네일·용량/업로드 시간 표시, 삭제
- **다크 모드** + 반응형 UI

---

## 기술 스택

| 영역 | 사용 기술 |
|------|-----------|
| Frontend | React 18 + Vite + TypeScript + Tailwind CSS + React Router |
| Backend | FastAPI + SQLAlchemy + LangChain |
| 인증 | PyJWT + bcrypt |
| AI | OpenAI GPT-4o-mini, sentence-transformers (`intfloat/multilingual-e5-small`) |
| Vector DB | ChromaDB (LangChain `langchain-chroma`) |
| Database | MySQL (Docker, 포트 3307) |
| Storage | 로컬 (`backend/uploads`) |

---

## 처리 흐름

### PDF 처리

```
PDF 업로드(로그인 필요)
  → 디스크 저장 (u{user_id}_파일명 으로 계정별 격리)
  → 텍스트 추출 (PyMuPDF)
  → 페이지 이미지 렌더링
  → Chunking
  → e5 임베딩 (passage 접두어)
  → ChromaDB 저장 (metadata: filename, user_id, page)
```

### 질문 처리

```
질문(로그인 필요)
  → 이미지/표/도식 질문인지 판단
  → e5 임베딩(query 접두어)으로 관련 chunk 검색 (filename + user_id 필터)
  → 이미지 질문이면 해당 page_visual 확인 → vision_summary 없으면 Vision 호출 후 캐싱
  → 텍스트 context + vision context를 GPT에 전달
  → (스트리밍) 토큰 단위 답변 + 실제 인용한 페이지만 출처로 제공
```

---

## 차별점

1. **문서 근거 RAG** — 단순 챗봇이 아니라 업로드한 PDF만 근거로 답해 hallucination 감소
2. **답변마다 출처 페이지 제공** + PDF 뷰어 원문 바로 이동
3. **Lazy Vision** — 이미지 질문 시에만 Vision API 호출, summary 캐싱으로 재사용
4. **로컬 임베딩(e5)** — 임베딩 비용 절감, query/passage 접두어로 한국어 검색 품질 개선
5. **계정별 분리** — JWT 인증 기반으로 사용자마다 문서·대화 격리

---

## 실행 방법

### 1. MySQL + Flyway (Docker)

```bash
docker compose up -d mysql          # MySQL 실행 (포트 3307)
docker compose run --rm flyway      # DB 마이그레이션 적용

docker compose down                 # 종료
docker compose down -v              # DB 완전 초기화
```

> 기존 `create_all()` 기반 개발 DB에서 전환하는 경우에는 테이블 구조가 맞지 않을 수 있습니다.
> 개발 데이터가 필요 없다면 `docker compose down -v` 후 다시 마이그레이션을 적용하세요.

### 2. Backend (FastAPI)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1            # macOS/Linux: source venv/bin/activate

pip install -r requirements.txt

uvicorn main:app --reload --port 8000
```

API 문서: http://127.0.0.1:8000/docs

### 3. Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev               # http://localhost:5173
```

---

## 환경 변수 (`backend/.env`)

```env
OPENAI_API_KEY=YOUR_OPENAI_API_KEY
DATABASE_URL=mysql+pymysql://smart_user:smart_password@localhost:3307/smart_study
JWT_SECRET=충분히-긴-랜덤-문자열
JWT_EXPIRE_MINUTES=10080
```

> `.env`, `venv/`, `uploads/`, `chroma_db/` 는 `.gitignore` 로 커밋에서 제외됩니다.

---

## 주요 API

| 메서드 | 경로 | 설명 |
|--------|------|------|
| POST | `/auth/signup` | 회원가입 (토큰 발급) |
| POST | `/auth/login` | 로그인 (토큰 발급) |
| GET | `/auth/me` | 내 정보 (토큰 필요) |
| POST | `/documents/upload` | PDF 업로드 (토큰 필요) |
| GET | `/documents` | 내 문서 목록 (검색·정렬) |
| DELETE | `/documents/{id}` | 문서 삭제 |
| POST | `/chat/sessions` | 대화 세션 생성 |
| POST | `/chat/ask` | 질문 (단발) |
| POST | `/chat/ask/stream` | 질문 (스트리밍, SSE) |

인증이 필요한 엔드포인트는 `Authorization: Bearer <token>` 헤더를 사용합니다.

---

## 참고

- 임베딩 모델/벡터 스토어를 e5 + LangChain Chroma 로 교체했기 때문에, 기존에 다른 설정으로 올린 PDF는 **재업로드(재인덱싱)** 가 필요합니다.
- MySQL 스키마는 Flyway 마이그레이션(`db/migration`)으로 관리합니다.
- ChromaDB(`backend/chroma_db`)는 PDF 청크 임베딩 저장소이며, 임베딩 모델이나 청크 정책 변경 시 삭제 후 PDF 재업로드로 재인덱싱합니다.
