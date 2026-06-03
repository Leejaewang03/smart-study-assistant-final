// PDF 채팅 화면.
// 왼쪽에는 PDF 뷰어를, 오른쪽에는 채팅 UI를 배치해 답변 출처 페이지를 바로 확인할 수 있게 한다.
import {
  ChangeEvent,
  DragEvent,
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import type { ChatMessage } from '../types/chat';
import {
  API_BASE,
  askQuestionStream,
  createSession,
  displayFilename,
  getSessionMessages,
  uploadDocument,
} from '../lib/api';
import ThemeToggle from '../components/ui/ThemeToggle';

// 임시 메시지 ID 생성기. (메시지 DOM key 용도)
function nextId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// 문서 라이브러리(/documents)에서 카드를 눌러 넘어올 때 전달되는 state
interface OpenedDocState {
  documentId?: number;
  filename?: string;
}

export default function ChatPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const openedDoc = (location.state as OpenedDocState | null) ?? null;

  const [file, setFile] = useState<File | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  // 업로드 완료 후 백엔드가 발급한 대화 세션 id. 질문 시 함께 보내 대화를 기억시킨다.
  const [conversationId, setConversationId] = useState<number | null>(null);
  // 라이브러리에서 연 기존 문서(서버에 이미 업로드됨). 로컬 업로드와 구분된다.
  const [serverPdf, setServerPdf] = useState<{
    filename: string;
    url: string;
  } | null>(null);
  // 출처 클릭 시 왼쪽 PDF 뷰어가 이동할 페이지.
  // nonce 는 매 클릭마다 증가시켜 iframe 을 강제 remount(해시만 바뀌면 PDF가 안 움직이므로).
  const [pdfJump, setPdfJump] = useState<{ page: number; nonce: number }>({
    page: 1,
    nonce: 0,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 업로드된 File 에 대해 iframe 미리보기용 blob URL 생성.
  // useMemo 로 파일이 바뀔 때만 새 URL 만들고, cleanup 에서 메모리 누수 방지.
  const fileUrl = useMemo(
    () => (file ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(() => {
    return () => {
      if (fileUrl) URL.revokeObjectURL(fileUrl);
    };
  }, [fileUrl]);

  // 새 메시지가 쌓이면 챗 영역 아래로 자동 스크롤
  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, isAsking]);

  // 라이브러리에서 기존 문서를 열고 들어온 경우:
  // 업로드는 건너뛰고, 백엔드에서 해당 문서의 최신 세션과 저장된 메시지를 불러와 대화를 복원한다.
  useEffect(() => {
    if (!openedDoc?.documentId || !openedDoc.filename) return;

    const docId = openedDoc.documentId;
    const filename = openedDoc.filename;
    let cancelled = false;

    setFile(null);
    setMessages([]);
    setConversationId(null);
    setPdfJump({ page: 1, nonce: 0 });
    setServerPdf({
      filename,
      url: `${API_BASE}/uploads/${encodeURIComponent(filename)}`,
    });

    (async () => {
      setIsLoadingMessages(true);
      try {
        const session = await createSession(docId);
        const storedMessages = await getSessionMessages(session.id);
        if (!cancelled) {
          setConversationId(session.id);
          // DB에 저장된 메시지 형식을 화면용 ChatMessage 형식으로 변환한다.
          setMessages(
            storedMessages.map((message) => ({
              id: String(message.id),
              role: message.role,
              content: message.content,
              timestamp: new Date(message.created_at).getTime(),
              sources: message.sources,
              usedVision: message.used_vision,
            })),
          );
        }
      } catch (err) {
        console.error(err);
        if (!cancelled) toast.error('대화 세션 생성에 실패했습니다.');
      } finally {
        if (!cancelled) setIsLoadingMessages(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [openedDoc?.documentId, openedDoc?.filename]);

  const acceptFile = async (candidate: File | undefined) => {
    if (!candidate) return;
    // type 이 비어있는 경우(드라이버 따라) 확장자도 함께 체크
    const looksPdf =
      candidate.type === 'application/pdf' ||
      candidate.name.toLowerCase().endsWith('.pdf');
    if (!looksPdf) {
      toast.error('PDF 파일만 업로드 가능합니다.');
      return;
    }

    // 다른 문서로 바뀌면 이전 대화/세션은 의미가 없으므로 초기화
    setFile(candidate);
    setServerPdf(null);
    setMessages([]);
    setConversationId(null);
    setPdfJump({ page: 1, nonce: 0 });

    // 백엔드로 업로드 → 청킹/임베딩/페이지이미지 처리 후 대화 세션 생성
    // 업로드 직후 세션을 만들어야 이후 질문이 같은 document_id와 대화 기록에 연결된다.
    setIsUploading(true);
    const loadingToast = toast.loading('PDF 분석 중… (업로드/임베딩)');
    try {
      const uploaded = await uploadDocument(candidate);
      const session = await createSession(uploaded.id);
      setConversationId(session.id);
      toast.success(
        `분석 완료! ${uploaded.total_pages}페이지, ${uploaded.saved_chunks}개 청크`,
        { id: loadingToast },
      );
    } catch (err) {
      console.error(err);
      toast.error(
        `업로드 실패: ${
          err instanceof Error ? err.message : '백엔드 연결을 확인하세요'
        }`,
        { id: loadingToast },
      );
      // 업로드 실패 시 질문이 불가능하므로 세션 없음 상태 유지
      setConversationId(null);
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    void acceptFile(e.target.files?.[0]);
    // 같은 파일 다시 선택할 수 있도록 input 값 초기화
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    void acceptFile(e.dataTransfer.files?.[0]);
  };
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => e.preventDefault();

  const handleSend = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || isAsking || isUploading) return;

    if (conversationId == null) {
      toast.error('먼저 PDF를 업로드해주세요.');
      return;
    }

    const userMsg: ChatMessage = {
      id: nextId(),
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };
    // 빈 어시스턴트 말풍선을 먼저 띄우고, 토큰이 도착할 때마다 채운다.
    const botId = nextId();
    const botMsg: ChatMessage = {
      id: botId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput('');
    setIsAsking(true);

    // 특정 봇 메시지를 부분 업데이트하는 헬퍼
    const patchBot = (patch: Partial<ChatMessage>) =>
      setMessages((prev) =>
        prev.map((m) => (m.id === botId ? { ...m, ...patch } : m)),
      );

    try {
      // SSE 스트리밍: 답변 전체가 끝날 때까지 기다리지 않고 token 이벤트마다 말풍선을 갱신한다.
      await askQuestionStream(text, conversationId, {
        onToken: (chunk) =>
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId ? { ...m, content: m.content + chunk } : m,
            ),
          ),
        onDone: (data) => {
          // 마지막 done 이벤트에서 출처 페이지와 Vision 사용 여부를 받아 말풍선 하단에 표시한다.
          patchBot({ sources: data.sources, usedVision: data.used_vision });
        },
        onError: (message) => patchBot({ content: `답변 생성 실패: ${message}` }),
      });
    } catch (err) {
      console.error(err);
      patchBot({
        content: `답변 생성 실패: ${
          err instanceof Error ? err.message : '알 수 없는 오류'
        }`,
      });
    } finally {
      setIsAsking(false);
    }
  };

  const handleLogout = () => {
    // TODO: Firebase Auth - signOut 연동
    navigate('/login');
  };

  const ready = conversationId != null && !isUploading;

  // 화면에 표시할 PDF: 로컬 업로드(blob) 또는 라이브러리에서 연 서버 문서
  const pdfSrc = serverPdf ? serverPdf.url : fileUrl;
  const docName = serverPdf
    ? displayFilename(serverPdf.filename)
    : file?.name ?? null;
  const hasPdf = Boolean(pdfSrc);
  // 점프가 일어난 뒤(nonce>0)에만 #page=N 을 붙인다. 초기 로드는 깔끔한 원본 URL.
  const iframeSrc = pdfSrc
    ? pdfJump.nonce > 0
      ? `${pdfSrc}#page=${pdfJump.page}`
      : pdfSrc
    : undefined;

  return (
    <div className="flex h-screen flex-col bg-gray-50 dark:bg-gray-900">
      {/* 상단 바 */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-6 dark:border-gray-700 dark:bg-gray-800">
        <button
          type="button"
          onClick={() => navigate('/chat')}
          className="text-lg font-bold text-gray-900 transition hover:text-violet-600 dark:text-gray-100 dark:hover:text-violet-400"
          title="채팅 화면으로"
        >
          PDF Chat
        </button>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => navigate('/documents')}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
          >
            ← 내 문서
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
          >
            로그아웃
          </button>
        </div>
      </header>

      {/* 본문: 좌-PDF / 우-챗 분할 (모바일에선 위아래로 쌓임) */}
      <main className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        {/* ── 좌측: PDF 패널 ── */}
        <section className="flex h-[40vh] w-full flex-col border-b border-gray-200 bg-white p-4 lg:h-auto lg:w-1/2 lg:border-b-0 lg:border-r dark:border-gray-700 dark:bg-gray-800">
          {hasPdf ? (
            <>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                    📄 {docName}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {file ? `${(file.size / 1024).toFixed(1)} KB` : 'PDF'}
                    {isUploading && ' · 분석 중…'}
                    {ready && ' · 준비 완료'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="shrink-0 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  다른 PDF 업로드
                </button>
              </div>
              <iframe
                key={pdfJump.nonce}
                src={iframeSrc}
                title="PDF 미리보기"
                className="flex-1 rounded-lg border border-gray-200 dark:border-gray-700"
              />
            </>
          ) : (
            <div
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className="flex flex-1 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-300 bg-gray-50 text-center transition hover:border-violet-400 hover:bg-violet-50/50 dark:border-gray-600 dark:bg-gray-900/40 dark:hover:border-violet-500 dark:hover:bg-violet-950/30"
            >
              <p className="mt-4 text-base font-medium text-gray-700 dark:text-gray-200">
                PDF 파일을 끌어다 놓거나 클릭해서 업로드
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                PDF 형식만 지원합니다
              </p>
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            className="hidden"
          />
        </section>

        {/* ── 우측: 챗 패널 ── */}
        <section className="flex min-h-0 w-full flex-1 flex-col bg-white lg:w-1/2 dark:bg-gray-800">
          {/* 메시지 스크롤 영역 */}
          <div
            ref={scrollRef}
            className="flex-1 space-y-4 overflow-y-auto p-6"
          >
            {isLoadingMessages ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-gray-400 dark:text-gray-500">
                <p className="text-sm">이전 대화를 불러오는 중…</p>
              </div>
            ) : messages.length === 0 && !isAsking ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-gray-400 dark:text-gray-500">
                <div className="text-3xl" aria-hidden="true">
                  💬
                </div>
                <p className="mt-2 text-sm">
                  {ready
                    ? 'PDF에 대해 궁금한 점을 물어보세요'
                    : 'PDF를 업로드하면 질문할 수 있어요'}
                </p>
              </div>
            ) : null}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${
                  m.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-violet-600 text-white'
                      : 'bg-gray-100 text-gray-900 dark:bg-gray-700 dark:text-gray-100'
                  }`}
                >
                  {m.role === 'assistant' && m.content === '' ? (
                    <span className="flex items-center gap-1 py-1">
                      <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.3s]" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400 [animation-delay:-0.15s]" />
                      <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400" />
                    </span>
                  ) : (
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  )}

                  {/* 어시스턴트 답변: 비전 사용 배지 + 참고 페이지 */}
                  {m.role === 'assistant' &&
                    (m.usedVision || (m.sources?.length ?? 0) > 0) && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-gray-200 pt-2 text-xs text-gray-500 dark:border-gray-600 dark:text-gray-400">
                        {m.usedVision && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 font-medium text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
                            이미지 분석
                          </span>
                        )}
                        {m.sources && m.sources.length > 0 && (
                          <>
                            <span>참고:</span>
                            {m.sources.map((s, i) => (
                              <button
                                key={`${s.page}-${i}`}
                                type="button"
                                onClick={() => {
                                  // 출처 페이지를 누르면 PDF iframe을 해당 페이지 해시로 다시 로드한다.
                                  setPdfJump((p) => ({
                                    page: s.page,
                                    nonce: p.nonce + 1,
                                  }));
                                }}
                                title={`${s.page}페이지로 이동`}
                                className="underline hover:text-violet-600"
                              >
                                p.{s.page}
                              </button>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                </div>
              </div>
            ))}

          </div>

          {/* 입력 폼 */}
          <form
            onSubmit={handleSend}
            className="border-t border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800"
          >
            <label htmlFor="chat-input" className="sr-only">
              질문 입력
            </label>
            <div className="flex gap-2">
              <input
                id="chat-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  ready
                    ? '질문을 입력하세요...'
                    : isUploading
                      ? 'PDF 분석 중입니다...'
                      : 'PDF를 업로드한 뒤 질문할 수 있어요'
                }
                disabled={isAsking || isUploading || !ready}
                autoComplete="off"
                className="flex-1 rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500 disabled:bg-gray-50 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 dark:placeholder-gray-400 dark:disabled:bg-gray-800"
              />
              <button
                type="submit"
                disabled={!input.trim() || isAsking || isUploading || !ready}
                className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-medium text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:bg-gray-300"
              >
                전송
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
