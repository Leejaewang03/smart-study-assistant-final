// 메시지 발화자: 사용자 본인 / 어시스턴트 (LLM)
export type ChatRole = 'user' | 'assistant';

// 답변 근거(출처) 페이지. 백엔드 /chat/ask 응답의 sources 항목과 1:1 대응.
export interface Source {
  filename: string;
  page: number;
  chunk_index?: number;
  // 백엔드 기준 상대경로(예: "/uploads/foo.pdf#page=3"). 표시할 땐 API_BASE를 붙인다.
  file_url: string;
  page_url: string;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  // epoch millis. 백엔드 연동 시 ISO 문자열로 바꿔도 무방
  timestamp: number;
  // assistant 메시지에만 채워지는 출처/비전 사용 여부
  sources?: Source[];
  usedVision?: boolean;
}
