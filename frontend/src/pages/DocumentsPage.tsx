// 업로드된 PDF 문서 라이브러리 화면.
// 사용자는 여기서 문서를 검색/정렬/삭제하고, 특정 문서를 선택해 채팅 화면으로 이동한다.
import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  API_BASE,
  type DocumentItem,
  type DocumentSort,
  type SortOrder,
  deleteDocument,
  displayFilename,
  listDocuments,
  uploadDocument,
} from '../lib/api';
import ThemeToggle from '../components/ui/ThemeToggle';

// 바이트 → 사람이 읽기 쉬운 용량 문자열
function formatBytes(bytes: number | null): string {
  if (bytes == null) return '-';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

// ISO 문자열 → 로컬(한국) 시간 표시.
// 백엔드가 UTC naive(타임존 표시 없음)로 보내므로, 표시가 없으면 'Z'를 붙여 UTC로 해석시킨다.
function formatDate(iso: string): string {
  const hasTz = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso);
  const d = new Date(hasTz ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function DocumentsPage() {
  const navigate = useNavigate();

  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<DocumentSort>('recent');
  const [order, setOrder] = useState<SortOrder>('desc');
  const [isUploading, setIsUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchDocs = async () => {
    // 백엔드에서 현재 로그인 사용자의 문서만 내려준다.
    setIsLoading(true);
    try {
      const data = await listDocuments({
        q: query.trim() || undefined,
        sort,
        order,
      });
      setDocs(data);
    } catch (err) {
      toast.error(
        `목록을 불러오지 못했습니다: ${
          err instanceof Error ? err.message : '백엔드 연결을 확인하세요'
        }`,
      );
    } finally {
      setIsLoading(false);
    }
  };

  // 검색어/정렬 변경 시 재조회. 검색어는 300ms 디바운스로 과도한 호출 방지.
  useEffect(() => {
    const timer = setTimeout(fetchDocs, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, sort, order]);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    const looksPdf =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf');
    if (!looksPdf) {
      toast.error('PDF 파일만 업로드 가능합니다.');
      return;
    }

    setIsUploading(true);
    const loading = toast.loading('PDF 분석 중… (업로드/임베딩)');
    try {
      // 업로드 API 안에서 텍스트 추출, 청킹, ChromaDB 저장, 페이지 이미지 렌더링이 모두 수행된다.
      await uploadDocument(file);
      toast.success('업로드 완료!', { id: loading });
      await fetchDocs();
    } catch (err) {
      toast.error(
        `업로드 실패: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
        { id: loading },
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleUpload(e.target.files?.[0]);
    e.target.value = '';
  };

  const handleDelete = async (doc: DocumentItem) => {
    if (!window.confirm(`'${displayFilename(doc.filename)}'을(를) 삭제할까요?`)) return;
    try {
      await deleteDocument(doc.id);
      toast.success('삭제되었습니다.');
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err) {
      toast.error(
        `삭제 실패: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
      );
    }
  };

  const openChat = (doc: DocumentItem) => {
    // 라우터 state로 documentId와 filename을 넘겨 ChatPage가 기존 세션/메시지를 복원하게 한다.
    navigate('/chat', {
      state: { documentId: doc.id, filename: doc.filename },
    });
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* 상단 바 */}
      <header className="flex h-14 items-center justify-between border-b border-gray-200 bg-white px-6 dark:border-gray-700 dark:bg-gray-800">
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
            onClick={() => navigate('/login')}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
          >
            로그아웃
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-6">
        {/* 툴바: 검색 / 정렬 / 업로드 */}
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="파일명 검색..."
            className="h-10 flex-1 min-w-[200px] rounded-lg border border-gray-300 bg-white px-4 text-sm outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:placeholder-gray-500"
          />

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as DocumentSort)}
            className="h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm outline-none focus:border-violet-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            aria-label="정렬 기준"
          >
            <option value="recent">업로드순</option>
            <option value="name">이름순</option>
            <option value="size">용량순</option>
          </select>

          <button
            type="button"
            onClick={() => setOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
            className="h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 transition hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            title="정렬 방향"
          >
            {order === 'desc' ? '↓ 내림차순' : '↑ 오름차순'}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="h-10 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:bg-gray-300"
          >
            {isUploading ? '업로드 중…' : '+ PDF 업로드'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {/* 목록 */}
        {isLoading ? (
          <div className="py-20 text-center text-sm text-gray-400 dark:text-gray-500">
            불러오는 중…
          </div>
        ) : docs.length === 0 ? (
          <div className="py-20 text-center text-gray-400 dark:text-gray-500">
            <div className="text-4xl" aria-hidden="true">
              📄
            </div>
            <p className="mt-3 text-sm">
              {query
                ? '검색 결과가 없습니다.'
                : 'PDF를 업로드해 시작하세요.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition hover:shadow-md dark:border-gray-700 dark:bg-gray-800"
              >
                {/* 썸네일 */}
                <button
                  type="button"
                  onClick={() => openChat(doc)}
                  className="flex aspect-[3/4] items-center justify-center overflow-hidden bg-gray-100 dark:bg-gray-700"
                  title="채팅하기"
                >
                  {doc.thumbnail_url ? (
                    // 썸네일은 백엔드가 PDF 1페이지를 PNG로 렌더링한 결과를 재사용한다.
                    <img
                      src={`${API_BASE}${doc.thumbnail_url}`}
                      alt={`${displayFilename(doc.filename)} 미리보기`}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="text-4xl" aria-hidden="true">
                      📄
                    </span>
                  )}
                </button>

                {/* 정보 */}
                <div className="flex flex-1 flex-col p-3">
                  <p
                    className="truncate text-sm font-medium text-gray-900 dark:text-gray-100"
                    title={displayFilename(doc.filename)}
                  >
                    {displayFilename(doc.filename)}
                  </p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {doc.total_pages}페이지 · {formatBytes(doc.file_size)}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">
                    {formatDate(doc.created_at)}
                  </p>

                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => openChat(doc)}
                      className="flex-1 rounded-lg bg-violet-600 py-1.5 text-xs font-medium text-white transition hover:bg-violet-700"
                    >
                      채팅하기
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(doc)}
                      className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs text-gray-500 transition hover:bg-red-50 hover:text-red-600 dark:border-gray-600 dark:text-gray-400 dark:hover:bg-red-950 dark:hover:text-red-400"
                      title="삭제"
                    >
                      삭제
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
