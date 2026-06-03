// 백엔드(FastAPI) 호출 모음. 베이스 URL은 .env 의 VITE_API_BASE 로 설정한다.
import type { Source } from '../types/chat';
import { getToken, clearAuth } from './auth';

export const API_BASE =
  import.meta.env.VITE_API_BASE ?? 'http://127.0.0.1:8000';

// 저장된 JWT 를 Authorization 헤더로 만든다. 토큰이 없으면 빈 객체.
function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// 저장 파일명은 계정 격리를 위해 "u{id}_원본명" 형태다. 화면 표시는 접두어를 떼고 보여준다.
export function displayFilename(name: string): string {
  return name.replace(/^u\d+_/, '');
}

export interface UploadResult {
  id: number;
  filename: string;
  file_url: string;
  total_pages: number;
  total_chunks: number;
  saved_chunks: number;
  page_visuals: number;
}

export interface SessionResult {
  id: number;
  document_id: number | null;
  title: string | null;
}

export interface StoredChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  sources: Source[];
  used_vision: boolean;
  created_at: string;
}

export interface AskResult {
  question: string;
  used_vision: boolean;
  answer: string;
  sources: Source[];
  vision_sources: unknown[];
  session_id?: number;
}

// 공통 응답 처리: 실패 시 서버가 준 detail 메시지를 우선 사용해 에러를 던진다.
async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    // 토큰 만료/무효 → 저장된 인증 정보를 비우고 로그인으로 돌려보낸다.
    if (res.status === 401) {
      clearAuth();
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    const text = await res.text().catch(() => '');
    let message = text || res.statusText;
    try {
      const body = JSON.parse(text);
      if (body?.detail) {
        message =
          typeof body.detail === 'string'
            ? body.detail
            : JSON.stringify(body.detail);
      }
    } catch {
      // detail JSON 이 아니면 원문 그대로 사용
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

// ── 인증 (JWT) ──
export interface AuthUser {
  id: number;
  email: string;
  display_name: string | null;
}

export interface AuthResult {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

// 회원가입. 성공 시 토큰과 사용자 정보를 돌려준다.
export async function signup(
  email: string,
  password: string,
  displayName?: string,
): Promise<AuthResult> {
  const res = await fetch(`${API_BASE}/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      display_name: displayName ?? null,
    }),
  });
  return handle<AuthResult>(res);
}

// 로그인. 성공 시 토큰과 사용자 정보를 돌려준다.
export async function login(
  email: string,
  password: string,
): Promise<AuthResult> {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return handle<AuthResult>(res);
}

// 토큰으로 현재 사용자 정보를 조회한다.
export async function fetchMe(token: string): Promise<AuthUser> {
  const res = await fetch(`${API_BASE}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return handle<AuthUser>(res);
}

// PDF 업로드 → 텍스트추출/청킹/임베딩/페이지이미지까지 백엔드가 처리한다.
export async function uploadDocument(file: File): Promise<UploadResult> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/documents/upload`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  return handle<UploadResult>(res);
}

// 대화 세션 생성. 이후 질문에 이 id(conversation_id)를 넘겨 대화를 기억시킨다.
export async function createSession(
  documentId: number,
): Promise<SessionResult> {
  const res = await fetch(`${API_BASE}/chat/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ document_id: documentId }),
  });
  return handle<SessionResult>(res);
}

// 저장된 세션 메시지 조회. 문서를 다시 열 때 이전 대화를 복원한다.
export async function getSessionMessages(
  sessionId: number,
): Promise<StoredChatMessage[]> {
  const res = await fetch(`${API_BASE}/chat/sessions/${sessionId}/messages`, {
    headers: authHeaders(),
  });
  return handle<StoredChatMessage[]>(res);
}

// ── 문서 라이브러리(Phase 3) ──
export interface DocumentItem {
  id: number;
  filename: string;
  file_url: string;
  thumbnail_url: string | null;
  total_pages: number;
  total_chunks: number;
  file_size: number | null;
  created_at: string;
}

export type DocumentSort = 'recent' | 'name' | 'size';
export type SortOrder = 'asc' | 'desc';

// 문서 목록 조회. 파일명 검색(q)·정렬(sort)·방향(order) 지원.
export async function listDocuments(
  params: { q?: string; sort?: DocumentSort; order?: SortOrder } = {},
): Promise<DocumentItem[]> {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.sort) search.set('sort', params.sort);
  if (params.order) search.set('order', params.order);
  const qs = search.toString();
  const res = await fetch(`${API_BASE}/documents${qs ? `?${qs}` : ''}`, {
    headers: authHeaders(),
  });
  return handle<DocumentItem[]>(res);
}

// 문서 삭제. 백엔드가 청크/페이지이미지/파일까지 함께 정리한다.
export async function deleteDocument(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/documents/${id}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await handle<unknown>(res);
}

// 질문하기. conversation_id 가 있으면 이전 대화 문맥을 포함해 답변한다.
export async function askQuestion(
  question: string,
  conversationId: number,
): Promise<AskResult> {
  const res = await fetch(`${API_BASE}/chat/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ question, conversation_id: conversationId }),
  });
  return handle<AskResult>(res);
}

// ── 스트리밍 질문 (SSE) ──
export interface StreamHandlers {
  onMeta?: (usedVision: boolean) => void;
  onToken: (text: string) => void;
  onDone: (data: {
    sources: Source[];
    used_vision: boolean;
    session_id?: number | null;
  }) => void;
  onError?: (message: string) => void;
}

// 답변을 토큰 단위로 실시간 수신한다. (백엔드 /chat/ask/stream, text/event-stream)
export async function askQuestionStream(
  question: string,
  conversationId: number,
  handlers: StreamHandlers,
): Promise<void> {
  const res = await fetch(`${API_BASE}/chat/ask/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ question, conversation_id: conversationId }),
  });

  if (!res.ok || !res.body) {
    if (res.status === 401) {
      clearAuth();
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    const text = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  // SSE: 이벤트는 빈 줄(\n\n)로 구분, 각 줄은 "data: {json}"
  // 네트워크 chunk가 이벤트 경계와 정확히 맞지 않으므로 buffer에 누적한 뒤 완성된 이벤트만 처리한다.
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const event of events) {
      const line = event.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;

      let evt: {
        type: string;
        text?: string;
        used_vision?: boolean;
        sources?: Source[];
        session_id?: number | null;
        message?: string;
      };
      try {
        evt = JSON.parse(payload);
      } catch {
        // 스트리밍 중 깨진 조각이 들어오면 다음 이벤트 처리를 계속한다.
        continue;
      }

      if (evt.type === 'meta') handlers.onMeta?.(Boolean(evt.used_vision));
      else if (evt.type === 'token') handlers.onToken(evt.text ?? '');
      else if (evt.type === 'done')
        handlers.onDone({
          sources: evt.sources ?? [],
          used_vision: Boolean(evt.used_vision),
          session_id: evt.session_id ?? null,
        });
      else if (evt.type === 'error')
        handlers.onError?.(evt.message ?? '스트리밍 오류');
    }
  }
}
